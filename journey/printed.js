import { readLabel } from '../ocr/reader.js';

let worker;
async function initialize() {
  const engine = await window.Tesseract.createWorker('eng',1,{
    workerPath:new URL('../vendor/worker.min.js',import.meta.url).href,
    corePath:new URL('../vendor/tess-core',import.meta.url).href,
    langPath:new URL('../vendor/lang',import.meta.url).href
  });
  await engine.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.+'});
  return engine;
}

// No expected label is passed to either recognizer. Every result is a draft.
export async function proposeLabel(file,cancelled=()=>false) {
  const started = performance.now();
  const draft = await readLabel(file).catch(()=>null);
  const selected = draft?.score >= 0.75;
  const attempts = [{provider:'trained',status:selected?'draft':'defer',ms:Math.round(performance.now()-started)}];
  if (selected) return {source:'trained',text:draft.text,attempts};
  if (cancelled()) return null;
  const fallbackStart = performance.now();
  let text;
  try {
    worker ||= initialize();
    const {data} = await (await worker).recognize(file);
    const raw = data.text.trim().toUpperCase();
    if (/^[A-Z0-9][A-Z0-9._+-]{1,31}$/.test(raw)) text = raw;
  } catch {
    worker = null;
  }
  attempts.push({provider:'tesseract',status:text?'draft':'unreadable',ms:Math.round(performance.now()-fallbackStart)});
  return {source:text?'tesseract':'escalation',text,attempts};
}
