// Only controls /journey/. Other stations and API responses are never cached.
const version = 'saathi-journey-v11';
const assets = [
  ...['player.js','player.css','timing.json','prompts.json','en.mp3','hi.mp3','kn.mp3'].map(f=>'../voice/'+f),
  '../ocr/reader.js','../ocr/weights.json','./telemetry.js','./printed.js','./architecture.html','./architecture.css','./architecture.js','./flow.js','./graph-snapshot.js',
  './index.html','./explore.html','./main.js','./scan.js','./order.js','./advice.js','./screen.css','./manifest.webmanifest','./icon.svg',
  '../data.js','../vendor/qrcode.js','../vendor/jsQR.js','../vendor/html5-qrcode.min.js','../vendor/tesseract.min.js',
  '../vendor/worker.min.js','../vendor/lang/eng.traineddata.gz',
  ...['','simd-','relaxedsimd-'].map(v => '../vendor/tess-core/tesseract-core-' + v + 'lstm.wasm.js'),
  '../vendor/fonts/barlow-latin-400-normal.woff2','../vendor/fonts/barlow-latin-600-normal.woff2',
  '../vendor/fonts/jetbrains-mono-latin-500-normal.woff2'
];
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(version);
  await cache.addAll(assets.map(path => new Request(new URL(path,self.location), {cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('saathi-journey-') && k !== version) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.href.split('?')[0] === self.registration.scope) url.pathname += 'index.html';
  e.respondWith(caches.open(version).then(async c => (await c.match(url.href,{ignoreSearch:true})) || fetch(e.request)));
});
