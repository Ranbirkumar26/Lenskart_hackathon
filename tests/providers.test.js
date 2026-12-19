import assert from 'node:assert/strict';
import test from 'node:test';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { generate, generateJson } from '../lib/llm.js';
import { plan, preferredRoute } from '../lib/providers.js';
import { storeGraph } from '../lib/storeGraph.js';
import { readerOf } from '../lib/drift.js';

const vars = ['BEDROCK_CLAUDE_MODEL_ID','BEDROCK_GPT_MODEL_ID','ANTHROPIC_API_KEY','OPENAI_API_KEY','LOCAL_LLM_URL'];
const clear = () => vars.forEach(key=>delete process.env[key]);
test.beforeEach(()=>{
  clear();
  process.env.BEDROCK_REGION = 'us-east-1';
  process.env.LANGSMITH_TRACING='false';
  process.env.LANGCHAIN_TRACING_V2='false';
});
const fakeJson = obj => new Response(JSON.stringify(obj),{status:200});
test('only enabled routes are selected and local preference never leaves the server', () => {
  assert.deepEqual(plan(),[]);
  vars.forEach(k=>process.env[k]='test');
  assert.deepEqual(plan(),['bedrock','bedrock-gpt','claude','openai','local']);
  assert.deepEqual(plan('auto',true),['bedrock','claude','openai']);
  assert.deepEqual(plan('local'),['local']);
  assert.equal(preferredRoute('constructor'),'auto');
  assert.equal(readerOf({source:'AI (bedrock)'}),'Bedrock Claude');
});
test('InvokeModel carries a Claude base64 image and extracts only text blocks',async t=>{
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  const send=t.mock.method(BedrockRuntimeClient.prototype,'send', async ()=>({
    body:new TextEncoder().encode(JSON.stringify({content:[{type:'text',text:'FRM-123'}]}))
  }));
  const result=await generate({prompt:'Read',imageDataUrl:'data:image/png;base64,SGk='});
  assert.equal(result.text,'FRM-123');
  const req=send.mock.calls[0].arguments[0].input;
  assert.equal(req.modelId,'test-claude');
  assert.ok(send.mock.calls[0].arguments[0] instanceof InvokeModelCommand);
  const msg=JSON.parse(req.body);
  assert.equal(msg.anthropic_version,'bedrock-2023-05-31');
  assert.deepEqual(msg.messages[0].content[0].source,{type:'base64',media_type:'image/png',data:'SGk='});
  assert.equal(msg.messages[0].content[1].text,'Read');
});
test('a bad Claude response falls back to GPT on Bedrock', async t=>{
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  process.env.BEDROCK_GPT_MODEL_ID='test-gpt';
  t.mock.method(BedrockRuntimeClient.prototype,'send',async cmd=>({
    output:{message:{content:[{text:cmd.input.modelId==='test-claude'?'invalid':'{"intent":"lens"}'}]}}
  }));
  const r=await generateJson({prompt:'Explain these lenses',task:'topic'});
  assert.equal(r.provider,'bedrock-gpt');
  assert.deepEqual(r.attempts.map(x=>x.status),['failed','ok']);
});
test('direct Anthropic and OpenAI endpoints have separate credentials and payloads',async t=>{
  process.env.ANTHROPIC_API_KEY='claude-test';
  process.env.OPENAI_API_KEY='openai-test';
  const request=t.mock.method(globalThis,'fetch',async url=>url.includes('anthropic')
    ? fakeJson({content:[{type:'text',text:'{"intent":"invalid"}'}]})
    : fakeJson({output:[{content:[{text:'{"intent":"service"}'}]}]}));
  const r=await storeGraph.invoke({question:'Can I return the item?',preference:'claude'});
  assert.equal(r.source,'openai');
  const [a,b]=request.mock.calls.map(c=>c.arguments);
  assert.equal(a[0],'https://api.anthropic.com/v1/messages');
  assert.equal(a[1].headers['x-api-key'],'claude-test');
  assert.equal(b[0],'https://api.openai.com/v1/responses');
  assert.equal(b[1].headers.Authorization,'Bearer openai-test');
  assert.ok(JSON.parse(a[1].body).messages);
  assert.ok(JSON.parse(b[1].body).input);
});
test('local server receives just the question and incorrect model intent loses to rules',async t=>{
  process.env.LOCAL_LLM_URL='http://127.0.0.1:3217/topic';
  const request=t.mock.method(globalThis,'fetch',async()=>fakeJson({intent:'policy'}));
  const question='Was the wrong lens packed?';
  const r=await storeGraph.invoke({question,preference:'local'});
  assert.deepEqual(JSON.parse(request.mock.calls[0].arguments[1].body),{question});
  assert.equal(r.source,'rules');
  assert.equal(r.intent,'history');
});
test('medical and unrelated questions skip model calls',async t=>{
  process.env.OPENAI_API_KEY='test';
  const request=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected call');});
  for (const question of ['My lenses cause headaches','What is the tallest building?']) {
    const r=await storeGraph.invoke({question});
    assert.equal(r.source,'escalation');
  }
  assert.equal(request.mock.callCount(),0);
});
test('unreachable APIs return an offline topic without leaking errors',async t=>{
  process.env.ANTHROPIC_API_KEY='test';
  t.mock.method(globalThis,'fetch',async()=>{throw Error('sensitive content');});
  const r=await storeGraph.invoke({question:'Explain this lens'});
  assert.equal(r.intent,'lens');
  assert.equal(r.source,'rules');
  assert.equal(r.attempts[0].status,'failed');
  assert.doesNotMatch(JSON.stringify(r),/sensitive/);
});

test('help bot grades a Claude draft with GPT when both Bedrock routes are configured',async t=>{
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  process.env.BEDROCK_GPT_MODEL_ID='test-gpt';
  const {askGraph} = await import('../lib/askGraph.js');
  t.mock.method(BedrockRuntimeClient.prototype,'send',async cmd=>({
    output:{message:{content:[{text:cmd.input.modelId==='test-claude'
      ? '{"answer":"Scan the order slip first.","citations":["S1"]}'
      : '{"supported":true,"unsupported_claims":[]}'}]}}
  }));
  const r=await askGraph.invoke({question:'What is the packing order of scans?',lang:'en',provider:'auto'});
  assert.equal(r.draftedBy,'bedrock');
  assert.equal(r.gradedBy,'bedrock-gpt');
  assert.equal(r.grounded,true);
  assert.equal(r.citations.length,1);
});

test('Vercel needs AWS authentication as well as model IDs', t=>{
  const keys=['VERCEL','BEDROCK_ROLE_ARN','AWS_BEARER_TOKEN_BEDROCK','AWS_ACCESS_KEY_ID','AWS_SECRET_ACCESS_KEY'];
  const original=keys.map(k=>process.env[k]);
  t.after(()=>keys.forEach((k,i)=>{
    if (original[i] === undefined) delete process.env[k];
    else process.env[k]=original[i];
  }));
  keys.forEach(k=>delete process.env[k]);
  process.env.VERCEL='1';
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  process.env.BEDROCK_GPT_MODEL_ID='test-gpt';
  assert.deepEqual(plan(),[]);
  process.env.BEDROCK_ROLE_ARN='arn:aws:iam::000000000000:role/Preview';
  assert.deepEqual(plan(),['bedrock','bedrock-gpt']);
  assert.deepEqual(plan('auto',true),['bedrock']);
});

test('Romanized Hindi and Kannada are normalized before SOP retrieval independently of reply language',async t=>{
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  const {askGraph}=await import('../lib/askGraph.js');
  for (const [question,lang,reply] of [
    ['laal screen aaye to kya karu','hi','सही सामान स्कैन करें।'],
    ['kempu screen bandre enu madbeku','kn','ಸರಿಯಾದ ವಸ್ತುವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.'],
    ['laal screen pe kya karna hai','kn','ಸರಿಯಾದ ವಸ್ತುವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.']
  ]){
    const calls=[JSON.stringify({answer:'Scan the correct item. [S1]',translation:reply,citations:['[S1]']}), '{"supported":true}'];
    const mock=t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>({
      output:{message:{content:[{text:calls.shift()}]}}
    }));
    const r=await askGraph.invoke({question,lang,provider:'auto'});
    assert.ok(mock.mock.calls[1].arguments[0].input.messages[0].content[0].text.includes(reply));
    mock.mock.restore();
    assert.equal(r.answer,reply);
    assert.equal(calls.length,0);
    assert.match(r.qEnglish,/red STOP/);
    assert.ok(r.sources.some(x=>x.ref==='SOP-02'));
    assert.ok(r.grounded);
  }
});

test('freeform Romanized input is translated for search and unsafe translated answers never reach playback',async t=>{
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  const {askGraph}=await import('../lib/askGraph.js');
  for (const [translation,supported] of [
    ['सबसे पहले ऑर्डर स्लिप का QR कोड स्कैन करें।',true],
    ['मैं कैमरे से स्कैन नहीं कर सकता।',false],
    ['Scan the order slip QR first.',null],
    ['सबसे पहले ORD-9999 स्कैन करें।',null]
  ]) {
    const calls=['What should I scan first?',JSON.stringify({answer:'Scan the order slip QR first.',translation,citations:['SOP-01']})];
    if (supported!==null) calls.push(JSON.stringify({supported}));
    else calls.push(calls[1]); // A second invalid translation must be refused.
    const mock=t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>({
      output:{message:{content:[{text:calls.shift()}]}}
    }));
    const r=await askGraph.invoke({question:'sabse pehle kya scan karna chahiye',lang:'hi',provider:'auto'});
    mock.mock.restore();
    assert.equal(r.qEnglish,'What should I scan first?');
    assert.equal(r.refused,!supported);
    assert.equal(r.answer===translation,!!supported);
    assert.equal(r.citations.length,supported ? 1 : 0);
    assert.equal(calls.length,0);
  }
});

test('one source-based correction must pass an independent check before delivery',async t=>{
  process.env.BEDROCK_CLAUDE_MODEL_ID='test-claude';
  const {askGraph}=await import('../lib/askGraph.js');
  const rejected=JSON.stringify({supported:false,unsupported_claims:['Camera capability was invented']});
  const reply='प्रिंट किए हुए कोड को सीधा रखें।';
  for (const supported of [true,false]) {
    const calls=[
      JSON.stringify({answer:'The camera reads it.',translation:'कैमरा पढ़ेगा।',citations:['SOP-04']}),
      rejected,
      JSON.stringify({answer:'Hold the printed code flat.',translation:reply+' [S1]',citations:['SOP-04']}),
      supported ? '{"supported":true}' : rejected
    ];
    const mock=t.mock.method(BedrockRuntimeClient.prototype,'send',async()=>({
      output:{message:{content:[{text:calls.shift()}]}}
    }));
    const r=await askGraph.invoke({question:'barcode scan nahi ho raha hai kya karu',lang:'hi',provider:'auto'});
    assert.equal(mock.mock.callCount(),4);
    assert.match(mock.mock.calls[2].arguments[0].input.messages[0].content[0].text,/Camera capability was invented/);
    mock.mock.restore();
    assert.equal(r.refused,!supported);
    assert.equal(r.answer===reply,supported);
    assert.equal(r.answer.includes('[S1]'),false);
  }
});

test('mixed questions preserve SKUs, order IDs, powers and context',async()=>{
  const {prepareQuestion,keepsValues}=await import('../lib/question.js');
  assert.equal(prepareQuestion('barcode scan nahi ho raha hai kya karu').english,
    'What should I do if a barcode or QR label will not scan?');
  assert.equal(prepareQuestion('ORD-1043 laal screen pe kyu ruka').english,undefined);
  assert.equal(prepareQuestion('red screen after an update on my laptop').english,undefined);
  assert.ok(keepsValues('ORD-1043 pe ADD +2.00','ADD +2.00 on ORD-1043'));
  assert.ok(!keepsValues('ORD-1043','ORD-1044'));
  assert.ok(!keepsValues('LNS-PRG-200','LNS-PRG-201'));
  assert.ok(!keepsValues('ADD +2.00','ADD -2.00'));
});
