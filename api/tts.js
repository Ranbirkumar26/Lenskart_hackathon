import { speak } from '../lib/llm.js';
import { LANGS } from '../lib/askGraph.js';
import { body, send } from '../lib/http.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const b = await body(req);
    const text = String(b.text || '').slice(0, 1500);
    if (!text) return send(res, 400, { error: 'text required' });
    const r = await speak(text, LANGS[b.lang] || 'English', b.provider === 'gemini' ? 'gemini' : 'openai');
    res.setHeader('Content-Type', r.mime); res.setHeader('X-TTS-Provider', r.provider);
    res.status(200).send(r.audio);
  } catch (e) { console.error(e); send(res, 502, { error: 'text to speech failed' }); }
}
