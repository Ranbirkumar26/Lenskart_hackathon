import assert from 'node:assert/strict';
import test from 'node:test';
import {BedrockRuntimeClient} from '@aws-sdk/client-bedrock-runtime';

// Isolate all activity from real stores and paid services, even on a configured workstation.
for (const key of ['SUPABASE_URL','OPENAI_API_KEY','ANTHROPIC_API_KEY','BEDROCK_GPT_MODEL_ID','BEDROCK_CLAUDE_MODEL_ID','LOCAL_LLM_URL']) delete process.env[key];
Object.assign(process.env,{KAFKA_ENABLED:'false',SEARCH_BACKEND:'keyword',LANGSMITH_TRACING:'false',LANGCHAIN_TRACING_V2:'false'});
const {default:station}=await import('../api/station.js');
const route=name=>(req,res)=>station({...req,query:{...req.query,stationRoute:name}},res);
const [check,trace,review,drift]=['check','trace','review','drift'].map(route);

async function call(handler,body,query={},code=200) {
  const res={setHeader(){},status(n){this.code=n;return this;},json(payload){this.payload=payload;}};
  await handler({method:body?'POST':'GET',body,query},res);
  assert.equal(res.code,code);
  return res.payload;
}
const scan=(orderId,step,code,extra={})=>call(check,{orderId,step,code,packer:'P-28',station:'demo',...extra});
const lookup=order=>call(trace,null,{order});

test('packer and step history survive restarts, corrections and defect reports', async()=>{
  const id='ORD-1042';
  await scan(null,'slip',id);
  await call(trace,{action:'restart',orderId:id,step:'frame',packer:'P-28'});
  await scan(null,'slip',id);
  await scan(id,'frame','FRM-E14567-BLK');
  assert.equal((await scan(id,'lens','LNS-BLU-175')).verdict,'fail');
  assert.equal((await scan(id,'lens','LNS-BLU-125')).verdict,'pass');
  const t=await lookup('1042');
  assert.ok(t.packed);
  assert.equal(t.packer,'P-28');
  assert.equal(t.attempts,2);
  assert.equal(t.verified.lens.code,'LNS-BLU-125');
  assert.deepEqual(t.flags.map(f=>f.kind),['swap','restart']);
  const report=await call(trace,{orderId:id,action:'report',defect:'wrong_lens',reporter:'demo'});
  assert.equal(report.report.cause.kind,'swap');
  assert.equal(report.summary.escaped,1);
  assert.equal(report.summary.recent[0].packer,'P-28');
  assert.equal((await lookup('1042')).escapes.length,1);
  await call(trace,null,{order:'invalid'},400);
  await call(trace,{action:'restart',orderId:id,step:'slip'},{},400);
});

test('new slip during packing is attributed to its own order',async()=>{
  await scan('ORD-1042','frame','ORD-1043');
  const t=await lookup('1043');
  assert.equal(t.timeline[0].step,'slip');
  assert.equal(t.verified.slip.code,'ORD-1043');
  assert.equal(t.packed,false);
  assert.equal((await lookup('1042')).attempts,2);
});

test('Bedrock image draft is reviewed, traced to packer and counted by drift',async t=>{
  process.env.BEDROCK_REGION='us-east-1';
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>({
    body:Buffer.from(JSON.stringify({content:[{type:'text',text:'LNS-PRG-20X'}]}))
  }));
  await scan('ORD-1043','frame','FRM-S2210-GLD');
  const pending=await scan('ORD-1043','lens',null,{imageDataUrl:'data:image/png;base64,SGk=',provider:'bedrock',source:'photo'});
  assert.equal(pending.verdict,'review');
  assert.equal(pending.readBy,'AI (bedrock)');
  assert.equal((await call(review)).pending[0].packer,'P-28');
  await call(review,{id:pending.checkId,decision:'approve',reviewer:'S-11'});
  await call(review,{id:pending.checkId,decision:'reject'},{},409);
  const t2=await lookup('1043');
  assert.equal(t2.packed,true);
  assert.equal(t2.verified.lens.reviewedBy,'S-11');
  assert.equal(t2.flags[0].kind,'hitl');
  const report=await call(drift);
  assert.ok(report.readers.some(r=>r.name==='Bedrock Claude'));
});
