import { transcribe } from '../lib/llm.js';
import { body, send } from '../lib/http.js';
const ISO = { en: 'en', hi: 'hi', kn: 'kn' };
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const b = await body(req);
    if (!b.audio || b.audio.length > 3_500_000) return send(res, 400, { error: 'audio (base64, < ~2.5MB) required' });
    const r = await transcribe(b.audio, String(b.mime || 'audio/webm'), ISO[b.lang]);
    send(res, 200, r);
  } catch (e) { console.error(e); send(res, 502, { error: 'speech to text failed' }); }
}
