import { transcribe, has } from '../lib/llm.js';
import { body, send } from '../lib/http.js';
import { recognition, parseClip, recognize } from '../lib/speech.js';

export const config={maxDuration:30};
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if (req.method !== 'POST') return send(res,405,{error:'POST only'});
  try {
    const {audio,mime,lang}=await body(req);
    if (mime==='audio/pcm') {
      if(!recognition) return send(res,503,{error:'Cloud dictation is disabled'});
      const bytes=parseClip(audio,lang);
      if(!bytes)return send(res,400,{error:'Use 0.25 to 15 seconds of mono 16 kHz PCM'});
      return send(res,200,await recognize(bytes,lang));
    }
    if (!has.openai() && !has.gemini())return send(res,503,{error:'Recording format unavailable'});
    if (!['en','hi','kn'].includes(lang) || typeof audio!=='string' || !audio || audio.length>3500000 ||
        !/^audio\/(webm|ogg|mp4|wav)(;|$)/.test(mime))return send(res,400,{error:'Unsupported recording'});
    send(res,200,await transcribe(audio,mime,lang));
  } catch (error) {
    console.error('Transcription failed',error.name);
    send(res,502,{error:'Speech recognition failed'});
  }
}
