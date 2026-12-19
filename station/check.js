import { preferredRoute } from '../lib/providers.js';
import { checkGraph } from '../lib/checkGraph.js';
import { body, runGraph, tracing, send, background } from '../lib/http.js';
import { publish, checkEvent, TOPICS } from '../lib/events.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const b = await body(req);
    if (b.imageDataUrl && (!/^data:image\/(jpeg|png|webp);base64,/.test(b.imageDataUrl) || b.imageDataUrl.length > 3_500_000))
      return send(res, 400, { error: 'image must be a jpeg/png/webp data URL under ~2.5MB' });
    if (!b.imageDataUrl && !b.code && !b.clientText) return send(res, 400, { error: 'code, clientText or imageDataUrl required' });
    const input = {
      code: b.code ? String(b.code).slice(0, 64) : undefined, clientText: b.clientText ? String(b.clientText).slice(0, 500) : undefined,
      imageDataUrl: b.imageDataUrl, source: b.source || 'barcode', orderId: b.orderId || null, step: b.step || 'slip',
      provider: preferredRoute(b.provider), station: b.station || 'lab-1',
      packer: b.packer ? String(b.packer).slice(0, 40) : undefined, startedAt: Date.now(),
    };
    const { out, runId } = await runGraph(checkGraph, input, ['packing-check', input.source]);
    if (out.row) background(publish(TOPICS.checks, checkEvent(out.row, { trace_id: runId })));
    send(res, 200, {
      verdict: out.verdict, code: out.resolved, expected: out.expected, message: out.message, confidence: out.confidence,
      readBy: out.readBy, rawText: out.rawText, checkId: out.checkId, errors: out.errors,
      trace: tracing().on ? { runId, project: tracing().project } : null,
    });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'check failed', detail: String(e.message || e).slice(0, 200) });
  }
}
