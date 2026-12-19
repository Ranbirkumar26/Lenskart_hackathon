// Fixed action cues. Never turn arbitrary label content into a release instruction.
(() => {
  const hosts = [...document.querySelectorAll('[data-instructions]')];
  const langs = ['en','hi','kn'];
  let lang = localStorage.getItem('packcheck.lang');
  if (!langs.includes(lang)) lang='en';
  let auto = localStorage.getItem('packcheck.autoVoice')==='1';
  let current, ctx, playing, timer, revision=0;
  const buffers = new Map();
  const get = async path => {
    const response = await fetch('/voice/'+path);
    if (!response.ok) throw Error('Voice file unavailable');
    return response;
  };
  let pending;
  function metadata() {
    pending ||= Promise.all(['prompts.json','timing.json'].map(file=>get(file).then(r=>r.json())))
      .catch(()=>{pending=null;return null;});
    return pending;
  }
  function status(text) {
    hosts.forEach(el=>el.querySelector('output').textContent=text);
  }
  function stop() {
    clearTimeout(timer);
    revision++;
    if (playing) playing.stop();
    playing=null;
    window.speechSynthesis?.cancel();
  }
  function caption() {
    metadata().then(data=>hosts.forEach(el=>{
      const line=el.querySelector('small');
      line.lang=lang;
      line.textContent=data?.[0][current]?.[langs.indexOf(lang)] || '';
      line.hidden=lang==='en' || !line.textContent;
    }));
  }
  function unlock() {
    const Context=window.AudioContext || window.webkitAudioContext;
    if (Context) {
      ctx ||= new Context();
      if(['suspended','interrupted'].includes(ctx.state)) return ctx.resume().catch(()=>{});
    }
  }
  async function play() {
    stop();
    const id=revision, key=current, voice=lang;
    if(!key)return;
    status('');
    try {
      const resume=unlock();
      const data=await metadata();
      if (id!==revision)return;
      const [start,duration]=data[1][voice][key];
      if (!buffers.has(voice)) {
        buffers.set(voice,get(voice+'.mp3').then(r=>r.arrayBuffer()).then(b=>ctx.decodeAudioData(b)));
      }
      const buffer=await buffers.get(voice);
      if(resume && ctx.state!=='running'){
        await Promise.race([resume,new Promise(resolve=>setTimeout(resolve,500))]);
      }
      if(id!==revision)return;
      if(ctx.state!=='running') {status('Tap Listen to enable audio.');return;}
      const source=ctx.createBufferSource();
      source.buffer=buffer;
      source.connect(ctx.destination);
      source.onended=()=>{if(source===playing)playing=null;};
      playing=source;
      source.start(0,start,duration);
    } catch {
      buffers.delete(voice);
      if (id===revision)status('Audio unavailable. Check the instruction on screen.');
    }
  }
  function update() {
    hosts.forEach(el=>{
      el.querySelector('select').value=lang;
      el.querySelector('input').checked=auto;
    });
    caption();
  }
  function language(next) {
    if(!langs.includes(next))return;
    stop();
    if(next!==lang)buffers.clear();
    lang=next;
    localStorage.setItem('packcheck.lang',lang);
    update();
    if(auto)play();
  }
  for (const el of hosts) {
    el.classList.add('cue');
    el.innerHTML='<select aria-label="Spoken instructions"><option value="en">English</option><option value="hi">हिन्दी</option><option value="kn">ಕನ್ನಡ</option></select>'+
      '<button type="button">Listen</button><label><input type="checkbox"> Auto after scan</label><small hidden></small><output aria-live="polite"></output>';
    el.querySelector('select').onchange=e=>language(e.target.value);
    el.querySelector('input').onchange=e=>{
      auto=e.target.checked;
      localStorage.setItem('packcheck.autoVoice',auto?'1':'0');
      update();
      if(auto)play(); else {stop();status('');}
    };
    el.querySelector('button').onclick=play;
  }
  // Unlock the audio context on a trusted gesture after a reload.
  for(const event of ['click','keydown','touchend']){
    document.addEventListener(event,()=>{
      if(auto && ctx?.state!=='running')unlock();
    },true);
  }
  window.addEventListener('storage',e=>{
    if(e.key==='packcheck.lang' && langs.includes(e.newValue) && lang!==e.newValue){
      stop();
      buffers.clear();
      lang=e.newValue;
      update();
    }
  });
  update();
  window.instructions={
    say(key) {
      stop();status('');
      current=key;caption();
      if(auto)timer=setTimeout(play,140);
    },language,stop
  };
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
})();
