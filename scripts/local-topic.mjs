// CPU-only sidecar. Install node-llama-cpp separately alongside this script, outside the Vercel bundle.
import http from 'node:http';
import { getLlama, LlamaChatSession } from 'node-llama-cpp';

const llama = await getLlama({gpu:false,build:'never'});
const model = await llama.loadModel({modelPath:process.argv[2]});
const context = await model.createContext({contextSize:1024,threads:2});
const grammar = await llama.createGrammar({
  grammar:'root ::= "history" | "frame" | "lens" | "policy" | "service" | "unknown"'
});
const sequence = context.getSequence();
const systemPrompt = 'Classify a store question. Output one word. history = packing mistakes, wrong item or dispatch. frame = identify a frame model. lens = explain lens features. policy = price, discount or warranty. service = exchange, refund, repair, return. unknown = anything else including medical advice.';
let busy = false;
http.createServer(async (req,res) => {
  if (req.method !== 'POST' || req.url !== '/topic') return res.writeHead(404).end();
  if (busy) return res.writeHead(503).end();
  busy = true;
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const piece of req) {
      body += piece;
      if (body.length > 2048) return res.writeHead(413).end();
    }
    const {question} = JSON.parse(body);
    if (typeof question !== 'string' || !question.trim() || question.length > 300) return res.writeHead(400).end();
    await sequence.clearHistory();
    const chat = new LlamaChatSession({contextSequence:sequence,systemPrompt});
    try {
      const intent = await chat.prompt(question,{grammar,temperature:0,maxTokens:6});
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({intent}));
    } finally {
      chat.dispose({disposeSequence:false});
    }
  } catch {
    res.writeHead(500).end();
  } finally {
    busy = false;
  }
}).listen(3217,'127.0.0.1',()=>console.log('Local topic router ready on loopback port 3217'));
