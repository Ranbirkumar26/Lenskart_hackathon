// Synthetic label data only. A package QR is a transport, not proof of authenticity.
export const stages = ['frame', 'left', 'right'];
export const names = { frame: 'Frame', left: 'Left lens', right: 'Right lens' };
export const eventTitles = {matched:'Label matched', blocked:'Packing blocked', packed:'Packed',misrouted:'Wrong store',received:'Received',held:'Pickup blocked',completed:'Handed over'};
export const types = ['Single vision', 'Progressive', 'Anti-reflective', 'Unspecified'];
export const code = value => String(value ?? '').trim().toUpperCase();
export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const valid = s => typeof s === 'string' && /^[A-Z0-9][A-Z0-9._+-]{0,31}$/.test(s);
export function createOrder(input, key = crypto.randomUUID()) {
  const order = { key };
  for (const field of ['id','store', ...stages]) {
    order[field] = code(input[field]);
    if (!valid(order[field])) throw Error('Use 1 to 32 letters, numbers, dots, underscores, plus or minus signs. Start with a letter or number.');
  }
  if (!uuid.test(key)) throw Error('Invalid shipment ID.');
  if (new Set(stages.map(s => order[s])).size !== 3) throw Error('Use separate frame, left and right packet IDs. Add L and R to distinguish equal powers.');
  if (!types.includes(input.type)) throw Error('Choose a lens description.');
  order.type = input.type;
  return order;
}

export function encode(o, misses) {
  const fields = [o.key, o.id, o.store, o.frame, o.left, o.right, types.indexOf(o.type)];
  if (misses) fields.push(...stages.map(s => misses[s]));
  return (misses ? 'PACK1|' : 'SLIP1|') + fields.join('|');
}
// Alphanumeric mode and a compact UUID give the webcam larger QR modules.
// Keep the full offline payload and accept existing PACK1 codes from older phones.
export function dispatchQR(payload) {
  const {order:o,misses}=decode(payload,true);
  const key=BigInt('0x'+o.key.replaceAll('-','')).toString(36).toUpperCase();
  return ['P2',key,o.id,o.store,o.frame,o.left,o.right,types.indexOf(o.type),
    ...stages.map(k=>misses[k])].join(':').replaceAll('_','$');
}
export function decode(raw, packed) {
  raw=raw.trim();
  if(packed && raw.startsWith('P2:')){
    const [,short,...parts]=raw.split(':');
    if(parts.length!==9 || !/^[0-9A-Z]{1,25}$/.test(short))throw Error('Invalid dispatch QR.');
    const hex=[...short].reduce((n,c)=>n*36n+BigInt(parseInt(c,36)),0n).toString(16).padStart(32,'0');
    if(hex.length!==32)throw Error('Invalid dispatch QR.');
    const key=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    raw=['PACK1',key,...parts].join('|').replaceAll('$','_');
  }
  const [prefix,key,id,store,frame,left,right,t,...counts] = raw.trim().split('|');
  if (prefix !== (packed ? 'PACK1' : 'SLIP1') || counts.length !== (packed ? 3 : 0) ||
      counts.some(n => !/^\d{1,6}$/.test(n)) || !/^[0-3]$/.test(t || ''))
    throw Error(packed ? 'Scan a dispatched package QR.' : 'Scan the order slip QR.');
  const order = createOrder({id,store,frame,left,right,type: types[t]}, key);
  const misses = Object.fromEntries(stages.map((s,i) => [s, Number(counts[i] || 0)]));
  return {order, misses};
}
export function start(order) {
  return {order, step:0, misses:{frame:0,left:0,right:0}, events:[]};
}
export function record(run, kind, station, step = '') {
  run.events.push({id:crypto.randomUUID(), kind, station, step, time:Date.now()});
}
export function check(run, raw) {
  const step = stages[run.step];
  if (!step || !code(raw)) throw Error('No item to check.');
  const ok = code(raw) === run.order[step];
  if (ok) run.step++;
  else run.misses[step]++;
  record(run, ok ? 'matched' : 'blocked', 'FACTORY', step);
  if (run.step === stages.length) {
    run.package = encode(run.order, run.misses);
    record(run,'packed','FACTORY');
  }
  return ok;
}
export function receive(existing, payload, station) {
  const {order, misses} = decode(payload, true);
  if (existing && encode(existing.order) !== encode(order)) throw Error('Shipment details conflict with this order.');
  const run = existing || start(order);
  // The order desk may also be the receiving device.
  const canonical=encode(order,misses);
  // The desk can have a partial sync while the phone already shows the final QR.
  if (!run.package && !run.step && stages.every(k=>run.events.filter(e=>e.step===k && e.kind==='blocked').length<=misses[k])) {
    Object.assign(run,{step:3,package:canonical,misses});
  }
  if (run.package !== canonical) throw Error('Package conflicts with local records.');
  if (!valid(code(station))) throw Error('Enter the receiving store code first.');
  if (run.done) throw Error('Already handed over. Check the activity log.');
  if (code(station) !== order.store) {
    record(run,'misrouted',code(station));
    return {run, ok:false};
  }
  if (!run.received) record(run,'received',order.store);
  run.received = true;
  return {run, ok:true};
}
export function handover(run, station, reference) {
  if (!run.received || run.done || code(station) !== run.order.store) throw Error('Scan the package at its destination first.');
  run.done = code(reference) === run.order.id;
  record(run,run.done ? 'completed' : 'held',run.order.store);
  return run.done;
}

// Derive dispatch status on the originating desk when another device packed the order.
export function reconcile(run, events) {
  const all = new Map(run.events.map(e => [e.id,e]));
  for (const event of events) all.set(event.id,event);
  run.events = [...all.values()].sort((a,b) => a.time-b.time);
  if (!run.package && run.events.some(e => e.kind === 'packed')) {
    run.step = stages.length;
    for (const s of stages) run.misses[s] = run.events.filter(e => e.kind === 'blocked' && e.step === s).length;
    run.package = encode(run.order,run.misses);
  }
  if (run.events.some(e => e.kind === 'completed')) run.done = true;
}
