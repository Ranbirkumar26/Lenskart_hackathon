// Test helper: fakes the OpenAI API so the graphs run without keys.
// Usage: OPENAI_API_KEY=mock node --import ./scripts/mock-ai.mjs scripts/dev-server.mjs
const realFetch = globalThis.fetch;
const vec = text => {
  // Hashed bag of words, normalised, 1536 dims: similar text gives similar vectors.
  const v = new Array(1536).fill(0);
  for (const w of String(text).toLowerCase().match(/[a-z]{3,}/g) || []) {
    let h = 0; for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 1536] += 1;
  }
  const n = Math.hypot(...v) || 1; return v.map(x => x / n);
};
const reply = obj => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, opt = {}) => {
  const u = String(url);
  if (!u.startsWith('https://api.openai.com/')) return realFetch(url, opt);
  const b = JSON.parse(opt.body || '{}');
  if (u.endsWith('/embeddings')) return reply({ data: b.input.map(t => ({ embedding: vec(t) })) });
  const text = JSON.stringify(b.input);
  let out;
  if (text.includes('input_image')) out = 'LNS-AR-075';
  else if (text.includes('strict fact-checker')) out = '{"supported": true, "unsupported_claims": []}';
  else if (text.includes('Return JSON: {\\"answer\\"')) {
    const m = text.match(/\[(S\d)\] ([^:]+):/);
    out = m ? JSON.stringify({ answer: `Mock answer from ${m[2]}.`, citations: [m[1]] }) : '{"answer":"INSUFFICIENT","citations":[]}';
  } else out = 'mock translation';
  return reply({ output_text: out });
};
