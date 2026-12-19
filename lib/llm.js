// Thin provider wrappers (OpenAI + Gemini) with timeouts, fallback and LangSmith tracing.
import { traceable } from 'langsmith/traceable';

const OPENAI_MODEL = () => process.env.OPENAI_MODEL || 'gpt-6-luna';
const GEMINI_MODEL = () => process.env.GEMINI_MODEL || 'gemini-flash-latest';
export const has = { openai: () => !!process.env.OPENAI_API_KEY, gemini: () => !!process.env.GEMINI_API_KEY };

async function fetchJson(url, opt, ms = 12000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { ...opt, signal: ctrl.signal });
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch { j = { raw: text.slice(0, 300) }; }
    if (!r.ok) throw new Error(`${new URL(url).host} ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
    return j;
  } finally { clearTimeout(t); }
}

// ---------- text / vision generation ----------
async function openaiGenerate({ system, prompt, imageDataUrl, json, maxTokens = 600 }) {
  const content = [{ type: 'input_text', text: prompt }];
  if (imageDataUrl) content.push({ type: 'input_image', image_url: imageDataUrl, detail: 'high' });
  const body = {
    model: OPENAI_MODEL(), reasoning: { effort: 'none' }, max_output_tokens: maxTokens,
    input: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }],
  };
  if (json) body.text = { format: { type: 'json_object' } };
  const j = await fetchJson('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify(body),
  });
  if (j.output_text) return j.output_text;
  return (j.output || []).flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('');
}

async function geminiGenerate({ system, prompt, imageDataUrl, json, maxTokens = 2048 }) {
  const parts = [{ text: prompt }];
  if (imageDataUrl) {
    const [, mime, b64] = imageDataUrl.match(/^data:(.+?);base64,(.*)$/) || [];
    parts.push({ inline_data: { mime_type: mime, data: b64 } });
  }
  const body = { contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: maxTokens, temperature: 0 } };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (json) body.generationConfig.responseMimeType = 'application/json';
  const j = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL()}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify(body),
  });
  return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
}

// Tries the preferred provider, then the other one. Returns { text, provider }.
export const generate = traceable(async function generate(opts, preferred = 'openai') {
  const order = preferred === 'gemini' ? ['gemini', 'openai'] : ['openai', 'gemini'];
  const errors = [];
  for (const p of order) {
    if (!has[p]()) { errors.push(`${p}: no key`); continue; }
    try {
      const text = p === 'openai' ? await openaiGenerate(opts) : await geminiGenerate(opts);
      return { text: text.trim(), provider: p, model: p === 'openai' ? OPENAI_MODEL() : GEMINI_MODEL() };
    } catch (e) { errors.push(`${p}: ${e.message}`); }
  }
  throw new Error('All providers failed: ' + errors.join(' | '));
}, { name: 'llm.generate', run_type: 'llm' });

export async function generateJson(opts, preferred) {
  const r = await generate({ ...opts, json: true }, preferred);
  const m = r.text.match(/\{[\s\S]*\}/);
  return { data: JSON.parse(m ? m[0] : r.text), provider: r.provider };
}

// ---------- embeddings (OpenAI only, 1536 dims to match pgvector column) ----------
export const embed = traceable(async function embed(texts) {
  if (!has.openai()) return null;
  const j = await fetchJson('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    body: JSON.stringify({ model: 'text-embedding-3-small', input: texts }),
  });
  return j.data.map(d => d.embedding);
}, { name: 'embed', run_type: 'embedding' });

// ---------- speech to text ----------
export const transcribe = traceable(async function transcribe(b64, mime, lang) {
  const errors = [];
  if (has.openai()) {
    try {
      const fd = new FormData();
      const ext = (mime.split('/')[1] || 'webm').split(';')[0];
      fd.append('file', new Blob([Buffer.from(b64, 'base64')], { type: mime }), `speech.${ext}`);
      fd.append('model', process.env.OPENAI_STT_MODEL || 'gpt-transcribe');
      if (lang) fd.append('language', lang);
      const j = await fetchJson('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST', headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, body: fd,
      }, 20000);
      return { text: j.text || '', provider: 'openai' };
    } catch (e) { errors.push('openai: ' + e.message); }
  }
  if (has.gemini()) {
    try {
      const text = await geminiGenerate({
        prompt: 'Transcribe this speech exactly, in the language and script it is spoken in. Output only the transcript.',
        imageDataUrl: `data:${mime.split(';')[0]};base64,${b64}`,
      });
      return { text: text.trim(), provider: 'gemini' };
    } catch (e) { errors.push('gemini: ' + e.message); }
  }
  throw new Error('STT failed: ' + errors.join(' | '));
}, { name: 'speech_to_text', run_type: 'tool' });

// ---------- text to speech ----------
function pcmToWav(pcm, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export const speak = traceable(async function speak(text, langName, preferred = 'openai') {
  const order = preferred === 'gemini' ? ['gemini', 'openai'] : ['openai', 'gemini'];
  const errors = [];
  for (const p of order) {
    if (!has[p]()) continue;
    try {
      if (p === 'openai') {
        const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
        const r = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST', signal: ctrl.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
          body: JSON.stringify({
            model: process.env.OPENAI_TTS_MODEL || 'gpt-4o-mini-tts', voice: 'coral', input: text.slice(0, 4000),
            instructions: `Speak clearly and warmly in ${langName}, like a helpful store supervisor.`,
          }),
        }).finally(() => clearTimeout(t));
        if (!r.ok) throw new Error('openai tts ' + r.status);
        return { audio: Buffer.from(await r.arrayBuffer()), mime: 'audio/mpeg', provider: 'openai' };
      }
      const model = process.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts';
      const j = await fetchJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: `Say clearly in ${langName}: ${text}` }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } } },
        }),
      }, 20000);
      const b64 = j.candidates?.[0]?.content?.parts?.find(x => x.inlineData)?.inlineData?.data;
      if (!b64) throw new Error('gemini tts: no audio');
      return { audio: pcmToWav(Buffer.from(b64, 'base64')), mime: 'audio/wav', provider: 'gemini' };
    } catch (e) { errors.push(`${p}: ${e.message}`); }
  }
  throw new Error('TTS failed: ' + errors.join(' | '));
}, { name: 'text_to_speech', run_type: 'tool' });
