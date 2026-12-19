import { awaitAllCallbacks } from '@langchain/core/callbacks/promises';
import { randomUUID } from 'crypto';
import { waitUntil } from '@vercel/functions';

// Serverless: make LangChain/LangSmith callbacks finish before the function returns.
process.env.LANGCHAIN_CALLBACKS_BACKGROUND = 'false';

export async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = []; for await (const c of req) chunks.push(c);
  const s = Buffer.concat(chunks).toString(); return s ? JSON.parse(s) : {};
}

export function tracing() {
  const on = !!(process.env.LANGSMITH_API_KEY || process.env.LANGCHAIN_API_KEY) &&
    (process.env.LANGSMITH_TRACING === 'true' || process.env.LANGCHAIN_TRACING_V2 === 'true');
  return { on, project: process.env.LANGSMITH_PROJECT || 'default' };
}

// Runs a compiled graph with a known run id so the UI can show it.
export async function runGraph(graph, input, tags = []) {
  const runId = randomUUID();
  try {
    const out = await graph.invoke(input, { runId, runName: graph.name, tags, metadata: { app: 'packing-check' } });
    return { out, runId };
  } finally {
    try { await awaitAllCallbacks(); } catch {}
  }
}

export function send(res, code, obj) { res.status(code).json(obj); }

// Work that must not delay the reply (Kafka publish, ask logging). On Vercel this keeps the
// function alive until the promise settles; locally it just runs.
export function background(promise) {
  const p = Promise.resolve(promise).catch(e => console.error('background task failed', e.message));
  try { waitUntil(p); } catch {}
  return p;
}
