import {eventTitles,names,stages} from './order.js';

export const esc = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const marks={
 order:'M6 3h12v18H6z M9 8h6m-6 4h6m-6 4h4',
 frame:'M2 10l2-5m18 5-2-5M2 10h8v4a4 4 0 0 1-8 0zM14 10h8v4a4 4 0 0 1-8 0zM10 12q2-2 4 0',
 left:'M12 3a9 9 0 1 0 .01 0M3 12h6m-3-3-3 3 3 3M14 8v8h4',
 right:'M12 3a9 9 0 1 0 .01 0M21 12h-6m3-3 3 3-3 3M8 16V8h2a2 2 0 0 1 0 4H8m2 0 3 4',
 dispatch:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 4l9 5',
 store:'M3 10l2-6h14l2 6M3 10q2 5 6 0 3 5 6 0 3 5 6 0M5 13v7h14v-7M10 20v-5h4v5',
 pickup:'M3 6h18v13H3zM7 12l3 3 6-6'
};
const icon=id=>`<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${marks[id]||marks.order}"/></svg>`;
const count=(events,kind)=>events.filter(e=>e.kind===kind).length;

// Derive a read-only projection. The presenter must never advance or upload a shipment.
export function project(run,remote=[]) {
  const all=new Map();
  for(const event of [...(run?.events||[]),...remote])all.set(event.id,event);
  const events=[...all.values()].sort((a,b)=>a.time-b.time);
  const synced=new Set([...(run?.sent||[]),...remote.map(e=>e.id)]);
  const pending=events.filter(e=>!synced.has(e.id)).length;
  const has=kind=>events.some(e=>e.kind===kind);
  const packed=!!run?.package || has('packed');
  const complete=!!run?.done || has('completed');
  const received=!!run?.received || has('received') || complete;
  const steps=[{key:'order',title:'Order slip',detail:run?.order.id||'Create labels',done:!!run}];
  let misses=0;
  stages.forEach((key,i)=>{
    const slot=events.filter(e=>e.step===key);
    const blocks=Math.max(count(slot,'blocked'),run?.misses?.[key]||0);
    misses+=blocks;
    steps.push({key,title:names[key],detail:run?.order[key]||'Match label ID',blocks,
      done:packed || run?.step>i || slot.some(e=>e.kind==='matched')});
  });
  steps.push({key:'dispatch',title:'Dispatch',detail:'Package QR',done:packed},
    {key:'store',title:'Store check',detail:run?.order.store||'Destination',done:received,blocks:count(events,'misrouted')},
    {key:'pickup',title:'Pickup',detail:'Reference ID',done:complete,blocks:count(events,'held')});
  const next=steps.find(s=>!s.done);
  return {events,pending,steps,next,misses,complete};
}
const summaries={
 order:'Generate a fresh order, then scan the slip or pack on this device.',
 frame:'Check the frame tag. A mismatch keeps the package at the factory.',
 left:'Match the left packet to the order before checking the right one.',
 right:'Match the right packet. A spare lens must block dispatch.',
 dispatch:'Generate the package QR only after all three labels match.',
 store:'Scan the dispatch QR at the assigned store. A wrong destination blocks pickup.',
 pickup:'Match the pickup reference to the original order before releasing the box.'
};
export function workflow(run,remote,history) {
  const {events,pending,steps,next,misses,complete}=project(run,remote);
  const guide=history.find(t=>t.type.startsWith('Store'));
  const title=complete?'Handover complete':next.blocks?'Hold at '+next.title.toLowerCase():next.title;
  const stepText=complete?'The pickup reference matched. Review any corrections and sync remaining events.':summaries[next.key];
  const blocks=steps.map((s,i)=>{
    const state=s.done?'done':s===next && run?s.blocks?'hold':'active':'waiting';
    const label=s.done?(s.blocks?'Corrected':'Complete'):state==='hold'?'Blocked':state==='active'?'Next':run?'Waiting':'Step '+(i+1);
    return `<li class="stage ${state}" data-stage="${s.key}">${icon(s.key)}<b>${esc(s.title)}</b><code>${esc(s.detail)}</code><span>${label}</span></li>`;
  });
  const items=events.slice().reverse().map(e=>`<li class="${['blocked','misrouted','held'].includes(e.kind)?'error':''}"><time>${new Date(e.time).toLocaleTimeString('en-GB')}</time><b>${esc(eventTitles[e.kind]||e.kind)} ${esc(names[e.step]||'')}</b><code>${esc(e.station)}</code></li>`);
  return `<section class="map">
    <div class="row"><div><div class="eyebrow">${run?(complete?'Completed':next.blocks?'Action needed':'Next step'):'Process overview'}</div><h2>${esc(title)}</h2></div>
    <div class="badge">${run?steps.filter(s=>s.done).length+' / '+steps.length+' complete':'No order selected'}</div></div>
    <p>${stepText}</p>
    <ol class="stages">${blocks.join('')}</ol>
    <div class="exceptions"><span>Recorded packing blocks · ${misses}</span><span>Wrong store · ${count(events,'misrouted')}</span><span>Pickup holds · ${count(events,'held')}</span></div>
  </section>
  <div class="split">
    <section class="card"><div class="row"><h2>Scan history</h2><small>${events.length} events</small></div>
    ${items.length?'<ol class="feed">'+items.join('')+'</ol>':'<p>Scans appear here as staff work. Open a second tab to follow the same order during the demo.</p><a class="button plain" href="index.html#order" target="_blank" rel="noopener">Open order desk</a>'}</section>
    <section class="card"><h2>What controls release?</h2>
    <p><b>Factory</b> · Exact label checks unlock the package QR. A worker confirms any OCR draft.</p>
    <p><b>Store</b> · The QR carries the destination and correction counts. The guide can explain them. Only a matching pickup slip releases the order.</p>
    <div class="row"><a class="textlink" href="#agents">${guide?'Review guide activity':'See agent routes'}</a><a class="textlink" href="#system">${run?pending+' pending · ':''}System view</a></div></section></div>`;
}

const labels={
 screen:['Scope check','Screen medical or unrelated requests.'],
 topic_router:['Topic router','Try a configured model with a time limit.'],
 guard:['Guide selection','Validate the topic or hand off to staff.'],
 intake:['Intake','Read typed codes and barcodes directly.'],
 vision_agent:['Vision','Use cloud vision for a photo.'],
 rules_agent:['ID rules','Check order, step and item.'],
 eval_agent:['Confidence','Identify uncertain readings.'],
 human_review:['Supervisor','Queue an uncertain read for review.'],
 log:['Record check','Save the check and verdict.'],
 normalize:['Normalize','Read mixed languages and keep order IDs.'],
 retrieve:['Retrieve','Search guides and matching checks.'],
 generate_answer:['Draft','Draft a short answer and its translation.'],
 grade_answer:['Fact check','Verify both versions against citations.'],
 deliver:['Reply','Display and speak the selected language.'],
 refuse:['Decline','Refer unsupported questions to a supervisor.']
};
const explain={
 store:'The router can be skipped for out-of-scope questions or when no model is configured. The device combines the selected topic with the order.',
 packing:'A camera photo takes the vision path. Typed codes and barcodes go directly to matching. A supervisor decides uncertain reads.',
 help:'The grader checks the draft and its translation against the cited sources. A rejected draft can be corrected and checked once. Unsupported questions go to a supervisor.'
};
export function graphDiagram(graph,id,live) {
  const title=key=>labels[key]?.[0]||key.replaceAll('_',' ');
  const nodes=graph.nodes.map((key,i)=>{
    const targets=graph.edges.filter(([source])=>source===key);
    return `<li><div><code>${String(i+1).padStart(2,'0')}</code><b>${esc(title(key))}</b></div>
    <p>${esc(labels[key]?.[1]||key)}</p><div class="targets">${targets.map(([,target])=>'<span>→ '+esc(title(target))+'</span>').join('')||'<span>End</span>'}</div></li>`;
  }).join('');
  return `<section class="lane graph"><div class="row"><h2>Agent routing</h2><small>${live?'Deployed graph':'Offline graph'} · ${graph.nodes.length} nodes</small></div>
    <div class="actions" role="group" aria-label="Agent workflow">${Object.entries({store:'Store guide',packing:'Packing Check',help:'Staff Q&A'}).map(([key,label])=>
      `<button class="plain" data-graph="${key}" aria-pressed="${id===key}">${label}</button>`).join('')}</div>
    <p>${explain[id]}</p><ol class="graphsteps" style="--steps:${graph.nodes.length}">${nodes}</ol></section>`;
}
