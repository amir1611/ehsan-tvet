import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm,mkdir,writeFile,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const dir=await mkdtemp(join(tmpdir(),'ehsan-test-')),port=4198,base=`http://127.0.0.1:${port}`;
let child;
async function start(){child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),DATA_DIR:dir,ADMIN_PASSWORD:'test-only-password'},stdio:['ignore','pipe','pipe']});await new Promise((resolve,reject)=>{child.stdout.on('data',b=>{if(b.toString().includes('http://localhost'))resolve()});child.on('error',reject);child.on('exit',code=>reject(Error('Server exited '+code)))});}
async function stop(){child.kill();await once(child,'exit')}
await start();after(async()=>{await stop();await rm(dir,{recursive:true,force:true})});
const call=(path,method='GET',body,cookie)=>fetch(base+path,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body?{body:JSON.stringify(body)}:{})});
test('protected editing, enquiry flow, persistence and logout',async()=>{
assert.equal((await call('/')).status,200);assert.equal((await call('/admin')).status,200);
const adminPage=await call('/admin');assert.match(adminPage.headers.get('cache-control'),/no-store/);assert.match(adminPage.headers.get('content-security-policy'),/object-src 'none'/);
const css=await call('/style.css');assert.equal(css.status,200);const cached=await fetch(base+'/style.css',{headers:{'If-None-Match':css.headers.get('etag')}});assert.equal(cached.status,304);
const head=await fetch(base+'/style.css',{method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
const partial=await fetch(base+'/assets/video.mp4',{headers:{Range:'bytes=0-15'}});assert.equal(partial.status,206);assert.equal((await partial.arrayBuffer()).byteLength,16);
assert.equal((await fetch(base+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},body:'null'})).status,400);
const memberId='0123456789abcdef';
const restricted=[
  ['GET','session'],['POST','logout'],['PATCH','me/password'],['GET','enquiries'],
  ['PATCH','enquiries/'+memberId],['POST','upload'],['PUT','content'],['GET','users'],
  ['POST','users'],['PATCH','users/'+memberId],['DELETE','users/'+memberId],['GET','audit'],
  ['GET','meta-tracking'],['PUT','meta-tracking'],['GET','analytics']
];
for(const [method,path] of restricted){
  assert.equal((await call('/api/'+path,method)).status,401,method+' '+path);
}
assert.equal((await call('/api/content','DELETE')).status,405);
assert.equal((await call('/api/missing')).status,404);
assert.equal((await fetch(base+'/api/enquiries',{method:'POST',body:'example'})).status,415);
for(const headers of [{Origin:base.replace('http:','https:')},{'Sec-Fetch-Site':'cross-site'}]){
  const res=await fetch(base+'/api/enquiries',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'});
  assert.equal(res.status,403);
}
assert.equal((await call('/api/enquiries')).status,401);
assert.equal((await call('/api/content','PUT',{})).status,401);
assert.equal((await call('/api/login','POST',{username:'admin',password:'wrong'})).status,401);
const login=await call('/api/login','POST',{username:'admin',password:'test-only-password'});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];assert.match(login.headers.get('set-cookie'),/HttpOnly/);
const tracking = {enabled:true,pixelId:'1234567890123456'};
assert.deepEqual(await (await call('/api/meta-pixel')).json(),{pixelId:''});
assert.deepEqual(await (await call('/api/meta-tracking','GET',null,cookie)).json(),{enabled:false,pixelId:''});
assert.equal((await call('/api/meta-tracking','PUT',{...tracking,pixelId:'https://example.test'},cookie)).status,400);
assert.equal((await call('/api/meta-tracking','PUT',{...tracking,pixelId:''},cookie)).status,400);
assert.equal((await call('/api/meta-tracking','PUT',tracking,cookie)).status,200);
assert.deepEqual(await (await call('/api/meta-pixel')).json(),{pixelId:tracking.pixelId});
for(const path of ['/','/program/satu-fasa','/banding-program']){
  assert.match((await call(path)).headers.get('content-security-policy'),/https:\/\/connect\.facebook\.net/);
}
assert.doesNotMatch(adminPage.headers.get('content-security-policy'),/facebook/);
let content=await(await call('/api/content')).json();content.heroTitle='Tajuk ujian\nBaris kedua';content.courses[0].fee='RM 9,400';assert.equal((await call('/api/content','PUT',content,cookie)).status,200);
assert.equal((await call('/api/content','PUT',{},cookie)).status,400);
assert.equal((await call('/api/enquiries','POST',{name:'Test'})).status,400);
const input={name:'Ujian sistem',email:'test@example.com',phone:'0100000000',course:'Satu Fasa',message:'Ujian borang',consent:true};
const results=await Promise.all(Array.from({length:3},()=>call('/api/enquiries','POST',input)));assert.ok(results.every(r=>r.status===201));
let enquiries=await(await call('/api/enquiries','GET',null,cookie)).json();assert.equal(enquiries.length,3);
assert.equal((await call('/api/enquiries/'+enquiries[0].id,'PATCH',{status:'Dihubungi'},cookie)).status,200);
const cross=await fetch(base+'/api/content',{method:'PUT',headers:{Origin:'https://other.example','Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(content)});assert.equal(cross.status,403);
const mk=await call('/api/users','POST',{username:'penyunting',name:'Penyunting',role:'editor',password:'editor-pass-1'},cookie);assert.equal(mk.status,201);const staffMk=await call('/api/users','POST',{username:'staf',name:'Staf',role:'staff',password:'staff-pass-12'},cookie);assert.equal(staffMk.status,201);
const ed=(await call('/api/login','POST',{username:'penyunting',password:'editor-pass-1'})).headers.get('set-cookie').split(';')[0],st=(await call('/api/login','POST',{username:'staf',password:'staff-pass-12'})).headers.get('set-cookie').split(';')[0];
for(const [method,path] of restricted.filter(([,path])=>path.startsWith('users')||path==='audit'||path==='meta-tracking')){
  for(const session of [ed,st])assert.equal((await call('/api/'+path,method,null,session)).status,403,method+' '+path);
}
assert.equal((await call('/api/enquiries/'+memberId,'PATCH',{},ed)).status,403);
assert.equal((await call('/api/upload','POST',null,st)).status,403);
assert.equal((await call('/api/content','PUT',content,ed)).status,200);assert.equal((await call('/api/enquiries','GET',null,ed)).status,403);assert.equal((await call('/api/users','GET',null,ed)).status,403);assert.equal((await call('/api/audit','GET',null,ed)).status,403);
assert.equal((await call('/api/enquiries','GET',null,st)).status,200);assert.equal((await call('/api/content','PUT',content,st)).status,403);
const me=(await(await call('/api/users','GET',null,cookie)).json()).find(u=>u.username==='admin');assert.equal((await call('/api/users/'+me.id,'DELETE',null,cookie)).status,403);assert.equal((await call('/api/users/'+me.id,'PATCH',{role:'editor'},cookie)).status,400);
const extraAdmin=await call('/api/users','POST',{username:'protected-admin',name:'Protected admin',role:'admin',password:'fixture-admin-pass'},cookie);
assert.equal(extraAdmin.status,201);
const protectedAdmin=await extraAdmin.json();
assert.equal((await call('/api/users/'+protectedAdmin.id,'DELETE',null,cookie)).status,403);
assert.equal((await call('/api/users/'+me.id,'PATCH',{name:'Should not persist',password:'short'},cookie)).status,400);
const unchanged=(await(await call('/api/users','GET',null,cookie)).json()).find(u=>u.id===me.id);assert.equal(unchanged.name,me.name);
assert.equal((await call('/api/users','POST',{username:'prototype-test',name:'Fixture',role:'toString',password:'fixture-pass-12'},cookie)).status,400);
assert.equal((await call('/api/users','POST',{username:'fixture@example',name:'Fixture',role:'staff',password:'fixture-pass-12'},cookie)).status,201);
assert.equal((await call('/api/login','POST',{username:'admin',password:'nope'})).status,401);
for(const action of ['login','login_failed','user_create','content_update','meta_tracking_update']){const log=await(await call('/api/audit?action='+action,'GET',null,cookie)).json();assert.ok(log.items.some(e=>e.action===action));assert.ok(!JSON.stringify(log).includes('test-only-password'))}
await stop();await start();const logged=await call('/api/login','POST',{username:'admin',password:'test-only-password'}),newCookie=logged.headers.get('set-cookie').split(';')[0];
assert.equal((await(await call('/api/content')).json()).heroTitle,content.heroTitle);enquiries=await(await call('/api/enquiries','GET',null,newCookie)).json();assert.equal(enquiries.length,3);assert.equal(enquiries[0].status,'Dihubungi');
assert.deepEqual(await (await call('/api/meta-pixel')).json(),{pixelId:tracking.pixelId});
assert.equal((await call('/api/meta-tracking','PUT',{...tracking,enabled:false},newCookie)).status,200);
assert.deepEqual(await (await call('/api/meta-pixel')).json(),{pixelId:''});
assert.deepEqual(await (await call('/api/meta-tracking','GET',null,newCookie)).json(),{...tracking,enabled:false});
assert.equal((await call('/api/logout','POST',{},newCookie)).status,200);assert.equal((await call('/api/enquiries','GET',null,newCookie)).status,401);
});

test('anonymous visitor analytics skips bots and signed-in staff',async()=>{
const browser='Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const visit=(payload,ua=browser,cookie)=>fetch(base+'/api/visit',{method:'POST',headers:{'Content-Type':'application/json','User-Agent':ua,...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(payload)});
assert.equal((await visit({path:'/',ref:'www.Google.com',device:'mobile'})).status,204);
assert.equal((await visit({path:'/'})).status,204);
assert.equal((await visit({path:'/program/satu-fasa.html'})).status,204);
assert.equal((await visit({path:'/'},'Googlebot/2.1 (+http://www.google.com/bot.html)')).status,204);
assert.equal((await visit({path:'/<script>'})).status,204);
const login=await call('/api/login','POST',{username:'admin',password:'test-only-password'});const cookie=login.headers.get('set-cookie').split(';')[0];
assert.equal((await visit({path:'/'},browser,cookie)).status,204);
const stats=await(await call('/api/analytics?days=7','GET',null,cookie)).json();
assert.equal(stats.days,7);assert.equal(stats.series.length,7);
assert.equal(stats.views,3);assert.equal(stats.visitors,1);assert.equal(stats.today.views,3);
assert.deepEqual(stats.pages,[{key:'/',count:2},{key:'/program/satu-fasa',count:1}]);
assert.deepEqual(stats.sources,[{key:'(direct)',count:2},{key:'google.com',count:1}]);
assert.deepEqual(stats.devices,[{key:'desktop',count:2},{key:'mobile',count:1}]);
});

test('static cache policy, font types and dot-files',async()=>{
const year='public, max-age=31536000, immutable',revalidate='public, max-age=0, must-revalidate';
const head=async path=>{const r=await fetch(base+path,{method:'HEAD'});return {status:r.status,type:r.headers.get('content-type'),cache:r.headers.get('cache-control')}};
// Throwaway hashed files go in the temp data dir (/assets/* falls back to DATA_DIR/uploads), never in public/assets.
const uploads=join(dir,'uploads');await mkdir(join(uploads,'opt'),{recursive:true});await mkdir(join(uploads,'fonts'),{recursive:true});
await writeFile(join(uploads,'opt','fixture-480-0123abcd.webp'),'RIFF\0\0\0\0WEBP');await writeFile(join(uploads,'opt','fixture.json'),'{}');await writeFile(join(uploads,'fonts','fixture-v1.woff2'),'wOF2');await writeFile(join(uploads,'.fixture'),'secret');
assert.deepEqual(await head('/assets/opt/fixture-480-0123abcd.webp'),{status:200,type:'image/webp',cache:year});
assert.deepEqual(await head('/assets/fonts/fixture-v1.woff2'),{status:200,type:'font/woff2',cache:year});
assert.equal((await head('/assets/opt/fixture.json')).cache,revalidate);
// Real optimised assets, once the media and font steps have produced them.
const fonts=(await readdir(new URL('../public/assets/fonts/',import.meta.url)).catch(()=>[])).filter(f=>f.endsWith('.woff2'));
for(const f of fonts)assert.deepEqual(await head('/assets/fonts/'+f),{status:200,type:'font/woff2',cache:year},f);
const manifest=await readFile(new URL('../public/assets/opt/manifest.json',import.meta.url),'utf8').then(JSON.parse,()=>null);
if(manifest){assert.equal((await head('/assets/opt/manifest.json')).cache,revalidate);for(const v of Object.values(manifest))assert.deepEqual(await head(v.largest),{status:200,type:'image/webp',cache:year},v.largest)}
for(const path of ['/style.css?v=0123abcd','/app.js?v=0123abcd'])assert.equal((await head(path)).cache,year,path);
for(const path of ['/','/?v=1','/program/satu-fasa','/style.css','/style.css?v=','/app.js','/content.json?v=1','/assets/logo-ehsan-tvet.png','/assets/video.mp4'])assert.equal((await head(path)).cache,revalidate,path);
assert.equal((await head('/admin')).cache,'no-store');
for(const path of ['/.htaccess','/%2ehtaccess','/assets/..%2f.htaccess','/.env','/assets/.fixture','/.git/config']){
  const res=await fetch(base+path);assert.equal(res.status,404,path);assert.doesNotMatch(await res.text(),/IfModule|secret/,path);
}
for(const path of ['/','/admin','/program/satu-fasa','/style.css'])assert.doesNotMatch((await fetch(base+path,{method:'HEAD'})).headers.get('content-security-policy'),/fonts\.(?:googleapis|gstatic)\.com/,path);
});
