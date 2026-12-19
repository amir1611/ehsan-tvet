import {auditDetail, enquiryStatus, readAdminResponse} from './admin-language.js';
import {icon} from './icons.js';
const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let content,enquiries,tab='overview',dirty=false,courseView={mode:'list',page:1},contentDraft=null,contentSection='general',me,can=[],users,userView={mode:'list'},auditState={page:1,q:'',action:''};const ROLE_LABEL={admin:'Administrator',editor:'Editor',staff:'Enquiry staff'},ROLE_DESC={admin:'Manage content, programmes, enquiries, users and the audit log.',editor:'Manage website content and programmes.',staff:'View enquiries and update their status.'};const PAGE_SIZE=5;

const categoryLabel={'Sijil Penuh':'Full Certificate','Kursus Pendek':'Short Course'};
async function api(path,options={}){const r=await fetch('/api/'+path,{...options,headers:{'Content-Type':'application/json',...options.headers}});if(r.status===401){$('#panel').hidden=true;$('#login-view').hidden=false}return readAdminResponse(r)}
function status(text,error=false){$('#save-status').textContent=text;$('#save-status').classList.toggle('error',error)}
async function init(session){session??=await api('session');me=session.user;can=session.can;[content,enquiries]=await Promise.all([api('content'),can.includes('enquiries')?api('enquiries'):[]]);
document.querySelectorAll('[data-perm]').forEach(b=>b.hidden=!can.includes(b.dataset.perm));$('.sidebar-label-2').hidden=false;$('#user-name').textContent=me.name;$('#user-role').textContent=ROLE_LABEL[me.role];$('#avatar').textContent=me.name.trim()[0].toUpperCase();
if(!allowed(tab))tab='overview';$('#panel').hidden=false;$('#login-view').hidden=true;render()}
const allowed=t=>{const b=document.querySelector(`[data-tab="${t}"]`);return b&&!b.hidden};
$('#login-form').onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,b=form.querySelector('button');b.disabled=true;try{await api('login',{method:'POST',body:JSON.stringify(Object.fromEntries(new FormData(form)))});form.reset();$('#login-status').textContent='';await init()}catch(e){$('#login-status').textContent=e.message}finally{b.disabled=false}};
$('#logout').onclick=async()=>{if(dirty&&!confirm('Discard unsaved changes?'))return;await api('logout',{method:'POST'});dirty=false;$('#panel').hidden=true;$('#login-view').hidden=false};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{if(dirty&&!confirm('Discard unsaved changes?'))return;dirty=false;tab=b.dataset.tab;courseView={mode:'list',page:1};contentDraft=null;userView={mode:'list'};status('');render()});window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
const input=(key,label,value,multi=false)=>`<label>${label}${multi?`<textarea name="${key}" rows="3" required maxlength="5000">${esc(value)}</textarea>`:`<input name="${key}" value="${esc(value)}" required maxlength="5000">`}</label>`;
function table(items){return items.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>APPLICANT</th><th>PROGRAMME / ENQUIRY</th><th>DATE</th><th>STATUS</th></tr></thead><tbody>${items.map(e=>`<tr><td><strong>${esc(e.name)}</strong><p>${esc(e.email)}</p><p>${esc(e.phone)}</p></td><td class="message">${esc(e.course||'Guidance requested')}<p>${esc(e.message)}</p></td><td>${new Date(e.createdAt).toLocaleDateString('en-MY')}</td><td><select aria-label="Status ${esc(e.name)}" data-status="${e.id}">${Object.keys(enquiryStatus).map(s=>`<option value="${s}" ${s===e.status?'selected':''}>${enquiryStatus[s]}</option>`).join('')}</select></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No enquiries yet. Website enquiries will appear here.</div>'}
function bindStatuses(){document.querySelectorAll('[data-status]').forEach(s=>s.onchange=async()=>{const item=enquiries.find(e=>e.id===s.dataset.status),previous=item.status;s.disabled=true;try{await api('enquiries/'+s.dataset.status,{method:'PATCH',body:JSON.stringify({status:s.value})});item.status=s.value;status('Enquiry status updated.')}catch(e){s.value=previous;status(e.message,true)}finally{s.disabled=false}})}
function render(){document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('selected',b.dataset.tab===tab));$('#tab-title').textContent={overview:'Overview',analytics:'Visitor analytics',content:'Website content',courses:'Programmes & courses',enquiries:'Enquiries',tracking:'Meta Tracking',users:'Users',audit:'Audit log',account:'My account'}[tab];const el=$('#admin-content');if(tab==='overview'){el.innerHTML=`<div class="admin-stats"><div class="stat"><small>Available programmes</small><strong>${content.courses.length}</strong><p>Published on the website</p></div>${can.includes('enquiries')?`<div class="stat"><small>Total enquiries</small><strong>${enquiries.length}</strong><p>From prospective trainees</p></div><div class="stat"><small>Awaiting contact</small><strong>${enquiries.filter(e=>e.status==='Baharu').length}</strong><p>Awaiting follow-up</p></div>`:''}</div><div class="welcome-card"><h2>Programme management</h2><p>Keep programme details up to date and follow up with prospective trainees.</p><a class="button lime" href="/" target="_blank">View website ↗</a></div>${can.includes('enquiries')?`<div class="admin-card"><h2>Recent enquiries</h2>${table(enquiries.slice(0,5))}</div>`:''}`;bindStatuses()}
if(tab==='content'){renderContent();return}
if(tab==='courses'){renderCourses();return}
if(tab==='tracking'){renderTracking(el);return}
if(tab==='analytics'){renderAnalytics(el);return}
if(tab==='users'){renderUsers();return}if(tab==='audit'){renderAudit();return}if(tab==='account'){renderAccount();return}
if(tab==='enquiries'){el.innerHTML=`<div class="admin-card"><div class="admin-actions"><select id="filter-status" aria-label="Filter by status"><option>All statuses</option>${Object.entries(enquiryStatus).map(([value,label])=>`<option value="${value}">${label}</option>`).join('')}</select><button id="export" class="button">Export CSV ↓</button></div><div id="enquiry-table">${table(enquiries)}</div></div>`;bindStatuses();$('#filter-status').onchange=e=>{$('#enquiry-table').innerHTML=table(enquiries.filter(x=>e.target.value==='All statuses'||x.status===e.target.value));bindStatuses()};$('#export').onclick=()=>{const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';const csv='\uFEFF'+[['Name','Email','Phone','Programme','Enquiry','Status','Date'],...enquiries.map(e=>[e.name,e.email,e.phone,e.course,e.message,enquiryStatus[e.status]||e.status,e.createdAt])].map(r=>r.map(cell).join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='ehsan-tvet-enquiries.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}}}
let analyticsDays=30;
async function renderAnalytics(container) {
  container.innerHTML = '<div class="admin-card"><p role="status">Loading visitor analytics…</p></div>';
  let data;
  try { data = await api('analytics?days='+analyticsDays); }
  catch (error) { container.innerHTML = `<div class="admin-card"><p class="error">${esc(error.message)}</p></div>`; return; }
  if (tab !== 'analytics') return;
  const n = v => Number(v).toLocaleString('en-MY');
  const courseTitle = Object.fromEntries(content.courses.map(c => ['/program/'+c.id, c.title]));
  const pageName = p => p === '/' ? 'Homepage' : p === '/banding-program' ? 'Programme comparison' : courseTitle[p] || p;
  const sourceName = s => s === '(direct)' ? 'Direct / bookmarks / apps' : s === '(other)' ? 'Other' : s;
  const deviceName = {mobile:'Phone',tablet:'Tablet',desktop:'Computer'};
  const max = Math.max(1, ...data.series.map(d => d.visitors));
  const dayLabel = d => new Date(d+'T00:00:00').toLocaleDateString('en-MY',{day:'numeric',month:'short'});
  const list = (rows, name, empty) => rows.length ? `<table class="admin-table analytics-table"><tbody>${rows.map(r => `<tr><td>${esc(name(r.key))}</td><td>${n(r.count)}</td></tr>`).join('')}</tbody></table>` : `<p class="analytics-empty">${empty}</p>`;
  const deviceTotal = data.devices.reduce((s,d) => s+d.count, 0) || 1;
  container.innerHTML = `
    <div class="analytics-range" role="group" aria-label="Date range">${[7,30,90].map(d => `<button class="${d===data.days?'selected':''}" data-days="${d}">Last ${d} days</button>`).join('')}</div>
    <div class="admin-stats">
      <div class="stat"><small>Visitors</small><strong>${n(data.visitors)}</strong><p>Last ${data.days} days</p></div>
      <div class="stat"><small>Page views</small><strong>${n(data.views)}</strong><p>Last ${data.days} days</p></div>
      <div class="stat"><small>Today</small><strong>${n(data.today.visitors)}</strong><p>${n(data.today.views)} page views</p></div>
    </div>
    <div class="admin-card analytics-chart-card">
      <h3>Daily visitors</h3>
      <div class="analytics-chart" role="img" aria-label="Daily visitors for the last ${data.days} days">${data.series.map(d => `<span title="${dayLabel(d.day)}: ${n(d.visitors)} visitors, ${n(d.views)} page views" style="--h:${Math.round(d.visitors/max*100)}%"></span>`).join('')}</div>
      <div class="analytics-axis"><span>${dayLabel(data.series[0].day)}</span><span>${dayLabel(data.series.at(-1).day)}</span></div>
    </div>
    <div class="analytics-grid">
      <div class="admin-card"><h3>Top pages</h3>${list(data.pages, pageName, 'No visits yet.')}</div>
      <div class="admin-card"><h3>Where visitors came from</h3>${list(data.sources, sourceName, 'No visits yet.')}</div>
      <div class="admin-card"><h3>Devices</h3>${data.devices.length ? data.devices.map(d => `<div class="analytics-device"><span>${deviceName[d.key]||esc(d.key)}</span><span>${Math.round(d.count/deviceTotal*100)}%</span><i style="--w:${Math.round(d.count/deviceTotal*100)}%"></i></div>`).join('') : '<p class="analytics-empty">No visits yet.</p>'}</div>
    </div>
    <p class="admin-help">Counts are anonymous: no cookies and no IP addresses are stored. A visitor is counted once per day, so the total adds up daily visitors. Bots and signed-in staff are not counted. Times use Malaysia time.</p>`;
  container.querySelectorAll('[data-days]').forEach(b => b.onclick = () => { analyticsDays = Number(b.dataset.days); renderAnalytics(container); });
}
async function renderTracking(container) {
  container.innerHTML = '<div class="admin-card"><p role="status">Loading Meta Pixel settings…</p></div>';
  const card = container.firstElementChild;
  try {
    const {enabled,pixelId} = await api('meta-tracking');
    if (!card.isConnected) return;
    card.innerHTML = `<p class="admin-help">Copy the Pixel ID from your website data source in Meta Events Manager.
      The website records page views, submitted enquiries and WhatsApp clicks for visitors who allow ad measurement.</p>
      <form id="meta-tracking-form">
        <label>Meta Pixel ID<input name="pixelId" inputmode="numeric" pattern="[0-9]{5,25}"
          maxlength="25" autocomplete="off" value="${esc(pixelId)}"></label>
        <label class="check"><input name="enabled" type="checkbox" ${enabled?'checked':''}> Enable Meta Pixel</label>
        <button class="button" type="submit">Save settings ↗</button>
      </form>`;
    const form = card.querySelector('form');
    const {pixelId: idInput,enabled: toggle} = form.elements;
    idInput.required = toggle.checked;
    form.oninput = () => {
      idInput.required = toggle.checked;
      dirty = true;
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const button = form.querySelector('button');
      const body = JSON.stringify({enabled:toggle.checked,pixelId:idInput.value});
      idInput.disabled = toggle.disabled = button.disabled = true;
      try {
        await api('meta-tracking',{method:'PUT',body});
        if (!card.isConnected) return;
        dirty = false;
        status('Meta Pixel settings saved.');
      } catch (error) {
        if (card.isConnected) status(error.message,true);
      } finally {
        idInput.disabled = toggle.disabled = button.disabled = false;
      }
    };
  } catch (error) {
    if (card.isConnected) card.querySelector('p').textContent = error.message;
  }
}
const steps=['Basic information','Programme details','Image & review'];
const courseImg=c=>c.image?'/assets/'+encodeURIComponent(c.image):'/assets/favicon.svg';
function renderCourses(){courseView.mode==='list'?renderCourseList():renderWizard()}
function renderCourseList(){const el=$('#admin-content'),rows=content.courses.map((c,index)=>({c,index})).reverse(),pages=Math.max(1,Math.ceil(rows.length/PAGE_SIZE));courseView.page=Math.min(courseView.page,pages);const slice=rows.slice((courseView.page-1)*PAGE_SIZE,courseView.page*PAGE_SIZE);
el.innerHTML=`<div class="admin-card"><div class="admin-actions"><div><h2>Programmes</h2><p class="admin-help-inline">${rows.length} programmes · newest first</p></div><button id="add-course" class="button">+ Add programme</button></div>${slice.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>PROGRAMME</th><th>CATEGORY</th><th>FEE</th><th>DURATION</th><th></th></tr></thead><tbody>${slice.map(({c,index})=>`<tr><td><div class="course-cell"><img class="thumb" src="${courseImg(c)}" alt=""><div><strong>${esc(c.title)}</strong><p>${esc(c.code)} · ${esc(c.level)}</p></div></div></td><td>${esc(categoryLabel[c.category]||c.category)}</td><td>${esc(c.fee)}</td><td>${esc(c.duration)}</td><td class="row-actions"><button class="icon-btn" data-edit="${index}" aria-label="View ${esc(c.title)}" title="View or edit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg></button><button class="icon-btn danger" data-delete="${index}" aria-label="Delete ${esc(c.title)}" title="Delete"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6"/></svg></button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No programmes yet. Select “Add programme” to get started.</div>'}<div class="pager"><span>Page ${courseView.page} / ${pages}</span><div><button class="button ghost" id="prev" ${courseView.page<=1?'disabled':''}>← Previous</button><button class="button ghost" id="next" ${courseView.page>=pages?'disabled':''}>Next →</button></div></div></div>`;
$('#add-course').onclick=()=>{courseView={mode:'wizard',index:null,step:0,draft:{id:'',title:'',level:'',category:'Sijil Penuh',code:'',fee:'',duration:'',description:'',requirements:'',image:'',pdf:''}};renderCourses()};
$('#prev').onclick=()=>{courseView.page--;renderCourses()};$('#next').onclick=()=>{courseView.page++;renderCourses()};
el.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{const index=Number(b.dataset.edit);courseView={mode:'wizard',index,step:0,draft:structuredClone(content.courses[index]),page:courseView.page};renderCourses()});
el.querySelectorAll('[data-delete]').forEach(b=>b.onclick=async()=>{const c=content.courses[Number(b.dataset.delete)];if(!confirm(`Delete programme “${c.title}”? This action cannot be undone.`))return;const updated=structuredClone(content);updated.courses.splice(Number(b.dataset.delete),1);try{await api('content',{method:'PUT',body:JSON.stringify(updated)});content=updated;status('Programme deleted.');renderCourses()}catch(e){status(e.message,true)}})}
function collectStep(){const form=$('#wizard-form');if(!form)return;for(const [k,v]of new FormData(form))courseView.draft[k]=v}
function stepFields(d,step){if(step===0)return `${input('title','Programme name',d.title)}<div class="form-row">${input('code','Programme code',d.code)}${input('level','Level / qualification',d.level)}</div><label>Category<select name="category">${Object.keys(categoryLabel).map(o=>`<option value="${o}" ${d.category===o?'selected':''}>${categoryLabel[o]}</option>`).join('')}</select></label>`;
if(step===1)return `<div class="form-row">${input('fee','Fee',d.fee)}${input('duration','Duration',d.duration)}</div>${input('description','Description',d.description,true)}${input('requirements','Entry requirements',d.requirements,true)}`;
return `<div class="upload-box"><img id="img-preview" class="img-preview" src="${courseImg(d)}" alt="Programme image"><div><strong>Programme image</strong><p>JPG, PNG or WebP, up to 4 MB. Shown on the programme card. Recommended: 1200 × 600 px (2 : 1 landscape), JPG under 300 KB. The whole image is shown; keep the top-left and top-right corners clear, where the level label and number sit.</p><label class="button ghost file-btn">${d.image?'Change image':'Upload image'}<input type="file" id="image-file" accept="image/jpeg,image/png,image/webp" hidden></label><p id="upload-status" role="status"></p></div></div><dl class="review">${[['Name',d.title],['Code',d.code],['Level',d.level],['Category',categoryLabel[d.category]||d.category],['Fee',d.fee],['Duration',d.duration],['Description',d.description],['Requirements',d.requirements]].map(([k,v])=>`<dt>${k}</dt><dd>${esc(v)||'—'}</dd>`).join('')}</dl>`}
function renderWizard(){const {draft:d,step,index}=courseView,isNew=index===null;
$('#admin-content').innerHTML=`<div class="admin-card"><button class="link-btn back" id="back-list">← Back to list</button><h2>${isNew?'New programme':esc(d.title||'Edit programme')}</h2><ol class="stepper">${steps.map((s,i)=>`<li class="${i===step?'current':i<step?'done':''}"><span>${i<step?'✓':i+1}</span>${s}</li>`).join('')}</ol><form id="wizard-form" novalidate>${stepFields(d,step)}<div class="wizard-nav">${step>0?'<button type="button" class="button ghost" id="prev-step">← Back</button>':'<span></span>'}${step<2?'<button type="submit" class="button">Next →</button>':'<button type="submit" class="button">Save programme ↗</button>'}</div></form></div>`;
const form=$('#wizard-form');form.oninput=()=>{dirty=true;status('Unsaved changes')};
$('#back-list').onclick=()=>{if(dirty&&!confirm('Discard unsaved changes?'))return;dirty=false;status('');courseView={mode:'list',page:courseView.page||1};renderCourses()};
if($('#prev-step'))$('#prev-step').onclick=()=>{collectStep();courseView.step--;renderCourses()};
if(step===2)$('#image-file').onchange=uploadImage;
form.onsubmit=async e=>{e.preventDefault();if(step<2){const fields=[...form.querySelectorAll('input:not([type=file]),textarea')];const bad=fields.find(f=>!f.value.trim());if(bad){bad.focus();status('Complete all fields.',true);return}status(dirty?'Unsaved changes':'');collectStep();courseView.step++;renderCourses();return}
const c=courseView.draft;if(!c.title.trim()||!c.code.trim()||!c.level.trim()||!c.fee.trim()||!c.duration.trim()||!c.description.trim()||!c.requirements.trim()){status('Complete all fields in steps 1 and 2.',true);return}
const updated=structuredClone(content);if(isNew){let base=c.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'program',id=base,n=2;while(updated.courses.some(x=>x.id===id))id=base+'-'+n++;c.id=id;updated.courses.push(c)}else updated.courses[index]=c;
const b=form.querySelector('button[type=submit]');b.disabled=true;status('Saving…');try{await api('content',{method:'PUT',body:JSON.stringify(updated)});content=updated;dirty=false;courseView={mode:'list',page:1};renderCourses();status(isNew?'Programme added.':'Programme updated.')}catch(e){status(e.message,true);b.disabled=false}}}
async function uploadImage(e){const file=e.target.files[0],msg=$('#upload-status');if(!file)return;
msg.className='';msg.textContent='Uploading…';try{courseView.draft.image=await postImage(file);$('#img-preview').src=courseImg(courseView.draft);msg.textContent='Image uploaded. Select Save programme to publish it.';dirty=true;status('Unsaved changes')}catch(err){msg.textContent=err.message;msg.className='error'}}
const T=(p,l,h)=>({p,l,t:'text',h}),A=(p,l,h)=>({p,l,t:'area',h}),I=(p,l,h)=>({p,l,t:'image',h}),V=(p,l,h)=>({p,l,t:'video',h}),G=g=>({g});
const rep=(n,f)=>Array.from({length:n},(_,i)=>f(i)).flat();
const LINES='Press Enter to start a new line.',ACCENT='Lines after the first use the accent colour.';
const SECTIONS=[
{id:'general',label:'General',anchor:'',fields:[G('Logo'),I('site.brand.logo','Logo image','Recommended: 720 × 267 px (wide, about 2.7 : 1), PNG with a transparent background. Shown small in the header and footer, so keep it simple and readable. Under 200 KB.'),T('site.brand.name','Logo description (for screen readers)'),G('Navigation menu'),T('site.nav.about','About link'),T('site.nav.programs','Programmes link'),T('site.nav.campus','Campus link'),T('site.nav.faq','FAQ link'),T('site.nav.cta','Header button'),G('Website footer'),T('site.footer.tagline','Tagline'),T('site.footer.accreditation','Accreditation'),T('site.footer.copyright','Copyright'),T('site.footer.facebook','Facebook link','Full link starting with https://. Leave empty to hide the icon.'),T('site.footer.instagram','Instagram link','Full link starting with https://. Leave empty to hide the icon.'),T('site.footer.threads','Threads link','Full link starting with https://. Leave empty to hide the icon.'),T('site.footer.tiktok','TikTok link','Full link starting with https://. Leave empty to hide the icon.')]},
{id:'hero',label:'Hero',anchor:'',fields:[A('heroTitle','Main heading',ACCENT),A('heroText','Introduction'),T('site.hero.eyebrow','Text above heading'),T('site.hero.accreditation','Accreditation badge','Shown above the main heading. Leave empty to hide the badge.'),T('site.hero.cta','Primary button label'),T('site.hero.videoButton','Video button label'),I('site.hero.image','Hero image','Recommended: 1600 × 1600 px (square) photo, JPG under 400 KB. No text: the frame has an arched top and only the centre of the photo shows, so keep people and key details in the middle third.'),G('Text below buttons'),T('site.hero.footLine1','Line 1'),T('site.hero.footLine2','Line 2 (bold)')]},
{id:'programs',label:'Programmes',anchor:'#program',note:'Manage programme cards under Programmes & courses.',fields:[T('site.programs.eyebrow','Text above heading'),A('site.programs.heading','Section heading',ACCENT),A('site.programs.intro','Introduction',LINES),G('Filter buttons'),T('site.programs.filterAll','All programmes'),T('site.programs.filterFull','Full certificate'),T('site.programs.filterShort','Short course'),T('site.programs.cardLink','Card button'),G('Programme cards and details window'),T('site.programs.detailFee','Fee label'),T('site.programs.detailDuration','Duration label'),T('site.programs.detailRequirements','Requirements heading'),T('site.programs.detailCta','Interest button')]},
{id:'about',label:'About us',anchor:'#tentang',fields:[I('site.about.image','Image','Recommended: 1400 × 1400 px (square), JPG under 400 KB. The whole image is shown, so a designed poster with text works too.'),T('site.about.eyebrow','Text above heading'),A('site.about.heading','Section heading',ACCENT),A('site.about.text','Introduction'),...rep(3,i=>[G(`Reason ${i+1}`),T(`site.about.reasons.${i}.title`,'Heading'),A(`site.about.reasons.${i}.text`,'Description')])]},
{id:'campus',label:'Campus',anchor:'#kampus',fields:[T('site.campus.eyebrow','Text above heading'),A('site.campus.heading','Section heading'),T('site.campus.videoLink','Video link label'),V('site.campus.video','Campus video','Plays from the video buttons in the hero and campus sections. Recommended: MP4 (H.264), portrait 720 × 1280 or 1080 × 1920 px, ideally under 30 MB (maximum 100 MB). Smaller files start faster on phones.'),...rep(4,i=>[G(`Photo ${i+1}`),I(`site.campus.figures.${i}.image`,'Image','Recommended: 1600 × 1600 px (square), JPG under 400 KB. The whole image is shown, so posters with text work too. Use the same size for all four photos so the grid lines up.'),T(`site.campus.figures.${i}.kicker`,'Label'),T(`site.campus.figures.${i}.title`,'Heading')])]},
{id:'faq',label:'FAQ',anchor:'#soalan',fields:[T('site.faq.eyebrow','Text above heading'),A('site.faq.heading','Section heading',LINES),A('site.faq.intro','Introduction',LINES),...rep(5,i=>[G(`Question ${i+1}`),T(`site.faq.items.${i}.q`,'Question'),A(`site.faq.items.${i}.a`,'Answer',i===3?'{address} displays the institute address from the Contact tab.':undefined)])]},
{id:'contact',label:'Contact',anchor:'#hubungi',fields:[T('site.contact.eyebrow','Text above heading'),A('site.contact.heading','Section heading','The third line uses the accent colour.'),A('site.contact.intro','Introduction'),T('site.contact.whatsapp','WhatsApp button label'),A('site.contact.whatsappMessage','WhatsApp message','Pre-filled text when a visitor opens WhatsApp.'),G('Contact details'),T('phone','Phone / WhatsApp'),T('email','Coordinator email'),A('address','Institute address'),T('site.contact.phoneLabel','Phone label'),T('site.contact.emailLabel','Email label'),T('site.contact.addressLabel','Address label'),G('Map'),T('site.contact.mapQuery','Map search','The place Google Maps shows, such as the business name. Leave empty to use the institute address.'),T('site.contact.mapLink','Google Maps link','Business profile link. Leave empty to hide the link.'),T('site.contact.mapLinkLabel','Google Maps link label')]},
{id:'form',label:'Enquiry form',anchor:'#enquiry-form',fields:[G('Fields'),T('site.form.name','Name label'),T('site.form.namePlaceholder','Name placeholder'),T('site.form.phone','Phone label'),T('site.form.phonePlaceholder','Phone placeholder'),T('site.form.email','Email label'),T('site.form.emailPlaceholder','Email placeholder'),T('site.form.course','Programme label'),T('site.form.courseDefault','Programme default option'),T('site.form.message','Question label'),T('site.form.optional','Optional marker'),T('site.form.messagePlaceholder','Question placeholder'),A('site.form.consent','Consent text'),T('site.form.submit','Submit button'),G('Messages'),T('site.form.sending','While sending'),A('site.form.success','After sending'),A('site.form.error','If sending fails'),A('site.form.staticNotice','When the form is unavailable')]}
];
const getPath=(o,p)=>p.split('.').reduce((x,k)=>x?.[k],o),setPath=(o,p,v)=>{const k=p.split('.'),last=k.pop();k.reduce((x,key)=>x[key],o)[last]=v};
const assetUrl=n=>n?'/assets/'+encodeURIComponent(n):'/assets/favicon.svg';
function fieldHtml(f,i){if(f.g)return `<h3 class="field-group">${esc(f.g)}</h3>`;const v=getPath(contentDraft,f.p)??'',hint=f.h?`<small class="field-hint">${esc(f.h)}</small>`:'';
if(f.t==='image')return `<div class="field image-field"><span class="field-label">${esc(f.l)}</span><div class="upload-box"><img class="img-preview" data-preview="${f.p}" src="${assetUrl(v)}" alt=""><div><p>JPG, PNG or WebP, up to 4 MB.</p><label class="button ghost file-btn">Change image<input type="file" accept="image/jpeg,image/png,image/webp" data-image="${f.p}" hidden></label><p class="upload-msg" role="status"></p>${hint}</div></div></div>`;
if(f.t==='video')return `<div class="field image-field"><span class="field-label">${esc(f.l)}</span><div class="upload-box"><video class="img-preview" src="${assetUrl(v)}" controls muted playsinline preload="metadata"></video><div><p>MP4 (H.264), up to 100 MB.</p><label class="button ghost file-btn">Change video<input type="file" accept="video/mp4" data-video="${f.p}" hidden></label><p class="upload-msg" role="status"></p>${hint}</div></div></div>`;
return `<label class="field">${esc(f.l)}${f.t==='area'?`<textarea data-path="${f.p}" rows="${Math.min(6,Math.max(3,Math.ceil(String(v).length/70)))}" maxlength="5000">${esc(v)}</textarea>`:`<input data-path="${f.p}" value="${esc(v)}" maxlength="5000">`}${hint}</label>`}
function renderContent(){contentDraft??=structuredClone(content);const sec=SECTIONS.find(x=>x.id===contentSection),el=$('#admin-content');
el.innerHTML=`<div class="admin-card"><p class="admin-help">Each tab edits a homepage section. Select <strong>Preview</strong> to review your changes, then <strong>Save changes</strong> to publish them.</p><div class="subtabs" role="tablist">${SECTIONS.map(x=>`<button type="button" role="tab" aria-selected="${x.id===contentSection}" class="${x.id===contentSection?'active':''}" data-section="${x.id}">${x.label}</button>`).join('')}</div>${sec.note?`<p class="admin-help-inline">${sec.note}</p>`:''}<form id="site-form" novalidate>${sec.fields.map(fieldHtml).join('')}<div class="wizard-nav"><span></span><div class="btn-pair"><button type="button" class="button ghost" id="preview-btn">◉ Preview</button><button type="submit" class="button">Save changes ↗</button></div></div></form></div>`;
el.querySelectorAll('[data-section]').forEach(b=>b.onclick=()=>{contentSection=b.dataset.section;renderContent()});
const form=$('#site-form');form.oninput=e=>{if(!e.target.dataset.path)return;setPath(contentDraft,e.target.dataset.path,e.target.value);dirty=true;status('Unsaved changes')};
form.querySelectorAll('[data-image]').forEach(inp=>inp.onchange=()=>uploadSiteImage(inp));form.querySelectorAll('[data-video]').forEach(inp=>inp.onchange=()=>uploadSiteVideo(inp));
$('#preview-btn').onclick=()=>openPreview(sec);form.onsubmit=saveContent}
// Photos over 1600 px or ~600 KB are scaled to 1600 px and re-encoded in the browser before upload:
// WebP where the browser can encode it, otherwise JPEG (transparent PNG/WebP stay PNG). The smaller of the two files is sent.
async function shrinkImage(file){let bmp;try{bmp=await createImageBitmap(file,{imageOrientation:'from-image'}).catch(()=>createImageBitmap(file))}catch{return file}
try{const scale=Math.min(1,1600/Math.max(bmp.width,bmp.height));if(scale===1&&file.size<=600*1024)return file;
const c=document.createElement('canvas'),g=c.getContext('2d'),encode=type=>new Promise(r=>c.toBlob(r,type,0.82));c.width=Math.round(bmp.width*scale);c.height=Math.round(bmp.height*scale);g.imageSmoothingQuality='high';g.drawImage(bmp,0,0,c.width,c.height);
let out=await encode('image/webp');if(out?.type!=='image/webp'){let alpha=false;if(file.type!=='image/jpeg'){const d=g.getImageData(0,0,c.width,c.height).data;for(let i=3;i<d.length&&!alpha;i+=4)alpha=d[i]<255}out=await encode(alpha?'image/png':'image/jpeg')}
return out&&out.size<file.size?out:file}catch{return file}finally{bmp.close()}}
async function postImage(file){if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Choose a JPG, PNG or WebP image.');file=await shrinkImage(file);if(file.size>4*1024*1024)throw Error('The image must be 4 MB or smaller.');const r=await fetch('/api/upload',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file}),b=await readAdminResponse(r);return b.name}
async function uploadSiteImage(inp){const file=inp.files[0],msg=inp.closest('.upload-box').querySelector('.upload-msg');if(!file)return;msg.className='upload-msg';msg.textContent='Uploading…';try{const name=await postImage(file);setPath(contentDraft,inp.dataset.image,name);inp.closest('.upload-box').querySelector('img').src=assetUrl(name);msg.textContent='Image uploaded. Save changes to publish it.';dirty=true;status('Unsaved changes')}catch(e){msg.textContent=e.message;msg.className='upload-msg error'}}
async function uploadSiteVideo(inp){const file=inp.files[0],box=inp.closest('.upload-box'),msg=box.querySelector('.upload-msg');if(!file)return;msg.className='upload-msg';
if(file.type!=='video/mp4'){msg.textContent='Choose an MP4 video.';msg.className='upload-msg error';return}if(file.size>100*1024*1024){msg.textContent='The video must be 100 MB or smaller.';msg.className='upload-msg error';return}
msg.textContent='Uploading…';try{const r=await fetch('/api/upload-video',{method:'POST',headers:{'Content-Type':'video/mp4'},body:file}),b=await readAdminResponse(r);setPath(contentDraft,inp.dataset.video,b.name);box.querySelector('video').src=assetUrl(b.name);msg.textContent='Video uploaded. Save changes to publish it.';dirty=true;status('Unsaved changes')}catch(e){msg.textContent=e.message;msg.className='upload-msg error'}}
async function saveContent(e){e.preventDefault();for(const sec of SECTIONS){const miss=sec.fields.find(f=>f.p&&!f.p.startsWith('site.')&&!String(getPath(contentDraft,f.p)||'').trim());if(miss){contentSection=sec.id;renderContent();status(`“${miss.l}” is required.`,true);return}}
const b=e.currentTarget.querySelector('button[type=submit]');b.disabled=true;status('Saving…');try{await api('content',{method:'PUT',body:JSON.stringify(contentDraft)});content=structuredClone(contentDraft);dirty=false;status('Changes saved.')}catch(err){status(err.message,true)}finally{b.disabled=false}}
let previewDialog;
function openPreview(sec){if(!previewDialog){previewDialog=document.createElement('dialog');previewDialog.id='preview-dialog';previewDialog.innerHTML=`<div class="preview-bar"><strong id="preview-title"></strong><div class="device-toggle"><button type="button" data-device="desktop" class="active">Desktop</button><button type="button" data-device="mobile">Mobile</button></div><button type="button" class="preview-close" aria-label="Close preview">×</button></div><div class="preview-stage"><iframe title="Website preview"></iframe></div>`;document.body.append(previewDialog);
previewDialog.querySelector('.preview-close').onclick=()=>previewDialog.close();previewDialog.querySelectorAll('[data-device]').forEach(b=>b.onclick=()=>{previewDialog.querySelectorAll('[data-device]').forEach(x=>x.classList.toggle('active',x===b));previewDialog.querySelector('.preview-stage').dataset.device=b.dataset.device});previewDialog.addEventListener('close',()=>previewDialog.querySelector('iframe').src='about:blank')}
const frame=previewDialog.querySelector('iframe');previewDialog.querySelector('#preview-title').textContent='Preview · '+sec.label+' (unsaved)';
frame.onload=()=>{if(frame.src==='about:blank'||!frame.src)return;frame.contentWindow.postMessage({type:'preview',content:contentDraft,anchor:sec.anchor},location.origin)};frame.src='/?preview=1';previewDialog.showModal()}
const ACTION={meta_tracking_update:['Meta Tracking update',''],login:['Sign-in','ok'],login_failed:['Failed sign-in','bad'],logout:['Sign-out',''],content_update:['Content update',''],course_create:['Programme creation','ok'],course_update:['Programme update',''],course_delete:['Delete programme','bad'],enquiry_status:['Enquiry status',''],upload:['Upload image',''],user_create:['User creation','ok'],user_update:['User update',''],user_delete:['Delete user','bad'],password_change:['Change password',''],password_reset:['Password reset','warn']};
const dt=iso=>new Date(iso).toLocaleString('en-MY',{dateStyle:'medium',timeStyle:'short'});
const ICON={edit:icon('pencil'),trash:icon('trash-2')};
async function renderUsers(){const el=$('#admin-content');try{users=await api('users')}catch(e){el.innerHTML=`<div class="admin-card"><p class="error">${esc(e.message)}</p></div>`;return}
if(userView.mode==='form')return renderUserForm();
el.innerHTML=`<div class="admin-card"><div class="admin-actions"><div><h2>Users</h2><p class="admin-help-inline">${users.length} accounts · access depends on role</p></div><button id="add-user" class="button">+ Add user</button></div><div class="role-legend">${Object.keys(ROLE_LABEL).map(r=>`<div><span class="badge role-${r}">${ROLE_LABEL[r]}</span><p>${ROLE_DESC[r]}</p></div>`).join('')}</div><div class="table-scroll"><table class="admin-table"><thead><tr><th>USER</th><th>ROLE</th><th>STATUS</th><th>LAST SIGN-IN</th><th class="actions-heading">ACTIONS</th></tr></thead><tbody>${users.map(u=>`<tr><td><strong>${esc(u.name)}</strong>${u.id===me.id?' <span class="badge">You</span>':''}<p>@${esc(u.username)}</p></td><td><span class="badge role-${u.role}">${ROLE_LABEL[u.role]}</span></td><td><span class="badge ${u.active?'ok':'bad'}">${u.active?'Active':'Inactive'}</span></td><td>${u.lastLoginAt?dt(u.lastLoginAt):'Never'}</td><td class="row-actions"><button class="icon-btn" data-uedit="${u.id}" aria-label="Edit ${esc(u.name)}" title="Edit">${ICON.edit}</button><button class="icon-btn" data-reset="${u.id}" aria-label="Reset password for ${esc(u.name)}" title="Reset password">${icon('key-round')}</button>${u.role==='admin'?'':`<button class="icon-btn danger" data-udel="${u.id}" aria-label="Delete ${esc(u.name)}" title="Delete">${ICON.trash}</button>`}</td></tr>`).join('')}</tbody></table></div></div>`;
$('#add-user').onclick=()=>{userView={mode:'form',id:null};renderUsers()};
el.querySelectorAll('[data-reset]').forEach(button=>button.onclick=()=>resetUserPassword(users.find(user=>user.id===button.dataset.reset)));
el.querySelectorAll('[data-uedit]').forEach(b=>b.onclick=()=>{userView={mode:'form',id:b.dataset.uedit};renderUsers()});
el.querySelectorAll('[data-udel]').forEach(b=>b.onclick=async()=>{const u=users.find(x=>x.id===b.dataset.udel);if(!confirm(`Delete user “${u.name}” (@${u.username})? This action cannot be undone.`))return;try{await api('users/'+u.id,{method:'DELETE'});status('User deleted.');renderUsers()}catch(e){status(e.message,true)}})}
function renderUserForm(){const u=userView.id?users.find(x=>x.id===userView.id):null,self=u?.id===me.id;
$('#admin-content').innerHTML=`<div class="admin-card"><button class="link-btn back" id="back-users">← Back to list</button><h2>${u?'Edit user':'New user'}</h2><form id="user-form" novalidate><div class="form-row"><label>Full name<input name="name" value="${esc(u?.name)}" required maxlength="80"></label><label>Username<input name="username" value="${esc(u?.username)}" ${u?'disabled':''} required maxlength="60" autocomplete="off"><small class="field-hint">Use 3–60 characters: lowercase letters, numbers, periods, underscores, @ or hyphens.</small></label></div><label>Role<select name="role" ${self?'disabled':''}>${Object.keys(ROLE_LABEL).map(r=>`<option value="${r}" ${(u?.role||'staff')===r?'selected':''}>${ROLE_LABEL[r]}</option>`).join('')}</select><small class="field-hint" id="role-desc"></small></label>${self?'<p class="admin-help-inline">You cannot change your own role or deactivate your account.</p>':''}<label>${u?'New password':'Password'}<input type="password" name="password" autocomplete="new-password" minlength="8" maxlength="200" ${u?'':'required'}><small class="field-hint">${u?'Leave blank to keep the current password. ':''}Use at least 8 characters.${u?' Resetting the password signs this user out of other sessions.':''}</small></label>${u&&!self?`<label class="check"><input type="checkbox" name="active" ${u.active?'checked':''}> Active account</label>`:''}<div class="wizard-nav"><span></span><button class="button" type="submit">${u?'Save changes':'Create user'} ↗</button></div></form></div>`;
const sel=$('#user-form').role,desc=()=>$('#role-desc').textContent=ROLE_DESC[sel.value];desc();sel.onchange=desc;
$('#back-users').onclick=()=>{userView={mode:'list'};status('');renderUsers()};
$('#user-form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f)),b=f.querySelector('button[type=submit]');if(!d.name.trim()||(!u&&!d.username.trim())){status('Enter a name and username.',true);return}if(d.password&&d.password.length<8||!u&&!d.password){status('Use at least 8 characters for the password.',true);return}
const payload=u?{name:d.name}:{name:d.name,username:d.username,role:d.role,password:d.password};if(u){if(!self){payload.role=d.role;payload.active=f.active.checked}if(d.password)payload.password=d.password}
b.disabled=true;status('Saving…');try{await api(u?'users/'+u.id:'users',{method:u?'PATCH':'POST',body:JSON.stringify(payload)});userView={mode:'list'};await renderUsers();status(u?'User updated.':'User created.')}catch(err){status(err.message,true);b.disabled=false}}}
async function renderAudit(){const el=$('#admin-content');let data;try{data=await api(`audit?page=${auditState.page}&q=${encodeURIComponent(auditState.q)}&action=${encodeURIComponent(auditState.action)}`)}catch(e){el.innerHTML=`<div class="admin-card"><p class="error">${esc(e.message)}</p></div>`;return}
auditState.page=data.page;
el.innerHTML=`<div class="admin-card"><div class="admin-actions audit-filters"><input id="audit-q" type="search" placeholder="Search by user, target or details…" value="${esc(auditState.q)}" aria-label="Search audit log"><select id="audit-action" aria-label="Filter by action"><option value="">All actions</option>${Object.entries(ACTION).map(([k,[l]])=>`<option value="${k}" ${auditState.action===k?'selected':''}>${l}</option>`).join('')}</select></div>${data.items.length?`<div class="table-scroll"><table class="admin-table"><thead><tr><th>TIME</th><th>USER</th><th>ACTION</th><th>TARGET / DETAILS</th><th>IP</th></tr></thead><tbody>${data.items.map(e=>`<tr><td class="nowrap">${dt(e.at)}</td><td><strong>@${esc(e.username)}</strong>${e.role?`<p>${ROLE_LABEL[e.role]||esc(e.role)}</p>`:''}</td><td><span class="badge ${ACTION[e.action]?.[1]||''}">${esc(ACTION[e.action]?.[0]||e.action)}</span></td><td class="message">${e.target?`<strong>${esc(e.action==='content_update'&&e.target==='Kandungan Laman'?'Website content':e.target)}</strong>`:''}${e.detail?`<p>${esc(auditDetail(e))}</p>`:''}</td><td class="nowrap">${esc(e.ip)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">No records found.</div>'}<div class="pager"><span>${data.total} records · Page ${data.page} / ${data.pages}</span><div><button class="button ghost" id="aprev" ${data.page<=1?'disabled':''}>← Previous</button><button class="button ghost" id="anext" ${data.page>=data.pages?'disabled':''}>Next →</button></div></div></div>`;
$('#aprev').onclick=()=>{auditState.page--;renderAudit()};$('#anext').onclick=()=>{auditState.page++;renderAudit()};$('#audit-action').onchange=e=>{auditState={...auditState,action:e.target.value,page:1};renderAudit()};
const q=$('#audit-q');q.onkeydown=e=>{if(e.key==='Enter'){auditState={...auditState,q:q.value,page:1};renderAudit().then(()=>{$('#audit-q').focus();$('#audit-q').setSelectionRange(1e4,1e4)})}}}
function renderAccount(){$('#admin-content').innerHTML=`<div class="admin-card"><h2>My account</h2><dl class="review account-info"><dt>Name</dt><dd>${esc(me.name)}</dd><dt>Username</dt><dd>@${esc(me.username)}</dd><dt>Role</dt><dd><span class="badge role-${me.role}">${ROLE_LABEL[me.role]}</span> ${ROLE_DESC[me.role]}</dd></dl><h3 class="field-group">Change password</h3><form id="pw-form" novalidate><label>Current password<input type="password" name="current" autocomplete="current-password" required></label><div class="form-row"><label>New password<input type="password" name="password" autocomplete="new-password" minlength="8" required></label><label>Confirm new password<input type="password" name="confirm" autocomplete="new-password" required></label></div><small class="field-hint">Use at least 8 characters. Your other sessions will be signed out.</small><div class="wizard-nav"><span></span><button class="button" type="submit">Change password ↗</button></div></form></div>`;
$('#pw-form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,d=Object.fromEntries(new FormData(f));if(d.password.length<8){status('Use at least 8 characters for the new password.',true);return}if(d.password!==d.confirm){status('The passwords do not match.',true);return}const b=f.querySelector('button[type=submit]');b.disabled=true;try{await api('me/password',{method:'PATCH',body:JSON.stringify({current:d.current,password:d.password})});f.reset();status('Password changed.')}catch(err){status(err.message,true)}finally{b.disabled=false}}}
try{await init()}catch{}

function resetUserPassword(user) {
  const dialog = document.createElement('dialog');
  dialog.className = 'reset-password-dialog admin-card';
  dialog.setAttribute('aria-labelledby', 'reset-password-title');
  dialog.innerHTML = `<h2 id="reset-password-title">Reset password</h2>
    <p>Set a new password for ${esc(user.name)} (@${esc(user.username)}). Their other sessions will be signed out.</p>
    <form><label>New password<input type="password" name="password" required minlength="8" maxlength="200" autocomplete="new-password"></label>
    <label>Confirm new password<input type="password" name="confirmation" required minlength="8" maxlength="200" autocomplete="new-password"></label>
    <p class="reset-status" role="status"></p>
    <div class="reset-actions"><button type="button" class="button ghost" data-cancel>Cancel</button><button type="submit" class="button">Reset password</button></div></form>`;
  document.body.append(dialog);
  dialog.querySelector('[data-cancel]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.querySelector('form').onsubmit=async event=>{
    event.preventDefault();
    const form=event.currentTarget;
    const message=dialog.querySelector('.reset-status');
    if(form.elements.password.value!==form.elements.confirmation.value){
      message.textContent='The passwords do not match.';
      return;
    }
    const submit=form.querySelector('[type=submit]');
    submit.disabled=true;
    try{
      await api('users/'+user.id,{method:'PATCH',body:JSON.stringify({password:form.elements.password.value})});
      dialog.close();
      status('Password reset for '+user.name+'.');
    }catch(error){
      message.textContent=error.message;
    }finally{submit.disabled=false}
  };
  dialog.showModal();
}
