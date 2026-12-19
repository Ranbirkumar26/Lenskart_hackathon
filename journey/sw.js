// Only cache the static files listed for this scope. Never cache API traffic.
const station = self.registration.scope === self.location.origin + '/';
const prefix = station ? 'saathi-station-' : 'saathi-journey-';
const version = prefix + 'v20';
const stationAssets = [
  '/index.html','/app.js','/match.js','/style.css',
  ...['barlow-condensed-latin-600','barlow-condensed-latin-700','barlow-condensed-latin-800',
      'barlow-latin-500','jetbrains-mono-latin-700'].map(font=>'/vendor/fonts/'+font+'-normal.woff2')
];
const journeyAssets = [
  '/ocr/reader.js','/ocr/weights.json','/vendor/qrcode.js','/vendor/jsQR.js',
  ...['telemetry.js','printed.js','architecture.html','architecture.css','architecture.js','flow.js',
      'graph-snapshot.js','index.html','explore.html','main.js','scan.js','order.js','advice.js','questions.js',
      'screen.css','manifest.webmanifest','icon.svg'].map(f=>'/journey/'+f)
];
const assets = [
  ...(station ? stationAssets : journeyAssets),
  ...['player.js','reply.js','player.css','timing.json','prompts.json','en.mp3','hi.mp3','kn.mp3'].map(f=>'/voice/'+f),
  '/palette.css','/data.js','/vendor/html5-qrcode.min.js','/vendor/tesseract.min.js',
  '/vendor/worker.min.js','/vendor/lang/eng.traineddata.gz',
  ...['','simd-','relaxedsimd-'].map(v => '/vendor/tess-core/tesseract-core-' + v + 'lstm.wasm.js'),
  '/vendor/fonts/barlow-latin-400-normal.woff2','/vendor/fonts/barlow-latin-600-normal.woff2',
  '/vendor/fonts/jetbrains-mono-latin-500-normal.woff2'
];
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(version);
  await cache.addAll(assets.map(path => new Request(new URL(path,self.location), {cache:'reload'})));
  // Let open tabs finish with the same timing map and audio they started with.
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith(prefix) && k !== version) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.origin + url.pathname === self.registration.scope) url.pathname += 'index.html';
  if (!assets.includes(url.pathname)) return;
  e.respondWith(caches.open(version).then(async c => (await c.match(url.pathname)) || fetch(e.request)));
});
