import {workflow,graphDiagram,esc,project} from './flow.js';
import {snapshot} from './graph-snapshot.js';
import {uuid} from './order.js';
import {routeName} from './telemetry.js';
const $ = id => document.getElementById(id);
const read = key => JSON.parse(localStorage.getItem('saathi.v1.'+key) || 'null');
let health, graphData, selectedGraph='store', error=false;
const remote = new Map();
const run = () => read('run.'+$('shipment').value);
const traces = () => (read('routes') || []).filter(r=>r.key === $('shipment').value);
const node = (id,title,description,done=false) => `<div class="node ${done?'done':''}"><code>${esc(id)}</code><b>${esc(title)}</b><p>${esc(description)}</p></div>`;
const lane = (name,note,blocks,extra='') => `<section class="lane"><div class="row"><h2>${name}</h2><small>${esc(note)}</small></div><div class="path" style="--n:${blocks.length}">${blocks.join('')}</div>${extra}</section>`;
const link = text => `<div class="link"><svg viewBox="0 0 18 26" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 0v23M3 17l6 6 6-6"/></svg>${esc(text)}</div>`;
function system() {
  const routes = health?.routes?.map(routeName).join(', ') || (health?'No model routes configured':'Server status unavailable');
  const services=[
    ['Storage',health?.db==='supabase'?'Supabase':'Server memory'],
    ['Staff search',health?.search],['Kafka',health?.kafka],['Elasticsearch',health?.search==='elasticsearch'?'Configured':'Off'],
    ['Scan audio','Bundled'],['Cloud voice',health?.speech?.synthesis||'Off']
  ];
  return '<div class="services">'+services.map(([name,state])=>'<div><small>'+name+'</small><b>'+esc(health?state||'Unknown':'Unavailable')+'</b></div>').join('')+'</div>'+
    '<p>The phone makes each release decision. Events and typed questions take separate paths through the server.</p>'+
    lane('Device / Offline first','Browser · Service worker',[
      node('AUDIO','Spoken steps','78 offline cues. Kokoro for English and Indic Tiny TTS for Hindi and Kannada. The phone plays saved clips.'),
      node('CAPTURE','Camera or keyboard','Barcode scanner, jsQR and manual entry.'),
      node('OPTIONAL','Printed tag OCR','Small character classifier, then Tesseract if uncertain. Staff confirm drafts.'),
      node('RULES','Order state','Match IDs and gate dispatch, receipt and pickup.'),
      node('LOCAL','Device storage','Order record, event queue and route metadata.')
    ])+
    link('HTTPS · Node.js /api/journey')+
    '<div class="branches">'+
    lane('A / Activity sync','Event batches',[
      node('REQUEST','Input checks','Validate event types and batch sizes.'),
      node('MERGE','Event path','Merge by shipment and event ID. No product or customer names.'),
      node('STORAGE',health?.db==='supabase'?'Supabase configured':health?'Process memory':'Storage status unknown','Shared persistence requires the journey_events table.')
    ])+
    lane('B / Store guide','LangGraph · Typed questions',[
      node('INPUT','Staff question','Type a question or choose a guide shortcut. Shortcuts stay on the device.'),
      node('SCREEN','Local topic rules','Escalate flagged medical questions.'),
      node('ROUTE','Choose guide topic','Read exact shipment facts locally. Retrieve staff procedures and verify free-form answers with the selected demo shipment.'),
      node('GUARD','Allowlisted result','Return a topic or escalate. The device combines it with the order and guide.')
    ])+`</div><div class="notice"><b>Configured model routes</b>${esc(routes)}<br><small>Configuration does not prove a successful call. See Agents and runs for recorded attempts.</small></div><p class="serviceNote">Shipment sync uses its own activity API. See <a class="textlink" href="#scale">Proposed scale</a> for a future design with Kafka and Elasticsearch.</p>`;
}
function agents() {
  const history = traces();
  const logs = history.map(t=>`<div class="trace"><div class="row"><strong>${esc(t.type)}</strong><small>${new Date(t.time).toLocaleTimeString()}</small></div>
    <ol>${t.attempts.map(a=>`<li>${routeName(a.provider)} · ${esc(a.status)} ${a.ms==null?'':'· '+Number(a.ms)+' ms'}</li>`).join('')}</ol>
    <span class="tag">Used · ${routeName(t.source)}</span>
    ${t.runId?'<p><small>Run '+esc(t.runId)+'</small></p>':''}</div>`).join('');
  return '<p>Trace the decisions behind the staff guide. A model can select a topic. It cannot change a shipment or release an order.</p>'+
    graphDiagram((graphData?.graphs||snapshot)[selectedGraph],selectedGraph,!!graphData)+`<div class="split"><section class="card"><h2>Shipment runs</h2><p>Store and OCR on this device · ${esc(run()?.order.id || 'No shipment')}</p>
    ${logs || '<p>Read a printed SKU or ask the store assistant a question to record a run.</p>'}</section>
    <section class="card"><h2>How the steps are managed</h2>
    <details open><summary>Routing and limits</summary><p>Choose a preferred route under Store, then Model routing. The topic router allows up to 3.5 seconds per attempt within an 8.2 second budget. Shortcuts use no model.</p></details>
    <details><summary>OCR and human review</summary><p>The SKU reader proposes drafts at a minimum character score of 0.75. Lower scores use Tesseract. Both require a person to confirm. No OCR score authorizes dispatch.</p></details>
    <details><summary>Original packing station</summary><p>The separate station runs a LangGraph flow for intake, optional cloud vision, deterministic matching, evaluation and logging. Low-confidence reads go to supervisor review.</p><a class="button plain" href="../index.html">Open packing station</a></details>
    <details><summary>Staff Q&A</summary><p>English, Hindi and Kannada questions can use Roman letters or native script. The help graph normalizes the question for English SOP and check log search, grades the draft, then displays and reads the verified answer in the selected language. Store and Staff Q&A can use the selected shipment as additional evidence.</p><a class="button plain" href="../help.html">Open help bot</a></details>
    </section></div>`;
}
const tabs=[...document.querySelectorAll('nav a')].map(a=>a.hash.slice(1));
const view=()=>tabs.includes(location.hash.slice(1))?location.hash.slice(1):'workflow';
const cache=()=>remote.get($('shipment').value);
let lastMarkup='';
function render(){
  const tab=view();
  for(const a of document.querySelectorAll('nav a')){
    if(a.hash==='#'+tab)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  const proposed=tab==='scale';
  $('proposal').hidden=$('scaleHeading').hidden=!proposed;
  $('diagram').hidden=$('shipmentHeading').hidden=document.querySelector('footer').hidden=proposed;
  if(proposed)return;
  const r=run(),data=cache(),rows=data?.events||[];
  const {pending}=project(r,rows);
  const mode=data?.mode||r?.mode;
  const source=mode==='database'?'Supabase':mode==='session'?'Server session':'This browser';
  const online=navigator.onLine;
  $('live').textContent=!online?'Offline · this browser':error?'Sync unavailable · last known activity':r?'Following shipment':'Architecture overview';
  $('status').textContent=r?source+' · '+pending+' pending'+(data?' · Checked '+data.at:''):'Use a synthetic order to see live progress.';
  $('build').textContent=graphData?.revision?'Build '+graphData.revision:'Saathi · Staff assistance';
  $('refresh').disabled=!online;
  const html=tab==='agents'?agents():tab==='system'?system():workflow(r,rows,traces());
  if(html!==lastMarkup){
    const open=[...document.querySelectorAll('#diagram details')].map(d=>d.open);
    $('diagram').innerHTML=html;
    document.querySelectorAll('#diagram details').forEach((d,i)=>{if(open[i]!=null)d.open=open[i];});
    lastMarkup=html;
  }
}
let pinned=false, optionsKey='';
function refresh(){
  const orders=Object.keys(localStorage).filter(k=>k.startsWith('saathi.v1.run.')).map(k=>JSON.parse(localStorage.getItem(k)).order);
  const selected=(pinned && $('shipment').value)||read('activity');
  const key=JSON.stringify([orders,selected]);
  if(key!==optionsKey){
    $('shipment').replaceChildren(...orders.map(o=>new Option(o.id+' · '+o.store,o.key,false,o.key===selected)));
    $('shipmentLabel').hidden=!orders.length;
    $('create').hidden=!!orders.length;
    optionsKey=key;
  }
  render();
}
const loading=new Set();
async function poll(){
  const key=$('shipment').value;
  if(view()==='scale' || document.hidden || !navigator.onLine || !uuid.test(key) || loading.has(key))return;
  loading.add(key);
  try {
    const res=await fetch('/api/journey',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({key,events:[]}),signal:AbortSignal.timeout(8000)});
    if(!res.ok)throw Error('Sync failed');
    const {events,mode}=await res.json();
    if(!Array.isArray(events))throw Error('No activity snapshot');
    remote.set(key,{events,mode,at:new Date().toLocaleTimeString('en-GB')});
    if(key===$('shipment').value)error=false;
  }catch{if(key===$('shipment').value)error=true;}
  finally{loading.delete(key);render();}
}
async function get(path){
  try{
    const res=await fetch('/api/'+path,{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(res.ok)return await res.json();
  }catch{ /* Offline diagrams still work. */ }
}
async function update(){
  refresh();
  if(view()==='scale' || !navigator.onLine || document.hidden)return;
  poll();
  [health,graphData]=await Promise.all([get('health'),get('architecture')]);
  if(!navigator.onLine)health=graphData=null;
  render();
}
$('diagram').onclick=e=>{
  const button=e.target.closest('[data-graph]');
  if(!button)return;
  selectedGraph=button.dataset.graph;
  render();
  document.querySelector('[data-graph][aria-pressed=true]')?.focus({preventScroll:true});
};
$('shipment').onchange=()=>{pinned=true;error=false;refresh();poll();};
$('refresh').onclick=update;
function present(on){
  document.body.classList.toggle('presenting',on);
  $('present').textContent=on?'Exit presentation':'Present';
  $('present').setAttribute('aria-pressed',String(on));
  window.scrollTo(0,0);
}
$('present').onclick=()=>present(!document.body.classList.contains('presenting'));
window.addEventListener('keydown',e=>{
  if(e.key==='Escape')present(false);
  if(!document.body.classList.contains('presenting') || e.target.closest('select') || e.altKey || e.metaKey || e.ctrlKey)return;
  const delta=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;
  if(delta){e.preventDefault();location.hash=tabs[(tabs.indexOf(view())+delta+tabs.length)%tabs.length];}
});
window.addEventListener('hashchange',()=>{
  if(!$('proposal').hidden && view()!=='scale')update();
  else render();
  window.scrollTo(0,0);
});
window.addEventListener('storage',e=>{
  if(e.key && !e.key.startsWith('saathi.v1.'))return;
  const prior=$('shipment').value;
  refresh();
  if(prior!==$('shipment').value)poll();
});
window.addEventListener('offline',()=>{health=graphData=null;render();});
window.addEventListener('online',update);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update();});
const originView=new URLSearchParams(location.search).get('from');
if(['order','labels','factory','store','activity'].includes(originView))$('back').href='index.html#'+originView;
if(originView==='station'){$('back').href='../index.html';selectedGraph='packing';}
navigator.serviceWorker?.register('./sw.js').catch(()=>{});
update();
setInterval(poll,10000);
