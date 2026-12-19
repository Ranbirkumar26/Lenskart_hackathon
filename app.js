(function () {
  const $ = id => document.getElementById(id);
  const KNOWN = [...Object.keys(window.ORDERS), ...Object.keys(window.CATALOG)];
  const LS = 'packcheck.v1';

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/station-sw.js').then(() => navigator.serviceWorker.ready)
      .then(() => { $('stationCache').textContent = 'Saved on device · 3 voices'; })
      .catch(() => { $('stationCache').textContent = 'Offline files unavailable'; });
  } else $('stationCache').textContent = 'Use HTTPS for offline mode';

  // ---------- persisted settings + counters ----------
  const store = Object.assign(
    { checked: 0, caught: 0, provider: 'auto', forceOffline: false, costPerError: 1000, packer: 'P-01' },
    JSON.parse(localStorage.getItem(LS) || '{}')
  );
  const save = () => localStorage.setItem(LS, JSON.stringify(store));

  // ---------- state ----------
  let step = 'slip';        // slip | frame | lens | done
  let order = null, orderId = null;
  let failing = false;      // currently showing a blocked mismatch for this step
  let lastCode = '', lastAt = 0;
  let busy = false;

  // ---------- sound ----------
  let actx;
  function tone(freq, dur, type = 'sine', when = 0, vol = 0.25) {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = freq; g.gain.value = vol;
      o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + when;
      o.start(t); o.stop(t + dur);
    } catch (e) {}
  }
  const beep = () => { tone(1200, 0.08); navigator.vibrate && navigator.vibrate(40); };
  const passSound = () => { tone(880, 0.15, 'sine', 0); tone(1320, 0.25, 'sine', 0.15); navigator.vibrate && navigator.vibrate(120); };
  const failSound = () => { tone(140, 0.7, 'square', 0, 0.35); tone(110, 0.7, 'sawtooth', 0, 0.2); navigator.vibrate && navigator.vibrate([300, 100, 300, 100, 300]); };

  // ---------- UI helpers ----------
  function renderStats() {
    $('statChecked').textContent = store.checked;
    $('statCaught').textContent = store.caught;
    $('statSaved').textContent = '₹' + (store.caught * store.costPerError).toLocaleString('en-IN');
    $('costNote').textContent = `(at your estimate of ₹${Number(store.costPerError).toLocaleString('en-IN')} a mistake)`;
  }
  function renderPacker() { $('stationLine').textContent = `station lab-1 · packer ${store.packer || 'not set'} · mock orders`; }
  function setInstr(title, sub, tone = '', cue = 'retry') {
    window.instructions.say(cue);
    $('instrTitle').textContent = title;
    $('instrSub').textContent = sub || '';
    $('instruction').className = 'instruction ' + tone;
  }
  function renderSteps() {
    const order_ = ['slip', 'frame', 'lens'];
    document.querySelectorAll('#steps li').forEach(li => {
      const i = order_.indexOf(li.dataset.step), cur = order_.indexOf(step);
      li.className = step === 'done' || i < cur ? 'done' : i === cur ? (failing ? 'fail' : 'active') : '';
    });
  }
  function renderOrder(scanned = {}) {
    const card = $('orderCard');
    if (!order) { card.classList.add('hidden'); return; }
    const row = (label, code, got) => {
      const ok = got && got === code, bad = got && got !== code;
      return `<div class="line ${ok ? 'ok' : bad ? 'bad' : ''}">
        <span class="k">${label}</span><span class="v"><code>${code}</code><span>${window.CATALOG[code].name}</span></span>
        <span class="s">${ok ? 'OK' : bad ? 'Wrong' : 'To scan'}</span></div>`;
    };
    card.innerHTML = `<div class="head"><span class="job">${orderId}</span><span class="who">${order.customer}</span></div>
      ${row('Frame', order.frame, scanned.frame)}${row('Lens', order.lens, scanned.lens)}`;
    card.classList.remove('hidden');
  }
  let scanned = {};

  function overlay(kind, title, body, btnText, onBtn) {
    window.instructions.say(kind==='pass'?'pack':kind==='review'?'review':step==='frame'?'badFrame':'badLens');
    $('overlay').className = 'overlay ' + kind;
    $('ovIcon').textContent = kind === 'pass' ? 'Pass' : kind === 'review' ? 'Hold' : 'Stop';
    $('ovTitle').textContent = title;
    $('ovBody').innerHTML = body;
    $('ovBtn').textContent = btnText;
    $('ovBtn').onclick = () => { $('overlay').classList.add('hidden'); onBtn && onBtn(); };
  }
  const hideOverlay = () => $('overlay').classList.add('hidden');

  function prompt() {
    renderSteps(); renderOrder(scanned);
    if (step === 'slip') setInstr('Scan the order slip', 'Point the camera at the QR code on the slip.', '', 'slip');
    else if (step === 'frame') setInstr('Scan the frame tag', `${orderId} needs the ${window.CATALOG[order.frame].name.toLowerCase()} frame.`, '', 'frame');
    else if (step === 'lens') setInstr('Scan the lens packet', `${orderId} needs ${window.CATALOG[order.lens].name}.`, '', 'lens');
  }

  function reset() {
    step = 'slip'; order = null; orderId = null; failing = false; scanned = {};
    hideOverlay(); prompt();
  }

  // ---------- core logic ----------
  function kindOf(code) {
    if (window.ORDERS[code]) return 'slip';
    return window.CATALOG[code] ? window.CATALOG[code].kind : null;
  }
  const label = k => ({ slip: 'order slip', frame: 'frame tag', lens: 'lens packet' }[k]);

  function handleCode(code, source) {
    const kind = kindOf(code);
    if (!kind) { setInstr('Not in today\'s orders', `The label reads "${code}". Check you picked from the right tray.`, 'warn'); failSound(); return; }

    // A new slip always starts a new order (lets the packer move fast).
    if (kind === 'slip') {
      if (step === 'done' || step === 'slip' || code !== orderId) {
        beep(); hideOverlay();
        orderId = code; order = window.ORDERS[code]; step = 'frame'; failing = false; scanned = {};
        prompt(); flashSource(source); return;
      }
      return; // same slip rescanned mid-order: ignore
    }
    if (step === 'slip' || step === 'done') {
      setInstr('Slip first', `That was a ${label(kind)}. Every order starts with its slip.`, 'warn', 'slip'); failSound(); return;
    }
    if (kind !== step) {
      setInstr(`That's a ${label(kind)}`, `Scan the ${label(step)} for order ${orderId}.`, 'warn', step); failSound(); return;
    }

    const expected = order[step];
    scanned[step] = code;
    if (code !== expected) {
      if (!failing) { store.caught++; save(); renderStats(); }
      failing = true; failSound(); renderSteps(); renderOrder(scanned);
      const what = step === 'lens' ? 'lens' : 'frame';
      overlay('fail', `Wrong ${what} for ${orderId}`,
        `Needs <b>${window.CATALOG[expected].name}</b> <code>${expected}</code>.<br>
         You scanned <b>${window.CATALOG[code].name}</b> <code>${code}</code>.<br><br>
         Put it back in its tray, pick the right ${what}, then scan it.`,
        `Swapping it`, () => { setInstr(`Swap the ${what}`, `Scan ${expected} (${window.CATALOG[expected].name}) to clear this.`, 'fail', step); });
      return;
    }

    // correct item
    failing = false; flashSource(source);
    if (step === 'frame') { beep(); step = 'lens'; prompt(); return; }
    // lens correct -> order passes
    step = 'done'; store.checked++; save(); renderStats(); renderSteps(); renderOrder(scanned);
    passSound();
    setInstr('Pack it', 'Scan the next slip when you are ready.', 'pass', 'pack');
    const at = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    overlay('pass', `Pack ${orderId}`,
      `Frame and lens match the slip.${source && source !== 'barcode' ? `<br><small>Lens label read by ${source}.</small>` : ''}
       <br><small>Logged: packed by ${esc(store.packer || 'unknown')} at ${at}. Traceable by order id.</small>`,
      'Next order', reset);
  }

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function flashSource(source) {
    if (source && source !== 'barcode') {
      $('instrSub').textContent += `  ·  read by ${source}`;
    }
  }

  // Background log to the agent graph (server). Never blocks the packer; fine if offline.
  function logToServer(payload) {
    if (!navigator.onLine) return;
    fetch('/api/check', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, provider: store.provider, station: 'lab-1', packer: store.packer }) })
      .then(r => r.ok ? r.json() : null).then(j => { if (j && j.trace) lastTrace = j.trace; }).catch(() => {});
  }
  let lastTrace = null;

  function onRaw(raw, source = 'barcode', opts = {}) {
    const now = Date.now();
    const m = window.Match.matchCode(raw, KNOWN);
    const code = m ? m.code : raw.trim().toUpperCase();
    if (source === 'barcode' && code === lastCode && now - lastAt < 2500) return; // debounce
    lastCode = code; lastAt = now;
    if (opts.log !== false) logToServer({ code, source, orderId, step: step === 'done' ? 'slip' : step, clientText: opts.clientText });
    // While a result overlay is up, only a new slip (pass) or a rescan (fail) is meaningful.
    if (!$('overlay').classList.contains('hidden')) {
      if ($('overlay').classList.contains('fail')) hideOverlay();
      else if (kindOf(code) !== 'slip') return;
    }
    handleCode(code, source);
  }

  // ---------- camera / barcode ----------
  let qr;
  async function startCamera() {
    try {
      const F = window.Html5QrcodeSupportedFormats;
      qr = new Html5Qrcode('reader', {
        formatsToSupport: [F.QR_CODE, F.CODE_128, F.CODE_39, F.EAN_13, F.DATA_MATRIX],
        useBarCodeDetectorIfSupported: true, verbose: false,
      });
      await qr.start({ facingMode: 'environment' },
        { fps: 12, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } },
        text => onRaw(text, 'barcode'), () => {});
      prompt();
    } catch (e) {
      setInstr('No camera', 'Allow camera access for this site, or type codes in Settings.', 'warn', 'camera');
      console.error(e);
    }
  }

  // ---------- photo fallback: AI first, offline OCR second ----------
  function grabFrame() {
    const v = document.querySelector('#reader video');
    if (!v || !v.videoWidth) return null;
    const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
    return c;
  }

  let worker;
  async function readWithOCR(canvas) {
    if (!worker) {
      worker = await Tesseract.createWorker('eng', 1, {
        workerPath: 'vendor/worker.min.js', corePath: 'vendor/tess-core', langPath: 'vendor/lang',
      });
    }
    const { data } = await worker.recognize(canvas);
    return data.text || '';
  }

  async function checkPhotoOnServer(dataUrl) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 14000);
    try {
      const r = await fetch('/api/check', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctrl.signal,
        body: JSON.stringify({ imageDataUrl: dataUrl, source: 'photo', orderId, step: step === 'done' ? 'slip' : step, provider: store.provider, station: 'lab-1', packer: store.packer }),
      });
      if (!r.ok) throw new Error('check HTTP ' + r.status);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  function waitForSupervisor(res) {
    overlay('review', 'Waiting for a supervisor',
      `The AI read this label as <code>${res.code}</code>, but only with ${Math.round(res.confidence * 100)}% confidence. Keep the item in your hand until a supervisor confirms it.`,
      'Cancel and rescan', () => { clearInterval(poll); setInstr('Rescan the item', 'Try the barcode again, or take a closer photo.', 'warn'); });
    tone(660, 0.25, 'triangle'); tone(660, 0.25, 'triangle', 0.35);
    const poll = setInterval(async () => {
      try {
        const j = await (await fetch('/api/review?id=' + res.checkId)).json();
        if (j.review_status === 'approved') {
          clearInterval(poll); hideOverlay(); onRaw(res.code, `${res.readBy}, confirmed by supervisor`, { log: false });
        } else if (j.review_status === 'rejected') {
          clearInterval(poll); hideOverlay();
          setInstr('Supervisor said no', 'The AI misread this label. Find a readable label or scan the barcode.', 'fail'); failSound();
        }
      } catch (e) {}
    }, 2000);
  }

  async function photoFallback() {
    if (busy) return;
    if (step === 'done') { setInstr('Slip first', 'Scan the next order slip before reading a label.', 'warn', 'slip'); return; }
    const canvas = grabFrame();
    if (!canvas) { setInstr('Camera still starting', 'Give it a second, then try again.', 'warn'); return; }
    busy = true; $('busy').classList.remove('hidden');
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    let serverRes = null;
    if (!store.forceOffline && navigator.onLine) {
      $('busyText').textContent = `Reading the label with ${store.provider === 'openai' ? 'GPT' : store.provider === 'claude' ? 'Claude' : 'automatic fallback'}`;
      try { serverRes = await checkPhotoOnServer(dataUrl); } catch (e) { console.warn('server check failed', e); }
    }
    if (serverRes && serverRes.trace) lastTrace = serverRes.trace;
    if (serverRes && serverRes.code && serverRes.verdict !== 'unknown') {
      busy = false; $('busy').classList.add('hidden');
      if (serverRes.verdict === 'review') return waitForSupervisor(serverRes);
      return onRaw(serverRes.code, serverRes.readBy, { log: false });
    }
    // Failure handling: AI unavailable or unsure -> on-device OCR.
    $('busyText').textContent = 'No AI right now. Reading it on this phone';
    let text = '';
    try { text = await readWithOCR(canvas); } catch (e2) { console.error(e2); }
    busy = false; $('busy').classList.add('hidden');
    const m = window.Match.matchCode(text, KNOWN);
    if (!m) {
      setInstr("Can't read it", 'Hold the printed code flat and close enough to fill the box, then try again.', 'warn');
      failSound(); return;
    }
    onRaw(m.code, 'on-device OCR', { clientText: text });
  }

  // ---------- settings ----------
  const readers = {bedrock:'Claude via Bedrock',claude:'Claude API',openai:'GPT API'};
  async function loadReaders(){
    try {
      const response=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(6000)});
      if(!response.ok)return;
      const {vision}=await response.json();
      if(!Array.isArray(vision))return;
      const options=vision.filter(key=>Object.hasOwn(readers,key));
      const selected=$('provider').value || 'auto';
      $('provider').replaceChildren(new Option('Automatic','auto'),...options.map(key=>new Option(readers[key],key)));
      if(!options.includes(store.provider))store.provider='auto';
      $('provider').value=options.includes(selected) ? selected : store.provider;
    } catch { /* Automatic still falls back to device OCR. */ }
  }
  if (navigator.onLine) loadReaders();
  window.addEventListener('online',loadReaders);
  function openSettings() {
    $('provider').value = store.provider;
    if(!$('provider').value)$('provider').value='auto';
    $('forceOffline').checked = store.forceOffline;
    $('costPerError').value = store.costPerError; $('packer').value = store.packer || ''; $('settings').classList.remove('hidden');
  }
  $('settingsBtn').onclick = openSettings;
  $('closeSettings').onclick = () => {
    store.provider = $('provider').value; store.forceOffline = $('forceOffline').checked;
    store.costPerError = Math.max(0, Number($('costPerError').value) || 0);
    store.packer = $('packer').value.trim().slice(0, 40);
    save(); renderStats(); renderPacker(); $('settings').classList.add('hidden');
  };
  $('resetStats').onclick = () => { store.checked = 0; store.caught = 0; save(); renderStats(); };
  $('manualBtn').onclick = () => {
    const v = $('manualCode').value; if (!v) return;
    $('manualCode').value = ''; $('settings').classList.add('hidden'); onRaw(v, 'manual entry');
  };
  $('photoBtn').onclick = photoFallback;
  // A restart mid-order is logged, so a later trace can see the abandoned attempt.
  $('restartBtn').onclick = () => {
    if (orderId && (step === 'frame' || step === 'lens') && navigator.onLine) {
      fetch('/api/trace', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'restart', orderId, step, packer: store.packer, station: 'lab-1' }) }).catch(() => {});
    }
    reset();
  };
  // Unlock audio on first touch (iOS/Android need a user gesture).
  document.addEventListener('pointerdown', () => { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) {} }, { once: true });

  // test hook
  window.__packcheck = { onRaw, state: () => ({ step, orderId, failing, scanned, store, lastTrace }) };

  renderStats(); renderPacker(); prompt(); startCamera();
})();
