import {test} from 'node:test';
import assert from 'node:assert/strict';
import {topology} from '../api/architecture.js';
import {snapshot} from '../journey/graph-snapshot.js';
import {project,workflow} from '../journey/flow.js';
import {createOrder,start,stages,check,receive,handover} from '../journey/order.js';

test('offline architecture follows compiled agent routes',()=>{
  assert.deepEqual(snapshot,topology(),'Run node scripts/refresh-architecture.mjs after changing a graph');
  assert.deepEqual(snapshot.packing.edges.filter(e=>e[0]==='eval_agent').map(e=>e[1]).sort(),['human_review','log']);
});

test('a flow can combine QR corrections, local events and repeated remote sync without double counts',()=>{
  const order=createOrder({id:'A1',store:'STORE',frame:'F1',left:'L1',right:'R1',type:'Progressive'});
  const factory=start(order);
  check(factory,'BAD');
  assert.equal(project(factory).next.key,'frame');
  for(const k of stages)check(factory,order[k]);
  const store=receive(null,factory.package,'STORE').run;
  assert.equal(project(store).misses,1);
  handover(store,'STORE','wrong');
  handover(store,'STORE','A1');
  const current=project(factory,[...factory.events,...store.events,...store.events]);
  assert.equal(current.events.length,8);
  assert.equal(current.pending,0);
  assert.equal(current.misses,1);
  assert.equal(current.steps.at(-1).blocks,1);
  assert.equal(current.complete,true);
  assert.equal(factory.done,undefined);
  assert.match(workflow(null,[],[]),/No order selected/);
});
