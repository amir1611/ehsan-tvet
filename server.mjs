import http from 'node:http';
import {readFile,writeFile,mkdir,rename,stat,realpath} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {resolve,extname,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHash} from 'node:crypto';
import {USERNAME,ROLES,validRole,isObject,hashPassword,checkPassword,jsonBody,validEnquiry,rateLimiter,contentSecurityPolicy,metaContentSecurityPolicy,byteRange} from './security.mjs';
import {initialContent,siteDefaults} from './seed.mjs';
// Buffer the response until its state and audit records have committed together.
export function bufferedResponse() {
  const headers = new Map();
  return {
    statusCode: 200, body: undefined,
    setHeader(name,value) { headers.set(name,value); },
    writeHead(status,values={}) {
      this.statusCode=status;
      for (const [name,value] of Object.entries(values)) headers.set(name,value);
    },
    end(body) { this.body=body; },
    flush(res) {
      for (const [name,value] of headers) res.setHeader(name,value);
      res.statusCode=this.statusCode;
      res.end(this.body);
    },
  };
}

export async function createApplication(storage = null) {
const root=dirname(fileURLToPath(import.meta.url)),publicRoot=resolve(root,'public'),data=process.env.DATA_DIR||resolve(root,'data');
const uploads=resolve(data,'uploads');if(!storage)await mkdir(uploads,{recursive:true});
const read=async(name,fallback)=>{if(storage)return storage.read(name,fallback);try{return JSON.parse(await readFile(resolve(data,name),'utf8'))}catch(e){if(e.code==='ENOENT')return fallback;throw e}};
const writes=new Map();
// Fills missing keys from the defaults and rejects values of the wrong shape.
function conform(d,v,key=''){if(typeof d==='string'){if(v===undefined)return d;if(typeof v!=='string'||v.length>5000||(['image','logo','video'].includes(key)&&!/^[\w. -]*$/.test(v)))throw Error('site');return v}
if(v!==undefined&&(v===null||typeof v!=='object'||Array.isArray(v)!==Array.isArray(d)))throw Error('site');
if(Array.isArray(d))return d.map((x,i)=>conform(x,v?.[i]));return Object.fromEntries(Object.keys(d).map(k=>[k,conform(d[k],v?.[k],k)]))}
const save=(name,value)=>{if(storage)return storage.save(name,value);const snapshot=JSON.stringify(value,null,2),previous=writes.get(name)||Promise.resolve();const next=previous.catch(()=>{}).then(async()=>{const p=resolve(data,name),t=p+'.tmp';await writeFile(t,snapshot,{mode:0o600});await rename(t,p)});writes.set(name,next);return next};
let content=await read('content.json',initialContent),enquiries=await read('enquiries.json',[]);
content.site=conform(siteDefaults,content.site);
const trackingFile = 'meta-tracking.json';
const pixelIdPattern = /^[0-9]{5,25}$/;
let metaTracking = await read(trackingFile, {enabled:false,pixelId:''});
// Visitor analytics: daily totals only. No cookies and no IP addresses are stored; unique visitors use a hash with a salt that changes every day.
let analytics = await read('analytics.json', {days:{},salt:null,seen:[]});
let users=await read('users.json',null);
if(!users&&storage){const bootstrap=JSON.parse(process.env.ADMIN_BOOTSTRAP||'null');if(!bootstrap||!USERNAME.test(bootstrap.username)||!bootstrap.salt?.match(/^[a-f0-9]{32}$/)||!bootstrap.hash?.match(/^[a-f0-9]{128}$/))throw Error('Admin bootstrap is missing');users=[{id:randomBytes(8).toString('hex'),name:'Admin',role:'admin',active:true,createdAt:new Date().toISOString(),lastLoginAt:null,username:bootstrap.username,salt:bootstrap.salt,hash:bootstrap.hash}];await save('users.json',users)}
if(!users){const legacy=process.env.ADMIN_PASSWORD?null:await read('credentials.json',null);let creds=legacy;if(!creds){const password=process.env.ADMIN_PASSWORD||randomBytes(12).toString('base64url');creds=await hashPassword(password);if(!process.env.ADMIN_PASSWORD)console.log('Initial admin password:',password)}
users=[{id:randomBytes(8).toString('hex'),username:process.env.ADMIN_USERNAME||'admin',name:'Pentadbir',role:'admin',active:true,createdAt:new Date().toISOString(),lastLoginAt:null,...creds}];await save('users.json',users);console.log('Admin username:',users[0].username)}
let auditLog=await read('audit.json',[]);
const clientIP=req=>storage?storage.clientIP(req):(req.socket.remoteAddress||'');
const publicUser=u=>({id:u.id,username:u.username,name:u.name,role:u.role,active:u.active,createdAt:u.createdAt,lastLoginAt:u.lastLoginAt});
function audit(req,actor,action,target='',detail=''){auditLog.unshift({id:randomBytes(6).toString('hex'),at:new Date().toISOString(),userId:actor?.id||null,username:actor?.username||'—',role:actor?.role||'',action,target:String(target).slice(0,200),detail:String(detail).slice(0,1000),ip:clientIP(req)});if(auditLog.length>5000)auditLog.length=5000;return save('audit.json',auditLog)}
const sessions=new Map(await read('sessions.json',[]));
if(storage)storage.sessions=sessions;
const cleanup=!storage&&setInterval(()=>{for(const [key,s] of sessions)if(s.exp<=Date.now())sessions.delete(key)},60000);if(cleanup)cleanup.unref();
const tokenDigest=token=>createHash('sha256').update(token).digest('hex');
const tokenOf=req=>{const token=(req.headers.cookie||'').match(/(?:^|; )ehsan_session=([^;]+)/)?.[1];return token?tokenDigest(token):undefined};
const revoke=(userId,except)=>{for(const [t,s] of sessions)if(s.userId===userId&&t!==except)sessions.delete(t)};
const current=req=>{const t=tokenOf(req),s=t&&sessions.get(t);if(!s||s.exp<=Date.now())return null;const u=users.find(x=>x.id===s.userId);return u?.active?u:null};
const can=(u,perm)=>!!u&&validRole(u.role)&&ROLES[u.role].includes(perm);
const send=(res,status,value,headers={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers});res.end(JSON.stringify(value))};
async function rawBody(req,max){if(Buffer.isBuffer(req.body)){if(req.body.length>max)throw Error('Fail terlalu besar');return req.body}const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;if(size>max)throw Error('Fail terlalu besar');chunks.push(chunk)}return Buffer.concat(chunks)}
const imageType=b=>b[0]===0xff&&b[1]===0xd8&&b[2]===0xff?'jpg':b.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))?'png':b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP'?'webp':null;
const body=jsonBody,limit=storage?storage.limit:rateLimiter();
const fields=['heroTitle','heroText','phone','email','address'];
const VIDEO_MAX=100*1024*1024;
function diffContent(a,b){const out=[],changed=[];for(const k of fields)if(a[k]!==b[k])changed.push(k);for(const k of Object.keys(siteDefaults))if(JSON.stringify(a.site?.[k])!==JSON.stringify(b.site[k]))changed.push('seksyen '+k);if(changed.length)out.push({action:'content_update',target:'Kandungan Laman',detail:'Diubah: '+changed.join(', ')});
const old=new Map(a.courses.map(c=>[c.id,c])),seen=new Set();for(const c of b.courses){seen.add(c.id);const o=old.get(c.id);if(!o)out.push({action:'course_create',target:c.title,detail:`Kod ${c.code}`});else{const f=Object.keys(c).filter(k=>c[k]!==o[k]);if(f.length)out.push({action:'course_update',target:c.title,detail:'Diubah: '+f.join(', ')})}}
for(const o of a.courses)if(!seen.has(o.id))out.push({action:'course_delete',target:o.title,detail:`Kod ${o.code}`});return out}
// Every API method must declare its access level before a handler can run.
const apiRoutes = new Map([
  ['/api/content', {GET:'public', PUT:'content'}],
  ['/api/meta-pixel', {GET:'public'}],
  ['/api/meta-tracking', {GET:'tracking', PUT:'tracking'}],
  ['/api/visit', {POST:'public'}],
  ['/api/analytics', {GET:'analytics'}],
  ['/api/login', {POST:'public'}],
  ['/api/enquiries', {POST:'public', GET:'enquiries'}],
  ['/api/enquiries/:id', {PATCH:'enquiries'}],
  ['/api/session', {GET:'session'}],
  ['/api/logout', {POST:'session'}],
  ['/api/me/password', {PATCH:'session'}],
  ['/api/upload', {POST:'content'}],
  ['/api/upload-video', {POST:'content'}],
  ['/api/users', {GET:'users', POST:'users'}],
  ['/api/users/:id', {PATCH:'users', DELETE:'users'}],
  ['/api/audit', {GET:'audit'}],
]);
// PUBLIC_ORIGIN may hold one origin or several, comma separated (for example while moving to a new domain).
const configuredOrigins = (process.env.PUBLIC_ORIGIN || '').split(',').map(v => v.trim()).filter(Boolean).map(v => new URL(v).origin);
function authorizeApi(req,res,path,me) {
  const member = /^([/]api[/](?:users|enquiries))[/][a-f0-9]{16}$/.exec(path);
  const methods = !path.includes(':') && apiRoutes.get(member ? member[1] + '/:id' : path);
  if (!methods) return send(res,404,{error:'Tidak ditemui'});
  if (!Object.hasOwn(methods,req.method)) {
    return send(res,405,{error:'Kaedah tidak dibenarkan'},{Allow:Object.keys(methods).join(', ')});
  }
  const access = methods[req.method];
  if (access !== 'public') {
    if (!me || !validRole(me.role)) return send(res,401,{authenticated:false,error:'Sila log masuk.'});
    if (access !== 'session' && !can(me,access)) return send(res,403,{error:'Anda tidak mempunyai kebenaran untuk tindakan ini.'});
  }
  if (req.method !== 'GET') {
    const scheme = process.env.NODE_ENV === 'production' ? 'https' : 'http';
    const allowedOrigins = configuredOrigins.length ? configuredOrigins : [scheme + '://' + req.headers.host];
    if (req.headers['sec-fetch-site'] === 'cross-site' ||
        (req.headers.origin !== undefined && !allowedOrigins.includes(req.headers.origin))) {
      return send(res,403,{error:'Origin tidak dibenarkan'});
    }
    const type = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const allowed = path === '/api/upload'
      ? ['application/octet-stream','image/jpeg','image/png','image/webp']
      : path === '/api/upload-video' ? ['application/octet-stream','video/mp4']
      : ['application/json'];
    if (!allowed.includes(type)) return send(res,415,{error:'Format permintaan tidak disokong.'});
  }
  return true;
}
return async function handleRequest(req,res){try{
res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');res.setHeader('X-Frame-Options','SAMEORIGIN');
res.setHeader('Content-Security-Policy',contentSecurityPolicy);res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
const url=new URL(req.url,'http://localhost'),path=url.pathname;
if(storage&&/^\/api\/media\/[a-f0-9]{24}\.(jpg|png|webp)$/.test(path)){
  if(!['GET','HEAD'].includes(req.method))return send(res,405,{error:'Kaedah tidak dibenarkan'});
  const image=await storage.readImage(path.split('/').pop());
  if(!image)return send(res,404,{error:'Tidak ditemui'});
  res.writeHead(200,{'Content-Type':image.type,'Content-Length':image.body.length,'Cache-Control':'public, max-age=31536000, immutable'});
  return res.end(req.method==='HEAD'?undefined:image.body);
}
const me=path.startsWith('/api/')?current(req):null;
if((path==='/api'||path.startsWith('/api/'))&&authorizeApi(req,res,path,me)!==true)return;
if(path==='/api/content'&&req.method==='GET')return send(res,200,content);
if(path==='/api/meta-pixel'){
  const {enabled,pixelId} = metaTracking;
  return send(res,200,{pixelId:enabled && pixelIdPattern.test(pixelId) ? pixelId : ''});
}
if(path==='/api/meta-tracking'){
  if(req.method==='GET')return send(res,200,metaTracking);
  const {enabled,pixelId:rawId} = await body(req,1000);
  const pixelId = typeof rawId==='string' ? rawId.trim() : null;
  if(typeof enabled!=='boolean'||pixelId===null||((enabled||pixelId)&&!pixelIdPattern.test(pixelId))){
    return send(res,400,{error:'Masukkan ID Meta Pixel yang sah.'});
  }
  if(enabled!==metaTracking.enabled||pixelId!==metaTracking.pixelId){
    const next = {enabled,pixelId};
    await save(trackingFile,next);
    metaTracking = next;
    await audit(req,me,'meta_tracking_update','Meta Pixel',enabled?'Tracking enabled':'Tracking disabled');
  }
  return send(res,200,metaTracking);
}
if(path==='/api/visit'){
  const done=()=>{res.writeHead(204,{'Cache-Control':'no-store'});res.end()};
  const ua=String(req.headers['user-agent']||'');
  // Skip bots, signed-in staff and anyone over the rate limit; the response is the same either way.
  if(me||!ua||/bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|whatsapp|curl|wget|python|node-fetch/i.test(ua)||!limit('visit:'+clientIP(req),120))return done();
  const b=await body(req,1000);
  let page=typeof b?.path==='string'?b.path.slice(0,120).replace(/\.html$/,'').replace(/\/index$/,'/'):'';
  if(page.length>1)page=page.replace(/\/+$/,'');
  if(!/^\/[a-z0-9\-/]*$/i.test(page))return done();
  let source=typeof b?.ref==='string'?b.ref.toLowerCase().replace(/^www\./,''):'';
  if(!/^[a-z0-9.-]{1,100}$/.test(source)||source===String(req.headers.host||'').toLowerCase().replace(/^www\./,''))source='';
  const device=['mobile','tablet','desktop'].includes(b?.device)?b.device:'desktop';
  const day=new Date(Date.now()+8*3600000).toISOString().slice(0,10); // Malaysia date
  if(analytics.salt?.day!==day){analytics.salt={day,value:randomBytes(16).toString('hex')};analytics.seen=[]}
  const visitor=createHash('sha256').update(analytics.salt.value+clientIP(req)+ua).digest('hex').slice(0,16);
  const d=analytics.days[day]??={views:0,visitors:0,pages:{},sources:{},devices:{}};
  const bump=(map,key,cap)=>{if(!(key in map)&&Object.keys(map).length>=cap)key='(other)';map[key]=(map[key]||0)+1};
  d.views++;
  if(!analytics.seen.includes(visitor)){d.visitors++;if(analytics.seen.length<50000)analytics.seen.push(visitor)}
  bump(d.pages,page,200);bump(d.sources,source||'(direct)',100);bump(d.devices,device,3);
  const oldest=new Date(Date.now()+8*3600000-400*86400000).toISOString().slice(0,10);
  for(const key of Object.keys(analytics.days))if(key<oldest)delete analytics.days[key];
  await save('analytics.json',analytics);
  return done();
}
if(path==='/api/analytics'){
  const range=[7,30,90].includes(Number(url.searchParams.get('days')))?Number(url.searchParams.get('days')):30;
  const today=Date.now()+8*3600000,series=[],pages={},sources={},devices={};let views=0,visitors=0;
  const add=(into,from)=>{for(const [k,v] of Object.entries(from||{}))into[k]=(into[k]||0)+v};
  for(let i=range-1;i>=0;i--){const day=new Date(today-i*86400000).toISOString().slice(0,10),d=analytics.days[day];
    series.push({day,views:d?.views||0,visitors:d?.visitors||0});views+=d?.views||0;visitors+=d?.visitors||0;
    if(d){add(pages,d.pages);add(sources,d.sources);add(devices,d.devices)}}
  const top=(map,n)=>Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0,n).map(([key,count])=>({key,count}));
  return send(res,200,{days:range,views,visitors,today:series.at(-1),series,pages:top(pages,10),sources:top(sources,10),devices:top(devices,3)});
}
if(path==='/api/login'&&req.method==='POST'){
if(!limit('login:'+clientIP(req),10))return send(res,429,{error:'Terlalu banyak percubaan. Cuba lagi dalam 15 minit.'});
const {username,password}=await body(req);if(typeof username!=='string'||typeof password!=='string'||username.length>60||password.length>200)return send(res,400,{error:'Maklumat tidak sah.'});
const user=users.find(u=>u.username===username.trim().toLowerCase()&&u.active&&validRole(u.role));const originalHash=user?.hash;if(!await checkPassword(user,password)||!users.includes(user)||!user.active||user.hash!==originalHash){await audit(req,null,'login_failed',username.trim().slice(0,60),'Nama pengguna atau kata laluan salah');return send(res,401,{error:'Nama pengguna atau kata laluan tidak sah.'})}
const token=randomBytes(32).toString('hex');sessions.set(tokenDigest(token),{userId:user.id,exp:Date.now()+8*3600000});user.lastLoginAt=new Date().toISOString();await save('users.json',users);await audit(req,user,'login');return send(res,200,{ok:true,user:publicUser(user),can:ROLES[user.role]},{'Set-Cookie':`ehsan_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800${process.env.NODE_ENV==='production'?'; Secure':''}`})}
if(path==='/api/logout'&&req.method==='POST'){const u=current(req);if(u)await audit(req,u,'logout');sessions.delete(tokenOf(req));return send(res,200,{ok:true},{'Set-Cookie':'ehsan_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'})}
if(path==='/api/session'&&req.method==='GET'){const u=current(req);return send(res,u?200:401,u?{authenticated:true,user:publicUser(u),can:ROLES[u.role]}:{authenticated:false})}
if(path==='/api/enquiries'&&req.method==='POST'){
if(!limit('enquiry:'+clientIP(req),8))return send(res,429,{error:'Sila cuba lagi kemudian.'});
const b=await body(req);if(!validEnquiry(b))return send(res,400,{error:'Lengkapkan maklumat dan persetujuan anda.'});
const item={id:randomBytes(8).toString('hex'),name:b.name,phone:b.phone,email:b.email,course:String(b.course||''),message:b.message||'',status:'Baharu',createdAt:new Date().toISOString(),consentAt:new Date().toISOString()};enquiries=[item,...enquiries];await save('enquiries.json',enquiries);return send(res,201,{ok:true});}
if(path.startsWith('/api/')){
if(path==='/api/upload-video'&&req.method==='POST'){
// Videos are kept as files, so only the file-backed server accepts them; database hosting has no video store.
if(storage)return send(res,501,{error:'Muat naik video tidak disokong pada hos ini.'});
if(!limit('upload:'+me.id,30))return send(res,429,{error:'Terlalu banyak muat naik. Cuba lagi kemudian.'});
let buf;try{buf=await rawBody(req,VIDEO_MAX)}catch{return send(res,413,{error:'Video terlalu besar (maksimum 100MB).'})}
if(buf.subarray(4,8).toString('latin1')!=='ftyp')return send(res,400,{error:'Format video tidak sah. Gunakan MP4.'});
const name=randomBytes(12).toString('hex')+'.mp4';await writeFile(resolve(uploads,name),buf,{mode:0o600});
await audit(req,me,'upload',name,`Video dimuat naik (${Math.round(buf.length/1024/1024)} MB)`);return send(res,201,{name})}
if(path==='/api/upload'&&req.method==='POST'){
if(!limit('upload:'+me.id,30))return send(res,429,{error:'Terlalu banyak muat naik. Cuba lagi kemudian.'});
let buf;try{buf=await rawBody(req,4*1024*1024)}catch{return send(res,413,{error:'Imej terlalu besar (maksimum 4MB).'})}const ext=imageType(buf);if(!ext)return send(res,400,{error:'Format imej tidak sah. Gunakan JPG, PNG atau WebP.'});const name=randomBytes(12).toString('hex')+'.'+ext;if(storage)await storage.saveImage(name,buf,ext);else await writeFile(resolve(uploads,name),buf,{mode:0o600});await audit(req,me,'upload',name,`Imej dimuat naik (${Math.round(buf.length/1024)} KB)`);return send(res,201,{name})}
if(path==='/api/content'&&req.method==='PUT'){const b=await body(req);if(fields.some(k=>typeof b[k]!=='string'||!b[k].trim()||b[k].length>5000)||!Array.isArray(b.courses)||b.courses.length>30||b.courses.some(c=>!isObject(c)||['id','title','category','level','description','code','fee','duration','requirements','image','pdf'].some(k=>typeof c[k]!=='string'||c[k].length>5000)||!c.title.trim()||!c.id.match(/^[a-z0-9-]+$/)))return send(res,400,{error:'Kandungan tidak sah.'});try{b.site=conform(siteDefaults,b.site)}catch{return send(res,400,{error:'Kandungan laman tidak sah.'})}const next={...Object.fromEntries(fields.map(k=>[k,b[k]])),courses:b.courses,site:b.site};const events=diffContent(content,next);await save('content.json',next);content=next;for(const e of events)await audit(req,me,e.action,e.target,e.detail);return send(res,200,{ok:true})}
if(path==='/api/enquiries'&&req.method==='GET')return send(res,200,enquiries);
if(path.startsWith('/api/enquiries/')&&req.method==='PATCH'){const b=await body(req),item=enquiries.find(e=>e.id===path.split('/').pop());if(!item)return send(res,404,{error:'Tidak ditemui'});if(!['Baharu','Dihubungi','Selesai'].includes(b.status))return send(res,400,{error:'Status tidak sah'});const before=item.status;item.status=b.status;await save('enquiries.json',enquiries);await audit(req,me,'enquiry_status',item.name,`${before} → ${b.status}`);return send(res,200,{ok:true})}
if(path==='/api/me/password'&&req.method==='PATCH'){const b=await body(req);if(typeof b.current!=='string'||typeof b.password!=='string'||b.password.length<8||b.password.length>200)return send(res,400,{error:'Kata laluan baharu mesti sekurang-kurangnya 8 aksara.'});if(!limit('pw:'+me.id,10))return send(res,429,{error:'Terlalu banyak percubaan.'});if(!await checkPassword(me,b.current))return send(res,400,{error:'Kata laluan semasa tidak betul.'});Object.assign(me,await hashPassword(b.password));await save('users.json',users);revoke(me.id,tokenOf(req));await audit(req,me,'password_change',me.username);return send(res,200,{ok:true})}
if(path==='/api/users'&&req.method==='GET')return send(res,200,users.map(publicUser));
if(path==='/api/users'&&req.method==='POST'){const b=await body(req),username=String(b.username||'').trim().toLowerCase();
if(!USERNAME.test(username))return send(res,400,{error:'Nama pengguna 3–60 aksara (huruf kecil, nombor, . _ @ -).'});if(users.some(u=>u.username===username))return send(res,400,{error:'Nama pengguna sudah digunakan.'});
if(typeof b.name!=='string'||!b.name.trim()||b.name.length>80||!validRole(b.role)||typeof b.password!=='string'||b.password.length<8||b.password.length>200)return send(res,400,{error:'Lengkapkan nama, peranan dan kata laluan (sekurang-kurangnya 8 aksara).'});
const u={id:randomBytes(8).toString('hex'),username,name:b.name.trim(),role:b.role,active:true,createdAt:new Date().toISOString(),lastLoginAt:null,...await hashPassword(b.password)};users.push(u);await save('users.json',users);await audit(req,me,'user_create',username,`Peranan: ${u.role}`);return send(res,201,publicUser(u))}
if(path.startsWith('/api/users/')&&['PATCH','DELETE'].includes(req.method)){const target=users.find(u=>u.id===path.split('/').pop());if(!target)return send(res,404,{error:'Pengguna tidak ditemui.'});const others=users.filter(u=>u!==target&&u.active&&u.role==='admin').length;
if(req.method==='DELETE'){if(target.role==='admin')return send(res,403,{error:'Administrator accounts cannot be deleted.'});if(target===me)return send(res,400,{error:'Anda tidak boleh memadam akaun sendiri.'});if(target.role==='admin'&&target.active&&!others)return send(res,400,{error:'Mesti ada sekurang-kurangnya satu pentadbir aktif.'});users=users.filter(u=>u!==target);revoke(target.id);await save('users.json',users);await audit(req,me,'user_delete',target.username);return send(res,200,{ok:true})}
const b=await body(req),notes=[];
if(b.name!==undefined&&(typeof b.name!=='string'||!b.name.trim()||b.name.length>80))return send(res,400,{error:'Nama tidak sah.'});
if(b.role!==undefined&&!validRole(b.role))return send(res,400,{error:'Peranan tidak sah.'});
if(b.active!==undefined&&typeof b.active!=='boolean')return send(res,400,{error:'Status tidak sah.'});
if(b.password!==undefined&&(typeof b.password!=='string'||b.password.length<8||b.password.length>200))return send(res,400,{error:'Kata laluan mesti sekurang-kurangnya 8 aksara.'});
if(target===me&&((b.role!==undefined&&b.role!==target.role)||b.active===false))return send(res,400,{error:'Anda tidak boleh mengubah akses akaun sendiri.'});
if(target.role==='admin'&&target.active&&!others&&(b.active===false||(b.role!==undefined&&b.role!=='admin')))return send(res,400,{error:'Mesti ada sekurang-kurangnya satu pentadbir aktif.'});
if(b.name!==undefined){if(typeof b.name!=='string'||!b.name.trim()||b.name.length>80)return send(res,400,{error:'Nama tidak sah.'});if(b.name.trim()!==target.name){notes.push('nama');target.name=b.name.trim()}}
if(b.role!==undefined&&b.role!==target.role){if(!validRole(b.role))return send(res,400,{error:'Peranan tidak sah.'});if(target===me)return send(res,400,{error:'Anda tidak boleh menukar peranan sendiri.'});if(target.role==='admin'&&target.active&&!others)return send(res,400,{error:'Mesti ada sekurang-kurangnya satu pentadbir aktif.'});notes.push(`peranan ${target.role} → ${b.role}`);target.role=b.role;revoke(target.id)}
if(b.active!==undefined&&b.active!==target.active){if(typeof b.active!=='boolean')return send(res,400,{error:'Status tidak sah.'});if(target===me)return send(res,400,{error:'Anda tidak boleh menyahaktifkan akaun sendiri.'});if(!b.active&&target.role==='admin'&&!others)return send(res,400,{error:'Mesti ada sekurang-kurangnya satu pentadbir aktif.'});target.active=b.active;notes.push(b.active?'diaktifkan':'dinyahaktifkan');if(!b.active)revoke(target.id)}
let reset=false;if(b.password!==undefined){if(typeof b.password!=='string'||b.password.length<8||b.password.length>200)return send(res,400,{error:'Kata laluan mesti sekurang-kurangnya 8 aksara.'});Object.assign(target,await hashPassword(b.password));revoke(target.id,target===me?tokenOf(req):undefined);reset=true}
await save('users.json',users);if(notes.length)await audit(req,me,'user_update',target.username,notes.join(', '));if(reset)await audit(req,me,'password_reset',target.username);return send(res,200,publicUser(target))}
if(path==='/api/audit'&&req.method==='GET'){const q=(url.searchParams.get('q')||'').toLowerCase().trim(),action=url.searchParams.get('action')||'',size=15;let items=auditLog.filter(e=>(!action||e.action===action)&&(!q||[e.username,e.target,e.detail,e.action].some(x=>String(x).toLowerCase().includes(q))));const total=items.length,pages=Math.max(1,Math.ceil(total/size)),page=Math.min(Math.max(1,Number(url.searchParams.get('page'))||1),pages);return send(res,200,{items:items.slice((page-1)*size,page*size),total,page,pages})}
return send(res,404,{error:'Tidak ditemui'});}
if(!['GET','HEAD'].includes(req.method))return send(res,405,{error:'Kaedah tidak dibenarkan'},{Allow:'GET, HEAD'});
// Missing pages get the branded 404 page; missing files (images, scripts) keep a short JSON reply.
const notFound=async(res,requested)=>{if(/\.(?!html$)[a-z0-9]+$/i.test(requested))return send(res,404,{error:'Halaman tidak ditemui'});try{const html=await readFile(resolve(publicRoot,'404.html'));res.writeHead(404,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?undefined:html)}catch{return send(res,404,{error:'Halaman tidak ditemui'})}};
const programmeRoute=/^\/(?:program\/[a-z0-9-]+|banding-program)(?:\.html)?$/.test(path);
if(programmeRoute&&path.endsWith('.html')){
  res.writeHead(308,{Location:path.slice(0,-5)+url.search});
  return res.end();
}
const requested=programmeRoute?path+'.html':path==='/admin'||path==='/admin/'?'/admin.html':path==='/'?'/index.html':decodeURIComponent(path);const file=resolve(publicRoot,'.'+requested);if(!file.startsWith(publicRoot+'/'))return send(res,403,{error:'Dilarang'});
// Dot-files (.htaccess, .env, .DS_Store) are never served; only /.well-known/ stays reachable.
if(/\/\.(?!well-known\/)/.test(requested))return notFound(res,requested);
try{
let served=file,allowedRoot=publicRoot,info;
try{info=await stat(served)}catch(e){if(!requested.startsWith('/assets/'))throw e;served=resolve(uploads,requested.slice(8));allowedRoot=await realpath(uploads);info=await stat(served)}
if(!info.isFile()||!(await realpath(served)).startsWith(allowedRoot+'/'))return notFound(res,requested);
const type={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json; charset=utf-8','.txt':'text/plain; charset=utf-8','.md':'text/markdown; charset=utf-8','.xml':'application/xml; charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.mp4':'video/mp4','.pdf':'application/pdf','.avif':'image/avif','.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff'}[extname(served)]||'application/octet-stream';
if(programmeRoute||requested==='/index.html')res.setHeader('Content-Security-Policy',metaContentSecurityPolicy);
// Hashed media/fonts and ?v=<hash> CSS/JS never change under the same URL; everything else (HTML, originals replaced in place) revalidates.
const immutable=/^\/assets\/(?:opt|fonts)\/[^/]+\.(?:webp|avif|jpe?g|png|woff2?)$/.test(requested)||(/\.(?:css|js)$/.test(requested)&&!!url.searchParams.get('v'));
const privatePage=requested==='/admin.html',etag='"'+info.size.toString(16)+'-'+Math.trunc(info.mtimeMs).toString(16)+'"';
res.setHeader('Content-Type',type);res.setHeader('Cache-Control',privatePage?'no-store':immutable?'public, max-age=31536000, immutable':'public, max-age=0, must-revalidate');
if(privatePage)res.setHeader('X-Robots-Tag','noindex, nofollow');else{res.setHeader('ETag',etag);if(req.headers['if-none-match']===etag){res.writeHead(304);return res.end()}}
res.setHeader('Accept-Ranges','bytes');
const range=byteRange(req.headers.range,info.size);
if(range===false){res.writeHead(416,{'Content-Range':`bytes */${info.size}`});return res.end()}
if(range){res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${info.size}`);res.setHeader('Content-Length',range.end-range.start+1)}else res.setHeader('Content-Length',info.size);
res.writeHead(range?206:200);if(req.method==='HEAD')return res.end();
const stream=createReadStream(served,range||{});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}catch{return notFound(res,requested)}
}catch(e){send(res,e.status===413?413:400,{error:e.status===413?'Permintaan terlalu besar.':'Permintaan tidak dapat diproses.'})}};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const server=http.createServer(await createApplication());
  server.requestTimeout=30000;server.headersTimeout=10000;
  server.listen(Number(process.env.PORT||4180),'127.0.0.1',()=>console.log('Ehsan TVET: http://localhost:'+(process.env.PORT||4180)));
}
