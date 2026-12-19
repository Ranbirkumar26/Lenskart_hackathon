import test from 'node:test';
import assert from 'node:assert/strict';
import {createOrder,check,decode,encode,handover,receive,reconcile,start,stages,types} from '../journey/order.js';
import {classify,advise,languages} from '../journey/advice.js';
import endpoint from '../api/journey.js';

const data = {id:'lk-123',store:'DEL.9',frame:'F-12',left:'L-0.25',right:'R+1.00',type:'Progressive'};
const order = createOrder(data);
function pack() {
  const run = start(order);
  for (const step of stages) {
    assert.equal(check(run,order[step]),true);
  }
  return run;
}

test('supports new inputs and rejects ambiguous item labels', () => {
  assert.equal(order.id,'LK-123');
  for (const id of ['',' ', '|', '<script>', 'A'.repeat(33)]) assert.throws(()=>createOrder({...data,id}));
  assert.throws(()=>createOrder({...data,right:data.left.toLowerCase()}));
  assert.throws(()=>createOrder({...data,type:'xyz'}));
  assert.notEqual(order.key,createOrder(data).key);
});

test('slips and packages cannot be interchanged', () => {
  const slip = encode(order);
  const pkg = pack().package;
  assert.deepEqual(decode(slip,false).order,order);
  for (const raw of [pkg,slip+'|',slip.replace(order.key,'-'.repeat(36))]) assert.throws(()=>decode(raw,false));
  for (const raw of [slip,pkg+'|',pkg.slice(0,-1),pkg+'a',pkg.replace(order.store,'<b>')]) assert.throws(()=>decode(raw,true));
});

test('100 different orders round trip with wrong item attempts at all stages', () => {
  for (let i=0;i<100;i++) {
    const o = createOrder({...data,id:'CUSTOM-'+i,store:'S-'+i,frame:'F'+i,type:types[i%4]});
    const run = start(o);
    for (const stage of stages) {
      assert.equal(check(run,'other'),false);
      assert.equal(run.package,undefined);
      assert.equal(check(run,o[stage].toLowerCase()),true);
    }
    assert.throws(()=>check(run,'R+1.00'));
    assert.deepEqual(decode(run.package,true),{order:o,misses:{frame:1,left:1,right:1}});
    const store = receive(null,run.package,o.store);
    assert.equal(handover(store.run,o.store,o.id),true);
  }
});

test('wrong store, wrong pickup, repeated receipt and repeated handover', () => {
  const pkg = pack().package;
  const {run,ok} = receive(null,pkg,'S2');
  assert.equal(ok,false);
  assert.throws(()=>handover(run,'S2',order.id));
  assert.equal(receive(run,pkg,order.store).ok,true);
  receive(run,pkg,order.store);
  assert.equal(run.events.length,2);
  assert.equal(handover(run,order.store,'SOMETHING'),false);
  assert.throws(()=>handover(run,'S2',order.id));
  assert.equal(handover(run,order.store,order.id),true);
  assert.throws(()=>handover(run,order.store,order.id));
  assert.throws(()=>receive(run,pkg,order.store));
});

test('original desk can receive a packed order and conflicting local packages fail', () => {
  assert.ok(receive(start(order),pack().package,order.store).ok);
  const conflict = pack().package.replace(order.store,'S3');
  assert.throws(()=>receive(start(order),conflict,'S3'));
});

test('a second station can replay a log twice without inflating counts', async () => {
  const desk = start(order), factory = start(order);
  check(factory,'wrong');
  stages.forEach(s=>check(factory,order[s]));
  const other = receive(null,factory.package,order.store).run;
  handover(other,order.store,order.id);
  for (let n=0;n<2;n++) reconcile(desk,[...factory.events,...other.events]);
  assert.equal(desk.events.length,7);
  assert.equal(desk.misses.frame,1);
  const {snapshot,evidence}=await import('../journey/questions.js');
  assert.deepEqual(JSON.parse(evidence(snapshot(desk)).text).correctedBeforeDispatch,['frame']);
  assert.equal(desk.package,factory.package);
  assert.equal(desk.done,true);
});

test('guide handles mixed language, returns, policy and medical escalation', () => {
  const run = pack();
  assert.equal(classify('Factory mein koi problem aayi thi?'),'history');
  assert.equal(classify('वारंटी कितनी है?'),'policy');
  assert.equal(classify('ದುರಸ್ತಿ'),'service');
  assert.equal(classify('Does this lens cause dizziness?'),'unknown');
  for (const lang of languages) {
    for (const intent of ['policy','history','service','frame','lens','unknown'])
      assert.ok(advise(run,intent,lang).text.length>10);
  }
  assert.match(advise(run,'lens','en').text,/Progressive/);
  assert.match(advise(run,'history','en').text,/without/);
  assert.match(advise(run,'unknown','en').text,/optician/);
});

async function submit(body) {
  const res = {status(n){this.code=n;return this;},json(result){this.result=result;}};
  await endpoint({method:'POST',body},res);
  return res;
}
test('API rejects malformed payloads, scopes shipments and deduplicates retries', {
  skip: Boolean(process.env.SUPABASE_URL)
}, async () => {
  const events = pack().events;
  const key = order.key;
  for (const body of [{key:'bad',events},{key,events:[null]},{key,events:[{...events[0],station:'<i>'}]},{key,events:Array(101).fill(events[0])}])
    assert.equal((await submit(body)).code,400);
  await submit({key,events});
  assert.equal((await submit({key,events})).result.events.length,events.length);
  assert.deepEqual((await submit({key:crypto.randomUUID(),events:[]})).result.events,[]);
});

test('the store guide still loads on demand and escalates medical questions without model calls',async()=>{
  const response=await submit({question:'My lenses cause headaches'});
  assert.equal(response.code,200);
  assert.equal(response.result.source,'escalation');
  assert.deepEqual(response.result.attempts,[]);
});

test('Roman-script store questions work across languages',()=>{
  assert.equal(classify('chashme ki keemat kya hai'),'policy');
  assert.equal(classify('idara bele eshtu'),'policy');
  assert.equal(classify('chashma wapas karna hai'),'service');
  assert.equal(classify('enadru tappu aagideya'),'history');
  assert.equal(classify('lens se sir dard ho raha hai'),'unknown');
});

test('the original laptop can receive a compact camera QR after a partial sync',async()=>{
  const {dispatchQR}=await import('../journey/order.js');
  const o=createOrder({...data,id:'LK_TEST-01'});
  const desk=start(o),phone=start(o);
  check(phone,'WRONG');
  reconcile(desk,phone.events);
  stages.forEach(k=>check(phone,o[k]));
  const qr=dispatchQR(phone.package);
  assert.match(qr,/^[A-Z0-9$:._+-]+$/);
  assert.deepEqual(decode(qr,true),decode(phone.package,true));
  assert.throws(()=>decode(qr,false));
  assert.ok(receive(desk,qr,o.store).ok);
  assert.equal(desk.misses.frame,1);
  const {snapshot,evidence}=await import('../journey/questions.js');
  assert.deepEqual(JSON.parse(evidence(snapshot(desk)).text).correctedBeforeDispatch,['frame']);
  assert.equal(desk.package,phone.package);
  assert.throws(()=>receive(desk,qr.replace('LK$TEST','LK$OTHER'),o.store));
});

test('retrieve shipment data in the reply language and leave SOP questions to search',async()=>{
  const {orderAnswer,snapshot,evidence}=await import('../journey/questions.js');
  const run=receive(null,pack().package,order.store).run;
  assert.match(orderAnswer(run,'what is my order status','hi').answer,/स्टोर/);
  assert.match(orderAnswer(run,'which store','kn').answer,/DEL.9/);
  assert.match(orderAnswer(run,'what is my frame code','en').answer,/F-12/);
  assert.equal(orderAnswer(run,'what is a progressive lens','hi'),null);
  assert.equal(orderAnswer(run,'laal screen pe kya karu','hi'),null);
  assert.match(evidence(snapshot(run)).text,/Progressive/);
  assert.throws(()=>evidence({...snapshot(run),frame:'bad input'}));
  assert.doesNotMatch(orderAnswer(run,'status of LK-999','en').answer,/DEL.9/);
  handover(run,order.store,order.id);
  assert.match(orderAnswer(run,'status','en').answer,/complete/);
});
