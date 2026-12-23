const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)]
const frame=$('iframe'),panel=$('#panel'),dialog=$('dialog')
const palette=['#c94718','#15795e','#2662d9','#7540d4','#c22567','#25272d']
const original=SAMPLES,assets=ASSETS,axeSource=AXEJS
let items=original.map((src,i)=>({name:['Trailhead','Pulse','Focus'][i],kind:['Travel app','Analytics dashboard','Task manager'][i],src,style:[0,i,1]}))
const supplied=/*FORMA_INPUT*/[]
let active=0,mode=0,size=0,timer,run=0,dirty=false
const current=()=>items[active],esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
let stored,readError=false,saveTimer
function validLab(data){
 return (data.formatVersion===undefined||data.formatVersion===1)&&Array.isArray(data.items)&&data.items.length>0&&Number.isInteger(data.active)&&!!data.items[data.active]&&data.items.every(h=>typeof h.name==='string'&&typeof h.src==='string'&&typeof h.kind==='string'&&(h.draft===undefined||typeof h.draft==='string')&&Array.isArray(h.style)&&h.style.length===3&&h.style.every((n,i)=>Number.isInteger(n)&&n>=0&&n<[2,palette.length,3][i]))
}
try{
 stored=localStorage.getItem('forma1')
 if(stored!==null){
  const data=JSON.parse(stored)
  if(!validLab(data))throw Error()
  items=data.items;active=data.active
 }
}catch{readError=true}
if(supplied.length){
 const fresh=supplied.filter(x=>!items.some(h=>h.name===x.name&&h.src===x.src))
 items.push(...fresh)
 active=items.findIndex(h=>h.name===supplied[0].name&&h.src===supplied[0].src)
}
function toast(t){clearTimeout(timer);$('#toast').textContent=t;$('#toast').hidden=false;timer=setTimeout(()=>$('#toast').hidden=true,3000)}
function persist(){
 try{
  if(readError)return toast('Existing Lab data unavailable. It was kept intact. Back up new work separately.')
  if(localStorage.getItem('forma1')!==stored)return toast('Lab changed in another tab. Back up this tab before reloading.')
  const next=JSON.stringify({items,active})
  if(stored!==next){localStorage.setItem('forma1',next);stored=next}
 }catch{toast('Local storage unavailable or full. Use Back up Lab to keep changes.')}
}
function mark(sel,i){all(sel).forEach((b,j)=>{b.classList.toggle('on',i===j);b.setAttribute('aria-pressed',i===j)})}
function style(){
 const [dark,color,radius]=current().style
 return ':root{color-scheme:'+(dark?'dark':'light')+';--accent:'+palette[color]+';--contrast:white;--radius:'+['0px','10px','32px'][radius]+';--surface:'+(dark?'#191b21':'#fff')+';--ink:'+(dark?'#fafafa':'#1d2023')+';--secondary:'+(dark?'#b8bdc7':'#60666e')+';--line:'+(dark?'#393d45':'#e6e7eb')+'}'
}
function bridge(){
 addEventListener('message',async e=>{
  if(e.source!==parent)return
  const {css,audit,id}=e.data||{}
  if(css)document.getElementById('forma-theme').textContent=css
  if(!audit)return
  try{
   if(!window.axe)(0,eval)(audit)
   const res=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21aa','wcag22aa']}})
   parent.postMessage({id,pass:res.passes.length,review:res.incomplete.map(v=>[v.help,v.nodes[0]?.target.join(" "),v.nodes[0]?.failureSummary]),overflow:document.documentElement.scrollWidth-innerWidth,issues:res.violations.map(v=>[v.help,v.nodes.length,v.nodes[0].target.join(' '),v.nodes[0].failureSummary])},'*')
  }catch(err){parent.postMessage({id,error:String(err)},'*')}
 })
}
function build(preview){
 let s=current().src.replace(/\{\{forma:(font|mountains)\}\}/g,(_,k)=>assets[k])
 const extra=(preview?`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'"><script>(${bridge})();<\/script>`:'')+'<style id="forma-theme">'+style()+'</style>'
 return /<head\b[^>]*>/i.test(s)?s.replace(/<head\b[^>]*>/i,m=>m+extra):s.replace(/^(\s*<!doctype[^>]*>)?/i,m=>m+extra)
}
function render(){frame.srcdoc=build(true)}
function appearance(){
 ;['theme','colors','radius'].forEach((id,i)=>mark('#'+id+' button',current().style[i]))
 all('#colors button').forEach((b,i)=>b.innerHTML=i===current().style[1]?'@Check':'')
}
function applyStyle(){
 appearance();persist();frame.contentWindow.postMessage({css:style()},'*')
 if(mode===2)checks()
}
$('#colors').innerHTML=palette.map((c,i)=>'<button title="'+['Ember','Jade','Blue','Violet','Rose','Graphite'][i]+'" style="--c:'+c+'"></button>').join('')
;['theme','colors','radius'].forEach((id,i)=>all('#'+id+' button').forEach((b,j)=>b.onclick=()=>{current().style[i]=j;applyStyle()}))
$('#reset').onclick=()=>{current().style=[0,active<3?active:0,1];applyStyle()}
function saveDraft(){
 if(!dirty)return
 current().draft=$('textarea').value;dirty=false;persist()
}
function select(i){
 saveDraft();active=i
 $('#list').innerHTML=items.map((h,k)=>'<button class="item" data-k="'+k+'"><i>'+(['@Mountain','@ChartSpline','@ListTodo'][k]||'@Box')+'</i><span><b>'+esc(h.name)+'</b><small>'+esc(h.kind)+'</small></span></button>').join('')
 all('.item').forEach((b,k)=>b.onclick=()=>{select(k);$('aside').classList.remove('open')})
 mark('.item',i);appearance();render();view(0);persist()
}
function view(i){
 saveDraft();mode=i;mark('nav button',i);panel.hidden=i===0;frame.inert=i!==0;panel.replaceChildren();panel.scrollTop=0
 if(i===1){
  panel.innerHTML='<div class="row"><h1>HTML source</h1><div class="group"><button id="undo">Discard draft</button><button class="primary" id="run">@Play Run</button></div></div><textarea aria-label="HTML source" spellcheck="false"></textarea><div class="row"><span>Run to apply your edits · ⌘ / Ctrl + Enter</span><button id="remove">'+(active<3?'Restore example':'Delete harness')+'</button></div>'
  const t=$('textarea');t.value=current().draft??current().src
  t.oninput=()=>{dirty=true;clearTimeout(saveTimer);saveTimer=setTimeout(saveDraft,300)}
  t.onkeydown=e=>{if((e.metaKey||e.ctrlKey)&&e.key==='Enter')$('#run').click()}
  $('#run').onclick=()=>{current().src=t.value;delete current().draft;dirty=false;persist();render();view(0)}
  $('#undo').onclick=()=>{dirty=false;delete current().draft;t.value=current().src;persist()}
  $('#remove').onclick=()=>{
   if(!confirm(active<3?'Restore the original example and discard edits?':'Delete this harness and its draft?'))return
   dirty=false
   if(active<3){current().src=original[active];delete current().draft;select(active)}
   else{items.splice(active,1);select(0)}
  }
 }
 if(i===2)checks()
}
function checks(){
 const id=++run
 panel.innerHTML='<h1>Checking preview…</h1>'
 frame.contentWindow.postMessage({audit:axeSource,id},'*')
 setTimeout(()=>{if(mode===2&&run===id)report({error:'No response. Restart the preview and try again.'})},9000)
}
function report(d){
 run++
 panel.innerHTML='<div class="row"><h1>Interface checks</h1><button class="outline" id="again">@RefreshCw Run again</button></div>'
 $('#again').onclick=checks
 const card=(title,body,ok)=>panel.insertAdjacentHTML('beforeend','<div class="report"><b>'+(ok?'@CircleCheck':'@CircleAlert')+esc(title)+'</b><p>'+esc(body)+'</p></div>')
 if(d.error)return card('Check unavailable',d.error)
 card('Horizontal fit',d.overflow>0?d.overflow+' px of horizontal overflow':'Content fits the current viewport.',d.overflow<=0)
 card('Accessibility · axe-core',d.pass+' rules passed · '+d.issues.length+' violations · '+d.review.length+' need review. Automated testing covers only part of WCAG. Check keyboard navigation, zoom and screen readers manually.',!d.issues.length)
 for(const [name,target,info] of d.review)card('Review · '+name,target+' — '+(info||'Check this element manually.'))
 const out=document.createElement('button')
 out.className='outline';out.textContent='Download report'
 out.onclick=()=>download(current().name+'-checks.json',JSON.stringify({name:current().name,width:frame.clientWidth,height:frame.clientHeight,...d},null,2),'application/json')
 panel.append(out)
 for(const [name,n,target,info] of d.issues)card(name+' ('+n+')',target+' — '+info)
}
addEventListener('message',e=>{if(e.source===frame.contentWindow&&mode===2&&e.data?.id===run)report(e.data)})
frame.onload=()=>{frame.contentWindow.postMessage({css:style()},'*');if(mode===2)checks()}
new ResizeObserver(()=>{$('.dim').textContent=frame.clientWidth+' × '+frame.clientHeight;if(mode===2)checks()}).observe(frame)
all('nav button').forEach((b,i)=>b.onclick=()=>view(i))
all('#sizes button').forEach((b,i)=>b.onclick=()=>{size=i;mark('#sizes button',i);frame.style.maxWidth=['100%','768px','390px'][i];if(mode===1)view(0)})
mark('#sizes button',0)
$('#reload').onclick=()=>{render();view(0)}
$('#expand').onclick=()=>{view(0);$('#expand').innerHTML=document.body.classList.toggle('full')?'@Minimize':'@Maximize'}
$('#menu').onclick=()=>$('aside').classList.toggle('open')
addEventListener('keydown',e=>{if(e.key==='Escape'&&!dialog.open){$('aside').classList.remove('open');if(document.body.classList.contains('full'))$('#expand').click()}})
function modal(title,html){$('dialog h1').textContent=title;$('#content').innerHTML=html;dialog.showModal()}
$('#close').onclick=()=>dialog.close()
$('#help').onclick=()=>modal('Integration guide',`<p>Use Import to run a self-contained HTML file generated by another tool. Inline your scripts and styles. Use data URLs for images and fonts. Preview runs inside a sandbox without parent DOM access, network fetches or storage.</p><p>Use CSS variables <code>--accent, --contrast, --surface, --ink, --secondary, --line, --radius</code> to respond to Appearance. Use <code>{{forma:mountains}}</code> and <code>{{forma:font}}</code> inside CSS url() to embed the bundled art and font.</p><p>Code → Run applies edits. Export saves the last run source with current styling. Drafts stay in this browser when local storage is available. Interactive state resets on restart. Only open exported HTML from trusted sources, as standalone files run outside the sandbox.</p><p>Built with Inter, Lucide and axe-core. Example data is illustrative.</p>`)
function add(name,src,kind){
 saveDraft();items.push({name,src,kind,style:[0,0,1]});select(items.length-1);$('aside').classList.remove('open')
}
$('#create').onclick=()=>{
 modal('New harness','<form><p>Start with a theme-aware HTML page.</p><label>Harness name<input autofocus required maxlength="45" placeholder="My project"></label><div class="group"><button class="primary">Create harness</button></div></form>')
 $('dialog form').onsubmit=e=>{e.preventDefault();const n=$('dialog input').value.trim()||'Untitled';dialog.close();add(n,STARTER.replaceAll('TITLE',()=>esc(n)),'Custom HTML');view(1)}
}
$('#backupLab').onclick=()=>{
 saveDraft()
 download('workspace.forma-lab.json',JSON.stringify({formatVersion:1,items,active}),'application/json')
}
$('#upload').onclick=()=>$('#file').click()
$('#file').onchange=async e=>{
 const f=e.target.files[0];if(!f)return
 try{
  if(/\.json$/i.test(f.name)){
   const data=JSON.parse(await f.text())
   if(!validLab(data))throw Error()
   saveDraft()
   const fresh=data.items.filter(h=>!items.some(old=>JSON.stringify(h)===JSON.stringify(old)))
   if(!fresh.length)return toast('All harnesses are already here.')
   if(!confirm('Add '+fresh.length+' harnesses and their drafts from this backup? Only import trusted HTML.'))return
   const start=items.length
   items.push(...fresh)
   select(start+Math.max(0,fresh.indexOf(data.items[data.active])))
  }else add(f.name.replace(/\.html?$/i,''),await f.text(),'Imported HTML')
 }catch{toast('Unable to read this file.')}finally{e.target.value=''}
}
$('#download').onclick=()=>{
 saveDraft()
 if(current().draft!==undefined){toast('Run your draft before exporting.');view(1);return}
 download(current().name+'.html',build(false),'text/html')
}
function download(name,content,type){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
addEventListener('pagehide',saveDraft)
select(active)
