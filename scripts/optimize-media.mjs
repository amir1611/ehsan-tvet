// Dev-time media optimiser. Run on a Mac: `npm run media` (needs cwebp from `brew install webp`, and macOS sips).
// For every top-level public/assets/*.{jpg,jpeg,png} it adds WebP variants in public/assets/opt/ named
// <stem>-<width>-<hash8>.webp (hash8 = first 8 hex of the SHA-256 of the original file), then writes
// public/assets/opt/manifest.json (original name -> {width,height,srcset,largest}) last and atomically, then deletes
// files in opt/ that the manifest no longer references. Originals are never touched: content.json stores original
// names, and an image without variants (e.g. a fresh CMS upload) keeps being served as is.
// Existing variants are skipped, so re-runs are cheap and byte-identical. Names only change when the source bytes
// change: after editing the encoder settings below, `rm -r public/assets/opt` and re-run.
//
// One-off encodes (sources are fixed; re-run by hand if they change, keep the output names):
// - video.mp4 (the CMS refers to this name, so it is replaced in place), from the 23 MB 720x1280 2.3 Mbps original
//   that is in git history; 540x960 ~480 kbps, 5.5 MB:
//   ffmpeg -i video-original.mp4 -map 0:v:0 -map 0:a:0 -vf scale=540:960:flags=lanczos -c:v libx264 -profile:v high -pix_fmt yuv420p -preset veryslow -crf 32 -c:a aac -b:a 96k -movflags +faststart -map_metadata -1 public/assets/video.mp4
// - link-preview-tvet.jpg (og:image, 1200x1200, ~180 KB), from link-preview-tvet.png, which stays for links already shared:
//   ffmpeg -i public/assets/link-preview-tvet.png -vf scale=1200:1200:flags=lanczos -pix_fmt yuvj420p -q:v 5 -map_metadata -1 -fflags +bitexact -flags:v +bitexact public/assets/link-preview-tvet.jpg
// - favicon.svg (VTracer trace, 38 KB -> 15 KB, renders identically), coordinates rounded to 1 decimal:
//   npx -y svgo@4 -p 1 --multipass -i favicon-traced.svg -o public/assets/favicon.svg
import {readFile,readdir,rename,unlink,writeFile,mkdir,access} from 'node:fs/promises';
import {execFile,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {availableParallelism} from 'node:os';
import {fileURLToPath} from 'node:url';
import {resolve,dirname,extname} from 'node:path';
const assets=resolve(dirname(fileURLToPath(import.meta.url)),'../public/assets'),opt=resolve(assets,'opt');
const SKIP=new Set(['link-preview-tvet']); // social preview: has its own JPEG, never shown on the page
const PHOTO=['-q','78','-m','6'];
const ALPHA=['-near_lossless','60','-z','9']; // logos/graphics with transparency: alpha stays lossless, edges stay crisp
const OVERRIDE={'pengambilan-januari-2027.png':['-q','85','-m','6','-sharp_yuv']}; // poster with small red/white text
const STEPS=[400,800,1200,1600];
const widthsFor=w=>[...new Set([...STEPS.filter(s=>s<0.9*w),Math.min(w,STEPS.at(-1))])].sort((a,b)=>a-b);
const url=f=>'/assets/opt/'+encodeURIComponent(f);
const fail=m=>{console.error('optimize-media: '+m);process.exit(1)};
for(const [cmd,arg,hint] of [['cwebp','-version','Install libwebp: brew install webp'],['sips','--help','sips ships with macOS; run this script on a Mac.']])
  if(spawnSync(cmd,[arg]).error)fail(`"${cmd}" is not available (${hint})`);
const run=(cmd,args)=>new Promise((ok,no)=>execFile(cmd,args,{maxBuffer:1<<24},(e,out,err)=>e?no(Error(`${cmd} failed: ${String(err||e.message).trim()}`)):ok(out)));
const exists=f=>access(f).then(()=>true,()=>false);
const probe=async f=>{const out=await run('sips',['-g','pixelWidth','-g','pixelHeight','-g','hasAlpha','-g','profile','-g','orientation',f]),p={};
  for(const [,k,v] of out.matchAll(/^\s+(\w+): (.*)$/gm))p[k]=v.trim();return p};

await mkdir(opt,{recursive:true});
const sources=(await readdir(assets,{withFileTypes:true})).filter(d=>d.isFile()&&!d.name.startsWith('.')&&/\.(jpe?g|png)$/i.test(d.name)&&!SKIP.has(d.name.slice(0,-extname(d.name).length))).map(d=>d.name).sort();
const manifest={},keep=new Set(['manifest.json']),jobs=[],errors=[];
for(const name of sources){
  try{
    const src=resolve(assets,name),stem=name.slice(0,-extname(name).length);
    const hash=createHash('sha256').update(await readFile(src)).digest('hex').slice(0,8);
    const info=await probe(src),w=+info.pixelWidth,h=+info.pixelHeight;
    if(!(w>0&&h>0))throw Error('could not read the image size');
    if(info.orientation&&info.orientation!=='<nil>'&&info.orientation!=='1'){console.warn(`skip ${name}: EXIF orientation ${info.orientation} (WebP would lose it), original stays in use`);continue}
    const icc=info.profile&&info.profile!=='<nil>'&&!/srgb/i.test(info.profile)?'icc':'none'; // keep a non-sRGB (e.g. Display P3) profile
    const settings=OVERRIDE[name]||(info.hasAlpha==='yes'?ALPHA:PHOTO);
    const files=widthsFor(w).map(vw=>{const file=`${stem}-${vw}-${hash}.webp`;keep.add(file);
      jobs.push({name,file,args:[...settings,'-metadata',icc,...(vw<w?['-resize',String(vw),'0']:[]),src]});return [file,vw]});
    manifest[name]={width:w,height:h,srcset:files.map(([f,vw])=>`${url(f)} ${vw}w`).join(', '),largest:url(files.at(-1)[0])};
  }catch(e){errors.push(`${name}: ${e.message}`)}
}
let made=0,skipped=0;
const encode=async({name,file,args})=>{const out=resolve(opt,file);if(await exists(out)){skipped++;return}
  const tmp=resolve(opt,`.${file}.${process.pid}.tmp`);
  try{await run('cwebp',['-quiet',...args,'-o',tmp]);await rename(tmp,out);made++;console.log('wrote opt/'+file)}
  catch(e){await unlink(tmp).catch(()=>{});errors.push(`${name} -> ${file}: ${e.message}`)}};
const queue=[...jobs];await Promise.all(Array.from({length:Math.min(4,availableParallelism())},async()=>{while(queue.length)await encode(queue.shift())}));
if(errors.length)fail(`manifest NOT updated, nothing deleted:\n  ${errors.join('\n  ')}`);

const json=JSON.stringify(manifest,null,2)+'\n',target=resolve(opt,'manifest.json');
if(await readFile(target,'utf8').catch(()=>'')!==json){const tmp=`${target}.${process.pid}.tmp`;await writeFile(tmp,json);await rename(tmp,target)}
let removed=0;for(const d of await readdir(opt,{withFileTypes:true}))if(d.isFile()&&!keep.has(d.name)){await unlink(resolve(opt,d.name));removed++;console.log('removed opt/'+d.name)}
console.log(`optimize-media: ${sources.length} sources, ${made} variants written, ${skipped} up to date, ${removed} stale removed, ${Object.keys(manifest).length} manifest entries`);
