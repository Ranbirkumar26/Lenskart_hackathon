import {routeName} from './telemetry.js';
const $ = id => document.getElementById(id);
const esc = v => String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const read = key => JSON.parse(localStorage.getItem('saathi.v1.'+key) || 'null');
let health;
const run = () => read('run.'+$('shipment').value);
const traces = () => (read('routes') || []).filter(r=>r.key === $('shipment').value);
const node = (id,title,description,done=false) => `<div class="node ${done?'done':''}"><code>${esc(id)}</code><b>${esc(title)}</b><p>${esc(description)}</p></div>`;
const lane = (name,note,blocks,extra='') => `<section class="lane"><div class="row"><h2>${name}</h2><small>${esc(note)}</small></div><div class="path" style="--n:${blocks.length}">${blocks.join('')}</div>${extra}</section>`;
const link = text => `<div class="link"><svg viewBox="0 0 18 26" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M9 0v23M3 17l6 6 6-6"/></svg>${esc(text)}</div>`;
function workflow() {
  const r = run();
  const count = kind => r?.events.filter(e=>e.kind===kind).length || 0;
  const misses = Object.values(r?.misses || {}).reduce((a,b)=>a+b,0);
  const received = r?.received || count('received');
  return `<p>${r?'Dark blocks show recorded progress for this shipment.':'Create or scan a shipment to highlight completed steps.'} Each failed check holds the order at its current step.</p>`+
    lane('01 / Factory',r ? r.order.id+' · '+r.step+' of 3 labels matched':'Offline capable',[
      node('INPUT','Order slip','Frame, left packet, right packet and destination.',r),
      node('READ','Label reader','Barcode or QR first. For printed text, staff check the OCR draft.',r?.step || misses),
      node('DECIDE','Exact ID check','Compare each label with its assigned slot.',r?.step===3),
      node('OUTPUT','Dispatch QR','Include matched IDs, destination and correction counts.',r?.package)
    ],`<div class="caution">Mismatch → Replace the item → Scan the same slot again. Recorded packing blocks · ${misses}</div>`)+
    link('Physical package carries the QR between devices')+
    lane('02 / Store',r?.order.store || 'Destination check',[
      node('INPUT','Read package','Decode the dispatch record without a network.',received || count('misrouted')),
      node('DECIDE','Store match','Compare the assigned and receiving store codes.',received),
      node('OPTIONAL','Staff guide','Ask about corrections or explain a product feature.',traces().some(t=>t.type.startsWith('Store'))),
      node('RELEASE','Pickup reference','Match the customer slip to the order ID.',r?.done)
    ],`<div class="caution">Hold for wrong store · ${count('misrouted')} &nbsp; / &nbsp; Hold for wrong pickup · ${count('held')}</div>`)+
    link('Save locally, retry pending events when online')+
    lane('03 / Activity',r?.mode || 'On device',[
      node('QUEUE','Browser storage','Event IDs survive a refresh.',r?.events.length),
      node('SYNC','Event merge','Retries reuse the original event IDs.',r?.sent?.length),
      node('VIEW','Shipment timeline','Review matched labels, holds and handover.',r?.events.length)
    ]);
}
function system() {
  const routes = health?.routes?.map(routeName).join(', ') || (health?'No model routes configured':'Server status unavailable');
  return '<p>The phone makes each release decision. Events and typed questions take separate paths through the server.</p>'+
    lane('Device / Offline first','Browser · Service worker',[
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
    lane('B / Store guide','LangGraph · Typed question only',[
      node('SCREEN','Local topic rules','Escalate flagged medical questions.'),
      node('ROUTE','Choose guide topic','Try configured Bedrock models, direct APIs or a local CPU service.'),
      node('GUARD','Allowlisted result','Return a topic or escalate. The device combines it with the order and guide.')
    ])+`</div><div class="notice"><b>Configured model routes</b>${esc(routes)}<br><small>Configuration does not prove a successful call. See Agents and runs for recorded attempts.</small></div>`;
}
function agents() {
  const history = traces();
  const logs = history.map(t=>`<div class="trace"><div class="row"><strong>${esc(t.type)}</strong><small>${new Date(t.time).toLocaleTimeString()}</small></div>
    <ol>${t.attempts.map(a=>`<li>${routeName(a.provider)} · ${esc(a.status)} ${a.ms==null?'':'· '+Number(a.ms)+' ms'}</li>`).join('')}</ol>
    <span class="tag">Used · ${routeName(t.source)}</span>
    ${t.runId?'<p><small>Run '+esc(t.runId)+'</small></p>':''}</div>`).join('');
  return '<p>Trace the decisions behind the staff guide. A model can select a topic. It cannot change a shipment or release an order.</p>'+
    lane('Store guide / LangGraph','Typed question',[
      node('01 · SCREEN','Check scope','Stop flagged requests. Skip model calls when offline.'),
      node('02 · ROUTER','Pick a topic','One preferred route at a time. Retry failed or invalid responses.'),
      node('03 · GUARD','Validate topic','Keep a strong local match if the model disagrees. Escalate unknowns.'),
      node('04 · DEVICE','Render guidance','Apply the topic to the current order in the selected language.')
    ])+`<div class="split"><section class="card"><h2>Recent runs</h2><p>On this device · ${esc(run()?.order.id || 'No shipment')}</p>
    ${logs || '<p>Read a printed SKU or ask the store assistant a question to record a run.</p>'}</section>
    <section class="card"><h2>How the steps are managed</h2>
    <details open><summary>Routing and limits</summary><p>Choose a preferred route under Store, then Model routing. The topic router allows up to 3.5 seconds per attempt within an 8.2 second budget. Shortcuts use no model.</p></details>
    <details><summary>OCR and human review</summary><p>The SKU reader proposes drafts at a minimum character score of 0.75. Lower scores use Tesseract. Both require a person to confirm. No OCR score authorizes dispatch.</p></details>
    <details><summary>Original packing station</summary><p>The separate station runs a LangGraph flow for intake, optional cloud vision, deterministic matching, evaluation and logging. Low-confidence reads go to supervisor review.</p><a class="button plain" href="../index.html">Open packing station</a></details>
    <details><summary>Original help bot</summary><p>The help graph retrieves SOPs and check logs, drafts a response, grades its support and translates or declines. These runs are separate from this shipment guide.</p><a class="button plain" href="../help.html">Open help bot</a></details>
    </section></div>`;
}
function render() {
  const view = ['system','agents'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'workflow';
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash==='#'+view) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  $('diagram').innerHTML = ({workflow,system,agents})[view]();
}
function refresh() {
  const selected = $('shipment').value || read('activity');
  const orders = Object.keys(localStorage).filter(k=>k.startsWith('saathi.v1.run.')).map(k=>JSON.parse(localStorage.getItem(k)).order);
  $('shipment').replaceChildren(...orders.map(o=>new Option(o.id+' · '+o.store,o.key,false,o.key===selected)));
  $('shipmentLabel').hidden = !orders.length;
  render();
}
$('shipment').onchange = render;
window.addEventListener('hashchange',render);
window.addEventListener('storage',refresh);
const originView = new URLSearchParams(location.search).get('from');
if (['order','labels','factory','store','activity'].includes(originView)) $('back').href = 'index.html#'+originView;
refresh();
if (navigator.onLine) fetch('/api/health',{signal:AbortSignal.timeout(5000)})
  .then(r=>r.json()).then(data=>{health=data;if(location.hash==='#system') render();}).catch(()=>{});
