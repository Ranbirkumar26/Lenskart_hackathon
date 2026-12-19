// Staff help bot (RAG) as a LangGraph.js graph.
//   normalize, then retrieve, then generate, then grade (eval), then translate | refuse, then END
// Guardrail: answers only from retrieved SOPs + check log; a grader must confirm support, else it refuses.
import { StateGraph, Annotation, START, END } from '@langchain/langgraph';
import { generate, generateJson, embed, has } from './llm.js';
import { searchDocs, listChecks, docsMissingEmbeddings, setDocEmbedding, sb, NOT_LIVE } from './db.js';
import { elasticEnabled, ensureIndexes, searchSops } from './search.js';
import { plan } from './providers.js';
import { SOPS } from './sops.js';

export const LANGS = { en: 'English', hi: 'Hindi', kn: 'Kannada' };
const REFUSAL = {
  en: "I can't confirm that from the packing SOPs or the check log, so I won't guess. Please ask your supervisor.",
  hi: 'मैं पैकिंग SOP या चेक लॉग से इसकी पुष्टि नहीं कर सकता, इसलिए अंदाज़ा नहीं लगाऊँगा। कृपया अपने सुपरवाइज़र से पूछें।',
  kn: 'ಪ್ಯಾಕಿಂಗ್ SOP ಅಥವಾ ಚೆಕ್ ಲಾಗ್‌ನಿಂದ ಇದನ್ನು ಖಚಿತಪಡಿಸಲು ನನಗೆ ಸಾಧ್ಯವಿಲ್ಲ, ಹಾಗಾಗಿ ನಾನು ಊಹಿಸುವುದಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಸೂಪರ್‌ವೈಸರ್ ಅವರನ್ನು ಕೇಳಿ.',
};

const S = Annotation.Root({
  question: Annotation(), lang: Annotation(), provider: Annotation(),
  qEnglish: Annotation(), orderIds: Annotation(), wantsRecent: Annotation(),
  sources: Annotation(), draft: Annotation(), draftedBy: Annotation(), gradedBy: Annotation(), grounded: Annotation(), gradeNote: Annotation(),
  answer: Annotation(), citations: Annotation(), refused: Annotation(), backend: Annotation(),
});

async function normalize(s) {
  let q = s.question.trim();
  if (/[^\x00-\x7F]/.test(q)) {
    const r = await generate({ prompt: `Translate this question to English. Keep codes like ORD-1043 unchanged. Output only the translation.\n\n${q}` }, s.provider);
    q = r.text;
  }
  const ids = new Set();
  for (const m of q.matchAll(/ORD[\s-]?(\d{4})|\b(10\d{2})\b/gi)) ids.add('ORD-' + (m[1] || m[2]));
  const wantsRecent = /just|last|latest|recent|now|happen|today|why.*block|what.*wrong/i.test(q);
  return { qEnglish: q, orderIds: [...ids], wantsRecent };
}

function keywordSearch(q, k = 4) {
  const words = q.toLowerCase().match(/[a-z]{3,}/g) || [];
  return SOPS.map(d => {
    const t = (d.title + ' ' + d.content).toLowerCase();
    return { ...d, score: words.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0) };
  }).filter(d => d.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

// SOP search, in order: Elasticsearch (if switched on), Supabase hybrid search, local keyword search.
// The backend that answered is returned so it shows in the reply and the LangSmith trace.
async function retrieve(s) {
  let docs = [], backend = null, qEmb = null;
  const getEmb = async () => (qEmb ??= has.openai() ? (await embed([s.qEnglish]))[0] : null);
  if (elasticEnabled()) {
    try {
      await ensureIndexes(has.openai() ? embed : null);
      docs = await searchSops(s.qEnglish, await getEmb(), 4);
      if (docs.length) backend = 'elasticsearch';
    } catch (e) { console.error('elasticsearch search failed, trying supabase', e.message); }
  }
  if (!docs.length && sb) {
    try {
      // Lazily embed SOPs the first time (keeps setup to zero steps).
      if (has.openai()) {
        const missing = await docsMissingEmbeddings();
        if (missing.length) {
          const embs = await embed(missing.map(d => `${d.title}\n${d.content}`));
          await Promise.all(missing.map((d, i) => setDocEmbedding(d.id, embs[i])));
        }
      }
      docs = await searchDocs(await getEmb(), s.qEnglish, 4);
      if (docs.length) backend = 'supabase';
    } catch (e) { console.error('hybrid search failed, using keyword fallback', e.message); }
  }
  if (!docs.length) { docs = keywordSearch(s.qEnglish); backend = 'keyword'; }

  let checks = [];
  try {
    if (s.orderIds.length) checks = await listChecks({ orderIds: s.orderIds, limit: 10, excludeStations: NOT_LIVE });
    else if (s.wantsRecent) checks = await listChecks({ limit: 6, excludeStations: NOT_LIVE });
  } catch (e) { console.error('check log read failed', e.message); }

  const sources = [
    ...docs.map((d, i) => ({ id: `S${i + 1}`, kind: 'sop', ref: d.source, text: `${d.title}: ${d.content}` })),
    ...checks.map((c, i) => ({ id: `C${i + 1}`, kind: 'check', ref: `check #${c.id}`,
      text: `${new Date(c.created_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })} station ${c.station}, order ${c.order_id}, step ${c.step}, scanned ${c.scanned_code}, expected ${c.expected_code || '-'}, read by ${c.source}, verdict ${c.verdict}${c.review_status ? ` (review ${c.review_status})` : ''}. ${c.message || ''}` })),
  ];
  return { sources, backend };
}

async function draft(s) {
  if (!s.sources.length) return { draft: { answer: 'INSUFFICIENT', citations: [] } };
  const ctx = s.sources.map(x => `[${x.id}] ${x.text}`).join('\n');
  const { data, provider } = await generateJson({
    system: 'You help eyewear packing staff. Answer ONLY from the sources. Keep it to 2-3 short sentences a packer can act on. ' +
      'Cite source ids in "citations". If the sources do not contain the answer, set answer to "INSUFFICIENT". Never invent order details.',
    prompt: `Sources:\n${ctx}\n\nQuestion: ${s.qEnglish}\n\nReturn JSON: {"answer": string, "citations": [source ids]}`,
  }, s.provider);
  return { draft: data, draftedBy:provider };
}

async function grade(s) {
  if (!s.draft?.answer || /INSUFFICIENT/i.test(s.draft.answer) || !Array.isArray(s.draft.citations) || !s.draft.citations.some(id=>s.sources.some(x=>x.id===id))) return { grounded: false, gradeNote: 'no answer in sources' };
  const ctx = s.sources.map(x => `[${x.id}] ${x.text}`).join('\n');
  const claude = ['bedrock','claude'];
  const alternate = plan().find(p => p !== 'local' && claude.includes(p) !== claude.includes(s.draftedBy));
  const { data, provider } = await generateJson({
    system: 'You are a strict fact-checker. Decide if EVERY claim in the answer is directly supported by the sources. Be strict about numbers, codes and order ids.',
    prompt: `Sources:\n${ctx}\n\nAnswer:\n${s.draft.answer}\n\nReturn JSON: {"supported": true|false, "unsupported_claims": [strings]}`,
  }, alternate || s.provider);
  return { gradedBy:provider, grounded: data.supported === true, gradeNote: Array.isArray(data.unsupported_claims) ? data.unsupported_claims.join('; ') : '' };
}

async function translate(s) {
  const cites = (s.draft.citations || []).map(id => s.sources.find(x => x.id === id)).filter(Boolean).map(x => ({ id: x.id, ref: x.ref, kind: x.kind }));
  if (s.lang === 'en' || !LANGS[s.lang]) return { answer: s.draft.answer, citations: cites, refused: false };
  const r = await generate({
    prompt: `Translate to simple spoken ${LANGS[s.lang]} for store staff. Keep codes like ORD-1043 and LNS-PRG-200 unchanged. Output only the translation.\n\n${s.draft.answer}`,
  }, s.provider);
  return { answer: r.text, citations: cites, refused: false };
}

const refuse = s => ({ answer: REFUSAL[s.lang] || REFUSAL.en, citations: [], refused: true });

export const askGraph = new StateGraph(S)
  .addNode('normalize', normalize)
  .addNode('retrieve', retrieve)
  .addNode('generate_answer', draft)
  .addNode('grade_answer', grade)
  .addNode('translate', translate)
  .addNode('refuse', refuse)
  .addEdge(START, 'normalize')
  .addEdge('normalize', 'retrieve')
  .addEdge('retrieve', 'generate_answer')
  .addEdge('generate_answer', 'grade_answer')
  .addConditionalEdges('grade_answer', s => (s.grounded ? 'translate' : 'refuse'), ['translate', 'refuse'])
  .addEdge('translate', END)
  .addEdge('refuse', END)
  .compile();
askGraph.name = 'staff_help_bot';
