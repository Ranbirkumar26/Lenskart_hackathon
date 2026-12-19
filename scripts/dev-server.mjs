// Local stand-in for Vercel: serves the static files and the /api functions on one port.
// Usage: node scripts/dev-server.mjs [port]   (env vars as on Vercel; without keys it runs in memory)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '../..');
const {rewrites} = JSON.parse(await readFile(join(root,'vercel.json'),'utf8'));
const port = Number(process.argv[2] || 3000);
const types = { '.mp3':'audio/mpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.gz': 'application/gzip', '.wasm': 'application/wasm' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  res.status = c => { res.statusCode = c; return res; };
  res.json = o => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  res.send = s => { res.end(s); return res; };
  try {
    if (url.pathname.startsWith('/api/')) {
      const rule = rewrites.find(r => r.source === url.pathname);
      if (rule) {
        const destination = new URL(rule.destination,url);
        url.pathname = destination.pathname;
        for (const [key,value] of destination.searchParams) url.searchParams.set(key,value);
      }
      const name = url.pathname.slice(5).replace(/[^a-z]/g, '');
      const mod = await import(join(root, 'api', name + '.js'));
      req.query = Object.fromEntries(url.searchParams);
      return await mod.default(req, res);
    }
    if (url.pathname === '/journey/') url.pathname += 'index.html';
    if (url.pathname.split('/').some(part => part.startsWith('.')) || url.pathname.startsWith('/node_modules/')) {
      res.statusCode = 404; return res.end();
    }
    const p = normalize(url.pathname === '/' ? '/index.html' : url.pathname);
    const buf = await readFile(join(root, p));
    res.setHeader('Content-Type', types[extname(p)] || 'application/octet-stream');
    res.end(buf);
  } catch (e) {
    if (!res.headersSent) { res.statusCode = e.code === 'ENOENT' ? 404 : 500; res.end(String(e.code || e.message)); }
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
