import { synthesis, narrate } from '../lib/speech.js';
import { speak } from '../lib/llm.js';
import { LANGS } from '../lib/askGraph.js';
import { body, send } from '../lib/http.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST only' });
  try {
    const b = await body(req);
    const text = String(b.text || '').slice(0, 1500);
    if (!text) return send(res, 400, { error: 'text required' });
    res.setHeader('Cache-Control','private, no-store');
    if(b.provider==='device-fallback'){
      if(!['hi','kn','en'].includes(b.lang))return send(res,400,{error:'Unsupported language'});
      if(b.lang==='hi'||b.lang==='kn'){
        try {
          const {indicVoice}=await import('../lib/indicVoice.js');
          const audio=await indicVoice(text,b.lang);
          res.setHeader('Content-Type','audio/wav');
          res.setHeader('X-TTS-Provider','indic-tiny-tts');
          return res.status(200).send(audio);
        } catch (err) {
          // Also works for local installations without the optional voice models.
          console.warn('Indic synthesis unavailable',err.code || err.name);
        }
      }
      const {replyVoice}=await import('../lib/replyVoice.js');
      const audio=await replyVoice(text,b.lang);
      res.setHeader('Content-Type','audio/wav');
      res.setHeader('X-TTS-Provider','espeak-ng');
      return res.status(200).send(audio);
    }
    if(synthesis && b.lang==='kn')return send(res,422,{error:'Use a device voice for Kannada'});
    const r = synthesis ? await narrate(text,b.lang) : await speak(text, LANGS[b.lang] || 'English', b.provider === 'gemini' ? 'gemini' : 'openai');
    res.setHeader('Content-Type', r.mime); res.setHeader('X-TTS-Provider', r.provider);
    res.status(200).send(r.audio);
  } catch (e) { console.error('Speech synthesis failed',e.name); send(res, 502, { error: 'text to speech failed' }); }
}
