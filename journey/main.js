import { askStaff, orderAnswer } from './questions.js';
import { proposeLabel } from './printed.js';
import { logRoute, routeName } from './telemetry.js';
import { readImage, qrFromCanvas } from './scan.js';
import { eventTitles as titles, createOrder, start, code, check, receive, handover, decode, encode, stages, names, types, reconcile, dispatchQR } from './order.js';
import { classify, advise } from './advice.js';

const $ = id => document.getElementById(id);
const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const prefix = 'saathi.v1.';
const read = k => JSON.parse(localStorage.getItem(prefix+k) || 'null');
const write = (k,v) => localStorage.setItem(prefix+k, JSON.stringify(v));
const runs = () => Object.keys(localStorage).filter(k => k.startsWith(prefix+'run.')).map(k => read(k.slice(prefix.length)));
const load = key => read('run.'+key);
const persist = run => write('run.'+run.order.key,run);
const page = () => ['factory','store','activity','labels'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'order';
const defaultStore = 'BLR-04';
const station = () => read('station') || defaultStore;
let ready = false;
function connection() {
  $('connection').textContent = (navigator.onLine ? 'Online' : 'Offline') + ' · ' + (ready ? 'Saved on device · 3 voices' : 'Cache pending');
}
connection();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    ready = true; connection();
  }).catch(() => $('connection').textContent = 'Offline files unavailable');
} else $('connection').textContent = 'Use HTTPS for offline mode';

const requests = new Set();
async function api(data) {
  const response = await fetch('/api/journey',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data),signal:AbortSignal.timeout(data.question ? 11000 : 7000)});
  if (!response.ok) throw Error('Service unavailable');
  return response.json();
}
// Keep the full local log across reloads. Event IDs make retries idempotent.
async function sync(key) {
  if (!navigator.onLine || requests.has(key)) return;
  requests.add(key);
  const run = load(key);
  const pending = run.events.filter(e => !run.sent?.includes(e.id));
  let retry = false;
  try {
    const result = await api({key,events:pending.slice(0,100)});
    const latest = load(key);
    reconcile(latest, result.events);
    latest.sent = result.events.map(e => e.id);
    latest.mode = result.mode;
    const completedElsewhere = !run.done && latest.done && page() === 'store' && read('store') === key;
    persist(latest);
    if (completedElsewhere) render();
    retry = latest.events.length > latest.sent.length && latest.sent.length < 1000;
  } catch {
    const latest = load(key);
    latest.mode = null;
    persist(latest);
  } finally {
    requests.delete(key);
    if (page() === 'activity' && read('activity') === key && !document.querySelector('main details[open]')) showActivity();
    if (retry) sync(key);
  }
}
function flush() {
  for (const run of runs()) if (run.events.length && run.sent?.length !== run.events.length) sync(run.order.key);
}
function save(run) {
  persist(run);
  write('activity',run.order.key);
  sync(run.order.key);
}
window.addEventListener('online', () => {connection(); flush();});
window.addEventListener('offline',connection);
setInterval(flush,30000);

function notice(title='',detail='',bad=false) {
  const el = $('notice');
  el.className = 'notice' + (bad ? ' bad' : '');
  el.innerHTML = title ? '<b>'+esc(title)+'</b>'+esc(detail) : '';
  if (bad) {
    navigator.vibrate?.(180);
    window.instructions.say(detail.startsWith('Already handed over')?'duplicate':
      title==='Wrong store'?'wrongStore':title==='Handover blocked'?'held':'invalid');
  }
  if (title==='Confirm the label') window.instructions.say('confirm');
  if (title && el.getBoundingClientRect().top < 0) el.scrollIntoView({block:'center'});
}
function layout(kicker,title,body) {
  $('main').innerHTML = `<div class="eyebrow">${kicker}</div><h1>${title}</h1>
    <div id="notice" class="notice" role="status"></div>${body}`;
}
function qr(text) {
  const q = window.qrcode(0,'M');
  if(text.startsWith('PACK1|'))q.addData(dispatchQR(text),'Alphanumeric');
  else q.addData(text);
  q.make();
  return q.createSvgTag({cellSize:4,margin:16,scalable:true});
}
function transfer(text) {
  return `<details><summary>Copy transfer code</summary><textarea aria-label="Transfer code" readonly rows="4">${esc(text)}</textarea>
    <button class="plain" id="copy">Copy code</button></details>`;
}
function ticket(run) {
  const o = run.order;
  return `<section class="card ticket"><div class="eyebrow">Order · ${o.store}</div><h2>${o.id}</h2><p>${o.type}</p>
    ${stages.map((s,i) => `<div class="row step ${run.step === i?'current':''}"><span>${names[s]} · ${i<run.step?'Matched':i===run.step?'Next':'Waiting'}</span><code>${o[s]}</code></div>`).join('')}</section>`;
}
function builder() {
  window.instructions.say('order');
  const example = {id:'LK-'+crypto.randomUUID().slice(0,6).toUpperCase(),store:defaultStore,frame:'FRM-E14567-BLK',left:'L-125',right:'R-250'};
  const fields = {id:'Order ID',store:'Destination store',frame:'Frame SKU',left:'Left packet ID',right:'Right packet ID'};
  layout('01 / Order desk','Create a test order',`<div class="grid">
    <form id="create" class="card fields">
    ${Object.entries(fields).map(([k,v]) => `<label class="${k==='frame'?'full':''}">${v}<input name="${k}" required maxlength="32" value="${example[k]}"></label>`).join('')}
    <label class="full">Lens feature<select name="type">${types.map(t => '<option>'+t+'</option>').join('')}</select></label>
    <button class="full">Generate labels</button></form>
    <aside class="card ticket"><div class="eyebrow">Live demonstration</div><h2>One order, two stations</h2>
    <div class="step">01 &nbsp; Print or display the labels.<p>Use unique packet codes for left and right, even for identical powers.</p></div>
    <div class="step">02 &nbsp; Pack at the factory.<p>Try the spare lens first. Dispatch unlocks when all three labels match.</p></div>
    <div class="step">03 &nbsp; Receive in store.<p>Scan the package on another device. Check the store and match the pickup slip.</p></div>
    <small>Checks compare label IDs. They do not measure optical power.</small></aside></div>`);
  $('create').onsubmit = e => {
    e.preventDefault();
    try {
      const order = createOrder(Object.fromEntries(new FormData(e.target)));
      if (runs().some(r => r.order.id === order.id)) throw Error('This order ID exists on this device. Use another ID.');
      persist(start(order)); write('store',null); write('activity',order.key); write('labels',order.key); location.hash = 'labels';
    } catch(err) {notice('Check the order',err.message,true);}
  };
}
function labels() {
  const run = load(read('labels'));
  if (!run) return builder();
  window.instructions.say('labels');
  const o = run.order, slip = encode(o);
  const spare = o.right === 'R-350' ? 'R-400' : 'R-350';
  const items = [['Order slip',slip,o.id], ...stages.map(s => [names[s],o[s],o[s]]),['Spare right lens',spare,spare],['Pickup reference',o.id,o.id]];
  layout('Order desk · '+o.store,'Labels for '+o.id,`<div class="grid">
    <section class="card noprint"><h2>Ready for the factory</h2>
    <p>Keep these labels on screen and scan the order slip from Factory on another device. You can also start here and type the printed codes.</p>
    <div class="actions"><button id="begin">Pack on this device</button><button id="print" class="plain">Print labels</button></div>${transfer(slip)}</section>
    <section class="labels">${items.map(([name,text,id]) => `<div class="qr"><strong>${name}</strong>${qr(text)}<code>${id}</code></div>`).join('')}</section></div>`);
  $('print').onclick = () => print();
  $('begin').onclick = () => {write('factory',o.key); location.hash='factory';};
}
const scanIcon = '<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m0-3h18"/></svg>';
function scanner(title, placeholder, photo=false) {
  return `<div class="actions"><button id="scan">${scanIcon} ${title}</button><button class="plain" id="upload">Read image</button></div>
    <form id="manual"><div class="actions"><label style="flex:1 1 150px">Enter or paste code<input id="raw" required autocomplete="off" maxlength="350" placeholder="${placeholder}"></label><button style="align-self:end" class="plain">Check</button></div></form>
    ${photo?'<small>For a text label, upload a close-up. Confirm the detected code before checking.</small>':''}`;
}
function factory() {
  const run = load(read('factory'));
  if (!run) {
    window.instructions.say('slip');
    layout('02 / Factory','Scan the order slip',`<div class="grid"><section class="card"><p>Use the slip from the order desk.</p>${scanner('Scan slip','Slip transfer code')}</section>
      <aside class="card"><h2>Need labels?</h2><a class="button plain" href="#order">Create test order</a></aside></div>`);
    bindReader(raw => {
      const {order} = decode(raw,false);
      const old = load(order.key);
      if (old && encode(old.order) !== encode(order)) throw Error('Slip conflicts with this device.');
      if (!old) persist(start(order));
      write('factory',order.key); write('activity',order.key); render();
    });
    return;
  }
  write('activity',run.order.key);
  const step = stages[run.step];
  window.instructions.say(run.package?'dispatch':step);
  const content = run.package ? `<h2>Ready for dispatch</h2><p>On the laptop, open 03 Store at ${run.order.store} and choose Scan package.</p>
    <button class="qr dispatch" id="enlarge" aria-label="Enlarge dispatch QR">${qr(run.package)}<span>Tap to enlarge dispatch QR</span></button>${transfer(run.package)}
    <div class="actions"><button id="print" class="plain">Print package</button><a class="button" href="#store">Open store</a></div>` :
    `<h2>Expected <code>${run.order[step]}</code></h2>${scanner('Scan '+names[step].toLowerCase(),'Item code',true)}`;
  layout('02 / Factory · '+run.order.id,run.package?'Package verified':'Check the '+names[step].toLowerCase(),
    `<div class="grid"><section class="card">${content}<div class="actions"><button class="plain" id="another">Another slip</button>
    ${read('labels')===run.order.key?'<a class="button plain" href="#labels">View labels</a>':''}</div></section><aside>${ticket(run)}</aside></div>`);
  $('another').onclick = () => {write('factory',null); render();};
  if (run.package) {
    $('print').onclick = () => print();
    $('enlarge').onclick=()=>{
      const dlg=document.createElement('dialog');
      dlg.className='dispatchZoom';
      dlg.innerHTML='<b>'+run.order.id+' · '+run.order.store+'</b>'+qr(run.package)+'<button>Close</button>';
      document.body.append(dlg);
      dlg.onclose=()=>dlg.remove();
      dlg.onclick=()=>dlg.close();
      dlg.showModal();
    };
  }
  else bindReader(raw => {
    const updated = load(run.order.key);
    if (updated.step !== run.step) {render(); throw Error('Step changed. Scan again.');}
    const ok = check(updated,raw);
    save(updated); render();
    if (ok) notice(names[step]+' matched',updated.package?'All three labels passed.':'Continue to the next item.');
    else {
      notice('Packing blocked',`Expected ${run.order[step]}, received ${code(raw).slice(0,40)}. Replace the ${names[step].toLowerCase()} and scan again.`,true);
      window.instructions.say(({frame:'badFrame',left:'badLeft',right:'badRight'})[step]);
    }
  },true);
}
function store() {
  const run = load(read('store'));
  if (!run || station() !== run.order.store || !run.received) {
    const local = load(read('factory'));
    window.instructions.say('receive');
    layout('03 / Store','Receive a package',`<div class="grid"><section class="card">
      <label>Receiving store<input id="station" value="${esc(station())}" maxlength="32"></label>
      ${scanner('Scan package','Package transfer code')}
      <div id="syncedPackage" class="actions" hidden></div>
      ${local?.package?'<div class="actions"><button class="plain" id="local">Use local package '+local.order.id+'</button></div>':''}
      </section><aside class="card ticket"><div class="eyebrow">Receiving check</div><h2>Is this the right store?</h2>
      <p>Set this device’s store code before scanning the factory QR. A different destination puts the handover on hold.</p>
      <small>Scan the dispatch QR, not the original order slip.</small></aside></div>`);
    const accept = raw => {
      const {order} = decode(raw,true);
      const dest = code($('station').value);
      const result = receive(load(order.key), raw, dest);
      write('station',dest); save(result.run);
      if (!result.ok) {
        notice('Wrong store',`Send ${order.id} to ${order.store}. Handover blocked at ${dest}.`,true);
        return;
      }
      write('store',order.key); render();
      notice('Package received',order.id+' at '+dest);
    };
    bindReader(accept);
    if ($('local')) $('local').onclick = () => attempt(accept,local.package);
    const desk=load(read('labels')), slot=$('syncedPackage');
    if(desk && desk.order.key!==local?.order.key && !desk.done){
      const refresh=async()=>{
        await sync(desk.order.key);
        if(!slot.isConnected)return;
        const latest=load(desk.order.key);
        if(!latest.package || latest.done || !stages.every(k=>latest.events.some(e=>e.step===k && e.kind==='matched')))return;
        slot.hidden=false;
        slot.innerHTML='<button class="plain" id="synced">Receive synced package '+desk.order.id+'</button>';
        $('synced').onclick=()=>attempt(accept,latest.package);
      };
      refresh();
      slot.refresh=refresh;
    }
    return;
  }
  const o = run.order;
  write('activity',o.key);
  window.instructions.say(run.done?'complete':'pickup');
  layout('03 / Store · '+o.store,run.done?'Handover complete':'Match the pickup slip',`<div class="grid">
    <div>${run.done ? '<section class="card"><h2>'+o.id+' collected</h2><div class="actions"><a class="button" href="#activity">View activity</a><a class="button plain" href="architecture.html?from=store">Show flow</a></div></section>' :
    '<section class="card"><h2>Pickup reference</h2><p>Match the reference on the customer’s slip before releasing the package.</p>'+scanner('Scan pickup slip','Order ID')+'</section>'}
    <div class="actions"><button class="plain" id="next">Receive another package</button></div>
    <div style="margin-top:16px">${ticket(run)}</div></div>
    <aside class="card"><div class="eyebrow">Store assistant · ${o.id}</div><h2>Ask about this order</h2><p>Ask about this shipment or a general packing procedure.</p>
    <label>Reply language<select id="language"><option value="en">English</option><option value="hi">हिन्दी</option><option value="kn">ಕನ್ನಡ</option></select></label>
    <div class="actions">${Object.entries({history:'Packing history',lens:'Explain lens',frame:'Frame details',policy:'Price and warranty',service:'After-sales'}).map(([topic,name])=>`<button class="plain" data-topic="${topic}">${name}</button>`).join('')}</div>
    <details><summary>Model routing</summary>
      <label>Preferred route<select id="modelRoute">${['auto','rules'].map(id=>`<option value="${id}">${routeName(id)}</option>`).join('')}</select></label>
      <small>Automatic tries available models when online. Local rules and guide shortcuts work on this device.</small></details>
    <form id="ask"><div class="actions"><input aria-label="Question" id="question" placeholder="Ask in English, Hinglish or Kannada" required maxlength="300"><button>Ask</button></div></form>
    <div id="answer" class="notice" role="status"></div>
    <details><summary>Identify a frame label</summary><p>Scan or photograph the printed frame SKU to compare it with the order.</p><div class="actions"><button id="frameScan">Scan frame</button><button id="frameImage" class="plain">Read photo</button></div>
    <form id="frameCheck"><input id="frameCode" aria-label="Frame code" placeholder="Frame SKU" required><div class="actions"><button>Check frame</button></div></form><div class="notice" id="frameResult"></div></details>
    <p style="margin-top:14px"><small>Demo guidance only. Online questions can include this demo shipment and correction counts. Shortcuts work offline. Keep personal details out.</small></p></aside></div>`);
  $('next').onclick = () => {write('store',null); render();};
  if (!run.done) bindReader(raw => {
    const latest = load(o.key);
    const ok = handover(latest,station(),raw);
    save(latest); render();
    if (!ok) notice('Handover blocked','Pickup reference does not match. Check the slip and try again.',true);
  });
  const frameCheck = raw => {
    const sku = code(raw);
    const item = window.CATALOG[sku];
    const matches = sku === o.frame;
    window.instructions.say(matches?'match':'badFrame');
    $('frameResult').className = matches ? 'notice' : 'notice bad';
    $('frameResult').textContent = (matches ? 'Frame matches. ' : 'Different frame. Expected '+o.frame+'. ') +
      (item?.kind === 'frame' ? item.name : 'No model details available for '+sku.slice(0,32)+'.');
  };
  $('frameCheck').onsubmit = e => {e.preventDefault(); frameCheck($('frameCode').value);};
  $('frameScan').onclick = () => camera(frameCheck);
  $('frameImage').onclick = () => upload(frameCheck,$('frameCode'));
  assistant(run);
}
function assistant(run) {
  const lang = $('language'), answer = $('answer');
  lang.value = read('lang') || localStorage.getItem('packcheck.lang') || 'en';
  const modelRoute = $('modelRoute');
  modelRoute.value = read('route')==='rules' ? 'rules' : 'auto';
  // Never offer an unconfigured provider, including the optional CPU sidecar.
  async function refreshRoutes(){
    if(!modelRoute.isConnected || !navigator.onLine)return;
    try{
      const response=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(6000)});
      if(!response.ok || !modelRoute.isConnected)return;
      const {routes}=await response.json();
      if(!Array.isArray(routes) || !modelRoute.isConnected)return;
      const choices=['auto',...routes,'rules'];
      modelRoute.replaceChildren(...choices.map(id=>new Option(routeName(id),id)));
      modelRoute.value=choices.includes(read('route')) ? read('route') : 'auto';
    }catch{ /* Automatic and local rules remain available. */ }
  }
  refreshRoutes();
  modelRoute.closest('details').ontoggle=e=>{if(e.target.open)refreshRoutes();};
  modelRoute.onchange = () => {write('route',modelRoute.value); request++; if (last) reply(last,lastSource);};
  let last, lastSource, request = 0;
  function reply(intent,route = 'guide') {
    request++;
    last = intent; lastSource = route;
    const {text,source} = typeof intent==='object' ? intent : advise(run,intent,lang.value,window.CATALOG);
    answer.innerHTML = `<span lang="${lang.value}">${esc(text)}</span><small>${esc(source)} · ${run.order.id} · ${esc(routeName(route))}</small>`;
    const language=lang.value;
    const speak=document.createElement('button');
    speak.textContent='Read aloud'; speak.className='plain';
    speak.onclick=()=>{window.instructions.stop();window.replyAudio.play(text,language,speak);};
    answer.append(speak);
    return speak;
  }
  document.querySelectorAll('[data-topic]').forEach(btn => btn.onclick = () => {
    window.replyAudio.stop();
    logRoute(run.order.key,'Store guide','guide');
    reply(btn.dataset.topic);
  });
  lang.onchange = () => {
    window.replyAudio.stop();write('lang',lang.value);request++;
    if(typeof last==='object')reply('history');
    else if(last)reply(last,lastSource);
  };
  $('ask').onsubmit = async e => {
    e.preventDefault();
    const question = $('question').value.trim();
    if (!question) return;
    window.replyAudio.stop();
    window.replyAudio.unlock?.(lang.value);
    const provider = modelRoute.value;
    const intent = classify(question);
    const id = ++request;
    const current=load(run.order.key);
    const direct=orderAnswer(current,question,lang.value);
    const online=navigator.onLine && provider!=='rules' && provider!=='local';
    if(direct || (online && !['service','policy','unknown'].includes(intent))){
      answer.textContent='Checking this shipment and staff guides...';
      try {
        const response=direct || await askStaff(question,lang.value,provider,current);
        if(id!==request || !answer.isConnected)return;
        const source=direct?'Shipment record':(response.citations||[]).map(c=>c.ref).join(', ')||'Staff review';
        const route=direct?'rules':response.models?.draft||'escalation';
        logRoute(run.order.key,'Store question',route,[],response.trace?.runId);
        reply({text:response.answer,source},route).click();
        return;
      } catch {
        if(id!==request || !answer.isConnected)return;
        reply(intent||'unknown','rules').click();
        return;
      }
    }
    let result = {intent:intent || 'unknown', source:!intent || intent==='unknown' ? 'escalation':'rules'};
    if (intent !== 'unknown' && navigator.onLine && provider !== 'rules') {
      answer.textContent = 'Finding a guide…';
      try {result = await api({question,provider});}
      catch {result.attempts = [{provider,status:'unreachable'}];}
      if (id !== request || !answer.isConnected) return;
    }
    logRoute(run.order.key,'Store question',result.source,result.attempts,result.runId);
    reply(result.intent,result.source).click();
  };
  reply('history');
}

function showActivity() {
  const all = runs();
  const run = load(read('activity')) || all[0];
  if (!run) return layout('04 / Activity','No orders yet','<div class="actions"><a class="button" href="#order">Create an order</a></div>');
  if (!read('activity')) write('activity',run.order.key);
  const events = run.events;
  const count = kind => events.filter(e => e.kind === kind).length;
  const blocked = Math.max(count('blocked'),Object.values(run.misses).reduce((a,b)=>a+b,0));
  const state = run.mode === 'database'?'Database':run.mode === 'session'?'Server session':'Local only';
  const queued = events.length - (run.sent?.length || 0);
  const status = run.done?'Handover complete':run.received||count('received')?'Received at store · awaiting pickup':run.package?'Packed · awaiting store receipt':events.length?'Packing in progress':'Awaiting factory scan';
  const metrics = [[blocked,'Packing blocks'],[count('misrouted'),'Wrong store scans'],[count('held'),'Pickup blocks'],[count('completed'),'Handovers']];
  layout('04 / Activity','Order history',`<div class="grid"><div class="card">
    <label>Shipment<select id="shipment">${all.map(r=>`<option value="${r.order.key}" ${r.order.key===run.order.key?'selected':''}>${r.order.id} · ${r.order.store}</option>`).join('')}</select></label>
    <div class="notice" id="orderStatus"><b>${status}</b>${run.order.id} · ${run.order.store}</div>
    <div class="metrics">${metrics.map(([v,label])=>`<div class="metric"><b>${v}</b>${label}</div>`).join('')}</div>
    <div class="actions"><button id="sync">Refresh activity</button><a class="button plain" href="/help.html">Ask about this order</a></div>
    <p style="margin-top:12px"><small>${state} · ${queued} pending. Counts include repeated attempts. Times use device clocks.</small></p>
    ${run.package?'<details><summary>Show package QR</summary><div class="qr">'+qr(run.package)+'</div></details>':''}</div>
    <section class="card"><h2>Scan log</h2>
    ${run.package && !count('packed')?'<p>Package verified at factory. Full scan log available after sync.</p>':''}
    ${events.slice().reverse().map(e=>`<div class="step"><strong>${titles[e.kind]} ${names[e.step]||''}</strong><div class="row"><code>${esc(e.station)}</code><small>${new Date(e.time).toLocaleTimeString()}</small></div></div>`).join('')||'<p>No scans on this device.</p>'}</section></div>`);
  $('shipment').onchange = e => {write('activity',e.target.value);showActivity();sync(e.target.value);};
  $('sync').onclick = () => {
    if (!navigator.onLine) return notice('Offline','Activity will sync after reconnection.');
    $('sync').textContent = 'Refreshing…'; sync(run.order.key);
  };
}
function attempt(handle,raw) {
  try {handle(raw);} catch(err) {notice('Check failed',err.message,true);}
}
function bindReader(handle,photo=false) {
  $('manual').onsubmit = e => {e.preventDefault(); attempt(handle,$('raw').value);};
  $('scan').onclick = () => camera(handle);
  $('upload').onclick = () => upload(handle,photo?$('raw'):null);
}
let reader, captureId = 0;
async function stop() {
  captureId++;
  const device = reader;
  reader = null;
  if (device?.isScanning) await device.stop().catch(()=>{});
  if (!reader) {
    $('reader').replaceChildren();
    $('capture').close();
  }
}
function openCapture(title) {
  $('scanTitle').textContent = title;
  $('hint').textContent = 'Keep the entire label in view.';
  $('capture').showModal();
  reader = new Html5Qrcode('reader',{verbose:false});
  return ++captureId;
}
$('close').onclick = stop;
$('capture').oncancel = e => {e.preventDefault();stop();};
async function camera(handle) {
  const id = openCapture('Scan label');
  const device = reader;
  try {
    const accept = async raw => {
      if (id !== captureId) return;
      await stop();
      if (captureId === id+1) attempt(handle,raw);
    };
    if(page()==='store')$('hint').textContent='Enlarge the QR on the phone. Center all four edges in the camera and move closer slowly.';
    let lastAttempt = performance.now();
    const config={fps:10,videoConstraints:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}};
    const scanCenter=() => {
      if (id !== captureId || performance.now()-lastAttempt < 800) return;
      lastAttempt = performance.now();
      const video = document.querySelector('#reader video');
      if (!video?.videoWidth) return;
      const canvas = document.createElement('canvas');
      const w=video.videoWidth,h=video.videoHeight;
      for(const ratio of [1,0.55]){
        const size=Math.min(w,h)*ratio;
        canvas.width=canvas.height=Math.min(840,Math.round(size*1.6));
        canvas.getContext('2d').drawImage(video,(w-size)/2,(h-size)/2,size,size,0,0,canvas.width,canvas.height);
        const raw=qrFromCanvas(canvas);
        if(raw){accept(raw);return;}
      }
    };
    try { await device.start({facingMode:'environment'},config,accept,scanCenter); }
    catch(error){
      if(id!==captureId || error?.name==='NotAllowedError')throw error;
      const cameras=await Html5Qrcode.getCameras();
      if(!cameras.length || id!==captureId)throw error;
      await device.start(cameras[0].id,{fps:10},accept,scanCenter);
    }
    if (id !== captureId && device.isScanning) await device.stop();
  } catch {
    if (id === captureId) $('hint').textContent = 'Camera unavailable. Allow access over HTTPS, upload an image or type the code.';
  }
}
function upload(handle,input) {
  const picker = $('image');
  picker.value = '';
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file || (input && !input.isConnected)) return;
    const id = openCapture('Reading image');
    try {
      const raw = await readImage(reader,file,() => id !== captureId);
      if (id !== captureId) return;
      await stop(); attempt(handle,raw);
    } catch {
      if (id !== captureId) return;
      if (!input) {
        $('hint').textContent = 'No readable code. Try a clearer image or paste the transfer code.';
        return;
      }
      $('hint').textContent = 'Reading printed text on this device…';
      try {
        const draft = await proposeLabel(file,()=>id !== captureId);
        if (id !== captureId) return;
        const key = read(page() === 'factory' ? 'factory':'store');
        logRoute(key,'Printed label',draft.source,draft.attempts);
        if (!draft.text) throw Error();
        await stop();
        input.value = draft.text;
        input.focus();
        notice('Confirm the label',routeName(draft.source)+'. Check the detected text before continuing.');
      } catch {
        if (id === captureId) $('hint').textContent = 'Could not read the text. Enter the printed code manually.';
      }
    }
  };
  picker.click();
}

function render() {
  const view = page();
  if(view==='activity') window.instructions.say('history');
  document.querySelector('.archLink').href = 'architecture.html?from='+view;
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#'+(view==='labels'?'order':view)) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  ({order:builder,labels,factory,store,activity:showActivity})[view]();
  if ($('copy')) $('copy').onclick = async () => {
    const text = document.querySelector('textarea');
    text.select();
    try {await navigator.clipboard.writeText(text.value); $('copy').textContent='Copied';}
    catch { $('copy').textContent='Select and copy manually'; }
  };
  window.scrollTo(0,0);
}
window.addEventListener('hashchange', () => {
  stop();
  window.replyAudio.stop();
  render();
  if (page() === 'activity' && read('activity')) sync(read('activity'));
});
window.addEventListener('pagehide',stop);
render();
flush();
if(page()==='activity' && read('activity'))sync(read('activity'));
setInterval(()=>{
  if(document.hidden || !navigator.onLine)return;
  if(page()==='activity' && read('activity') && !document.querySelector('main details[open]'))sync(read('activity'));
  if(page()==='store' && $('syncedPackage')?.hidden)$('syncedPackage')?.refresh?.();
},5000);
