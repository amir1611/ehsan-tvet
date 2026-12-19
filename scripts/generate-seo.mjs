// Versioned public/content.json is the publishing source. Never read private data/.
// Also keeps every page's <img srcset/sizes> in step with public/assets/opt/manifest.json and adds ?v=<hash> to the
// site's own CSS/JS URLs. Running it twice changes nothing; `--check` writes nothing and fails if a file is out of date.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../public');
const data=JSON.parse(await readFile(resolve(root,'content.json'),'utf8'));
const base='https://ehsantvet.edu.my';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const asset=name=>name?'/assets/'+encodeURIComponent(name):'/assets/favicon.svg';
const check=process.argv.includes('--check'),pending=new Map(),stale=[];
const source=async path=>pending.get(path)??readFile(resolve(root,'.'+path),'utf8');
async function put(path,text){if(await source(path).catch(()=>null)===text)return;pending.set(path,text);stale.push(path)}
// WebP variants of the original images (npm run media). The original stays the src fallback; CMS uploads have none.
const variants=await readFile(resolve(root,'assets/opt/manifest.json'),'utf8').then(JSON.parse,e=>{if(e.code==='ENOENT')return{};throw e});
const variantOf=name=>Object.hasOwn(variants,name)?variants[name]:null;
// How wide each image slot is drawn, in CSS px, measured in Chrome at 320–1920 px against style.css + design.css.
// The hero photo is object-fit:cover at 200% (mobile, 600–1099 px) or 190% (desktop) of a 390/480/580 px tall frame,
// so it is drawn wider than its box. app.js uses the same card value for the course cards it re-renders.
const sizes={
  hero:'(min-width:1100px) 1102px, (min-width:600px) 1020px, 780px',
  card:'(min-width:1100px) calc(43vw - 14px), (min-width:600px) calc(50vw - 54px), calc(100vw - 50px)',
  about:'(min-width:1100px) 38vw, (min-width:600px) calc(100vw - 80px), calc(100vw - 48px)',
  campus:'(min-width:1100px) calc(43vw - 44px), (min-width:600px) calc(50vw - 82px), calc(100vw - 78px)',
  logo:'(min-width:1100px) 130px, 108px',
  poster:'(min-width:1120px) 520px, (min-width:800px) calc(50vw - 40px), calc(100vw - 48px)',
};
const slots={'site.hero.image':'hero','site.about.image':'about','site.brand.logo':'logo'};
const attr=(tag,name)=>tag.match(new RegExp(` ${name}="([^"]*)"`))?.[1];
function setAttr(tag,name,value){const re=new RegExp(` ${name}="[^"]*"`),a=value==null?'':` ${name}="${value}"`;return re.test(tag)?tag.replace(re,()=>a):a?tag.replace(/ src="[^"]*"/,m=>m+a):tag}
const image=(name,slot)=>{const v=name&&variantOf(name);return `src="${asset(name)}"`+(v?` srcset="${v.srcset}" sizes="${sizes[slot]}"`:'')};
// Every <img src="/assets/<name>">: srcset from the manifest (or none), sizes from its data-img slot or its own attribute.
const responsive=html=>html.replace(/<img\b[^>]*>/g,tag=>{
  const src=attr(tag,'src')||'',key=attr(tag,'data-img'),slot=key&&(slots[key]||(/^site\.campus\.figures\.\d+\.image$/.test(key)?'campus':null));
  if(!/^\/assets\/[^/]+$/.test(src))return tag;
  if(slot)tag=setAttr(tag,'sizes',sizes[slot]);
  const v=variantOf(decodeURIComponent(src.slice(8)));
  if(v&&!attr(tag,'sizes'))throw Error('Add a sizes attribute (or a slot in generate-seo.mjs) to '+tag);
  return setAttr(tag,'srcset',v?v.srcset:null);
});
// ?v=<first 8 hex of SHA-256> on our own CSS/JS so a long browser cache never pairs new HTML with old files.
// A module's own static imports are versioned first, so app.js changes when a module it imports changes.
const hashes=new Map();
async function hashOf(path){
  if(!hashes.has(path))hashes.set(path,(async()=>{
    let text=await source(path);
    if(path.endsWith('.js')){
      const imports=[...new Set([...text.matchAll(/\bfrom\s*'\.\/([\w.-]+\.js)(?:\?v=[0-9a-f]{8})?'/g)].map(m=>m[1]))];
      for(const name of imports){const v=await hashOf('/'+name);text=text.replace(new RegExp(`(\\bfrom\\s*')\\./${name.replaceAll('.','\\.')}(?:\\?v=[0-9a-f]{8})?'`,'g'),(_,a)=>`${a}./${name}?v=${v}'`)}
      await put(path,text);
    }
    return createHash('sha256').update(text).digest('hex').slice(0,8);
  })());
  return hashes.get(path);
}
async function versioned(html){
  const re=/((?:href|src)=")(\/[\w/.-]+\.(?:css|js))(?:\?v=[0-9a-f]{8})?"/g,found=new Map();
  for(const [,,path] of html.matchAll(re))found.set(path,await hashOf(path));
  return html.replace(re,(_,a,path)=>`${a}${path}?v=${found.get(path)}"`);
}
const finish=html=>versioned(responsive(html));
const fonts='<link rel="preload" href="/assets/fonts/dm-sans-v17-latin.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/assets/fonts/manrope-v23-latin.woff2" as="font" type="font/woff2" crossorigin>';
const ogImage='<meta property="og:image" content="https://ehsantvet.edu.my/assets/link-preview-tvet.jpg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="1200">';
const org={'@type':'EducationalOrganization','@id':base+'/#institute',name:'Ehsan TVET Institute',url:base+'/',telephone:data.phone,email:data.email,address:data.address,sameAs:['https://www.instagram.com/ehsantvet/']};
const schema=c=>({'@type':'Course','@id':`${base}/program/${c.id}#course`,name:c.title,description:c.description,courseCode:c.code,coursePrerequisites:c.requirements,educationalLevel:c.level,inLanguage:'ms-MY',url:`${base}/program/${c.id}`,provider:{'@id':org['@id']}});
const metaScript='<script type="module" src="/meta-tracking.js"></script><script src="/visit.js" defer></script>';
const ld=graph=>`<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@graph':graph}).replaceAll('<','\\u003c')}</script>`;
for(const c of data.courses)if(!/^[a-z0-9-]+$/.test(c.id))throw Error('Invalid public course ID');
if(new Set(data.courses.map(c=>c.id)).size!==data.courses.length)throw Error('Duplicate programme ID');
const courses=data.courses.map((c,i)=>`<article class="course-card" style="--card-index:${i}"><span class="course-number" aria-hidden="true">0${i+1}</span><div class="course-image"><img ${image(c.image,'card')} alt="${esc(c.title)}" width="1254" height="1254" loading="lazy" decoding="async"><span>${esc(c.level)}</span></div><div class="course-body"><div class="course-labels"><div class="course-code">${esc(c.code)}</div><span class="course-category">${esc(c.category)}</span></div><h3>${esc(c.title)}</h3><p>${esc(c.description)}</p><div class="course-bottom"><strong>${esc(c.fee)}</strong><a href="/program/${c.id}">Lihat program ↗</a></div></div></article>`).join('');
let home=await readFile(resolve(root,'index.html'),'utf8');
if(!home.includes('<!-- courses:start -->')||!home.includes('<!-- courses:end -->'))throw Error('Homepage course markers are missing');
home=home.replace(/<!-- courses:start -->[\s\S]*?<!-- courses:end -->/,()=>`<!-- courses:start -->${courses}<!-- courses:end -->`);
home=home.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/,()=>ld([org,{'@type':'WebSite',url:base+'/',name:'Ehsan TVET Institute',inLanguage:'ms-MY'},{'@type':'FAQPage',mainEntity:data.site.faq.items.map(x=>({'@type':'Question',name:x.q,acceptedAnswer:{'@type':'Answer',text:x.a.replaceAll('{address}',data.address)}}))},...data.courses.map(schema)]));
home=home.replace(/(<p id="hero-text"[^>]*>)[\s\S]*?(<\/p>)/,(_,a,b)=>a+esc(data.heroText)+b);
for(const key of ['phone','email','address']){
 const tag=key==='address'?'p':'a';
 home=home.replace(new RegExp(`(<${tag} id="${key}"[^>]*>)[\\s\\S]*?(</${tag}>)`),(_,a,b)=>a+esc(data[key])+b);
}
for(const [index,item] of data.site.faq.items.entries()){
  for(const [key,tag] of [['q','summary'],['a','p']]){
    const start = `<${tag} data-t="site.faq.items.${index}.${key}">`;
    const offset = home.indexOf(start);
    const end = home.indexOf(`</${tag}>`,offset);
    if(offset<0 || end<0)throw Error('Missing FAQ field: '+index+'.'+key);
    home=home.slice(0,offset+start.length)+esc(item[key].replaceAll('{address}',data.address))+home.slice(end);
  }
}
const phoneDigits=data.phone.replace(/[^0-9]/g,'').replace(/^0/,'60');
for(const [id,href] of [['phone','tel:+'+phoneDigits],['email','mailto:'+data.email],['whatsapp','https://wa.me/'+phoneDigits]]){
  home=home.replace(new RegExp(`(<a id="${id}"[^>]*?href=")[^"]*`),(_,prefix)=>prefix+esc(href));
}
const variantsData=`<script type="application/json" id="image-variants">${JSON.stringify(variants).replaceAll('<','\\u003c')}</script>`;
if(/<script type="application\/json" id="image-variants">[\s\S]*?<\/script>/.test(home))home=home.replace(/<script type="application\/json" id="image-variants">[\s\S]*?<\/script>/,()=>variantsData);
else if(home.includes('<script src="/app.js'))home=home.replace('<script src="/app.js',()=>variantsData+'\n    <script src="/app.js');
else throw Error('Homepage app.js script is missing');
await put('/index.html',await finish(home));
await mkdir(resolve(root,'program'),{recursive:true});
for(const c of data.courses){
 const url=`${base}/program/${c.id}`;
 const related=data.courses.filter(x=>x.id!==c.id).map(x=>`<li><a href="/program/${x.id}">${esc(x.title)}</a></li>`).join('');
 const title = c.level+' · '+c.title+' | Ehsan TVET';
 const body=`<!doctype html><html lang="ms" translate="no"><head><meta charset="utf-8"><meta name="google" content="notranslate"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(c.description)}"><link rel="canonical" href="${url}"><meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(c.description)}"><meta property="og:url" content="${url}">${ogImage}<meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/program.css">${fonts}${ld([org,schema(c)])}${metaScript}</head><body><main class="program-page"><nav aria-label="Navigasi program"><a href="/">Ehsan TVET Institute</a><a href="/#program">Semua program</a><a href="/#hubungi">Hubungi kami</a></nav><p>${esc(c.level)} · ${esc(c.category)}</p><h1>${esc(c.title)}</h1><p class="program-intro">${esc(c.description)}</p><div class="program-layout"><div><dl><dt>Kod program</dt><dd>${esc(c.code)}</dd><dt>Yuran</dt><dd>${esc(c.fee)}</dd><dt>Tempoh</dt><dd>${esc(c.duration)}</dd></dl><h2>Siapakah yang boleh memohon?</h2><p>${esc(c.requirements)}</p><p>Maklumat yuran, tempoh dan pengambilan tertakluk kepada pengesahan institusi.</p><a href="/?program=${c.id}#hubungi" class="button">Tanya tentang program ini ↗</a><h2>Di manakah latihan dijalankan?</h2><p>Latihan dijalankan di Ehsan TVET Institute, ${esc(data.address)}.</p><h2>Bagaimanakah cara menyemak pengambilan?</h2><p>Hubungi penyelaras melalui <a href="tel:+${phoneDigits}">${esc(data.phone)}</a> atau <a href="mailto:${esc(data.email)}">${esc(data.email)}</a> untuk semakan kelayakan dan pengambilan.</p></div><img class="program-poster" ${image(c.image,'poster')} alt="Poster ${esc(c.title)}" width="1254" height="1254" decoding="async"></div><p><a class="compare-link" href="/banding-program">Bandingkan yuran dan syarat semua program</a></p><h2>Program lain di Ehsan TVET</h2><ul class="related">${related}</ul><footer>${esc(data.site.footer.accreditation)}<br>© Ehsan TVET Institute · Port Dickson, Negeri Sembilan</footer></main></body></html>`;
 await put(`/program/${c.id}.html`,await finish(body));
}
const compareUrl=base+'/banding-program';
const compareTitle='Bandingkan Program Elektrik di Port Dickson | Ehsan TVET';
const compareDescription='Bandingkan tahap kelayakan, yuran dan syarat kemasukan bagi program elektrik di Ehsan TVET Institute, Port Dickson.';
const courseNames = new Intl.ListFormat('ms', {type:'conjunction'});
const pathways = [...new Set(data.courses.map(c=>c.category))].map(category=>{
  const levels = data.courses.filter(c=>c.category===category).map(c=>c.level);
  return `<strong>${esc(category)}</strong> merangkumi ${esc(courseNames.format([...new Set(levels)]))}.`;
});
const comparisonList = {
  '@type':'ItemList', url:compareUrl, name:'Perbandingan program elektrik Ehsan TVET',
  itemListElement:data.courses.map((course,index)=>({
    '@type':'ListItem', position:index+1, name:course.title, url:schema(course).url
  }))
};
const comparisonRows=data.courses.map(c=>`<tr>
  <th scope="row"><a href="/program/${c.id}">${esc(c.title)}</a><small>${esc(c.code)}</small></th>
  <td>${esc(c.level)}<small>${esc(c.category)}</small></td>
  <td>${esc(c.fee)}</td><td>${esc(c.requirements)}</td>
</tr>`).join('');
const comparison=`<!doctype html><html lang="ms" translate="no"><head>
<meta charset="utf-8"><meta name="google" content="notranslate"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${compareTitle}</title><meta name="description" content="${compareDescription}">
<link rel="canonical" href="${compareUrl}"><meta property="og:url" content="${compareUrl}">
<meta property="og:type" content="website"><meta property="og:title" content="${compareTitle}">
<meta property="og:description" content="${compareDescription}">${ogImage}
<link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/program.css">${fonts}${ld([comparisonList])}${metaScript}</head>
<body><main class="program-page"><nav aria-label="Navigasi program"><a href="/">Ehsan TVET Institute</a><a href="/#program">Semua program</a></nav>
<h1>Bandingkan program elektrik</h1><h2>Apakah pilihan latihan elektrik di Port Dickson?</h2><p class="program-intro">Ehsan TVET Institute menawarkan ${data.courses.length} program elektrik di Port Dickson. ${pathways.join(' ')}</p>
<div class="compare-scroll" role="region" tabindex="0" aria-label="Perbandingan program"><table>
<caption>Yuran dan syarat kemasukan mengikut program di Ehsan TVET Institute</caption>
<thead><tr><th scope="col">Program</th><th scope="col">Kelayakan</th><th scope="col">Yuran</th><th scope="col">Syarat kemasukan</th></tr></thead>
<tbody>${comparisonRows}</tbody></table></div>
<h2>Bagaimanakah cara mengesahkan yuran dan pengambilan?</h2>
<p>Nyatakan nama atau kod program kepada penyelaras Ehsan TVET melalui <a href="tel:+${phoneDigits}">${esc(data.phone)}</a> untuk menyemak yuran semasa, tempoh latihan dan tarikh pengambilan.</p>
<a class="button" href="/#hubungi">Dapatkan panduan memilih program ↗</a></main></body></html>`;
await put('/banding-program.html',await finish(comparison));
const urls=[base+'/',compareUrl,...data.courses.map(c=>`${base}/program/${c.id}`)];
await put('/sitemap.xml','<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(url=>`<url><loc>${url}</loc></url>`).join('')+'</urlset>\n');
await put('/404.html',await finish(await source('/404.html')));
if(check){if(stale.length){console.error('Out of date, run npm run build:',stale.join(' '));process.exit(1)}console.log('Generated files are up to date.')}
else{for(const [path,text] of pending)await writeFile(resolve(root,'.'+path),text);console.log(`Generated ${data.courses.length} program pages and matching public schema.${stale.length?' Updated: '+stale.join(' '):' Nothing changed.'}`)}
