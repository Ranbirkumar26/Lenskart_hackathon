import { evidence } from '../journey/questions.js';
import { preferredRoute } from '../lib/providers.js';
import { askGraph, LANGS } from '../lib/askGraph.js';
import { body, runGraph, tracing, send, background } from '../lib/http.js';
import { insertAsk } from '../lib/db.js';
import { publish, TOPICS } from '../lib/events.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const b = await body(req);
    const question = String(b.question || '').trim().slice(0, 500);
    if (!question) return send(res, 400, { error: 'question required' });
    const lang = Object.hasOwn(LANGS,b.lang) ? b.lang : 'en';
    const provider = preferredRoute(b.provider);
    let shipment;
    try { shipment=evidence(b.shipment); }
    catch { return send(res,400,{error:'Invalid demo shipment'}); }
    const t0 = Date.now();
    const { out, runId } = await runGraph(askGraph, { question, lang, provider, shipment }, ['help-bot', lang]);
    // Logged for the drift dashboard (refusals and grounding by language). Never delays the answer.
    const ask = { question_en: String(out.qEnglish || question).slice(0, 500), lang, refused: !!out.refused, grounded: !!out.grounded,
      backend: out.backend || null, provider:out.draftedBy || provider, latency_ms: Date.now() - t0, run_id: runId };
    background(insertAsk(ask).then(row => publish(TOPICS.asks, { type: 'ask', id: row.id, created_at: row.created_at, station: row.station, ...ask })));
    send(res, 200, {
      answer: out.answer, lang, refused: out.refused, citations: out.citations, questionEnglish: out.qEnglish,
      models: { draft:out.draftedBy || null, grade:out.gradedBy || null },
      grounding: { grounded: !!out.grounded, note: out.gradeNote || '' }, searchedWith: out.backend || null,
      trace: tracing().on ? { runId, project: tracing().project } : null,
    });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'ask failed', detail: String(e.message || e).slice(0, 200) });
  }
}
