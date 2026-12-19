// Each answer keeps its own language and replay audio for the life of its button.
(() => {
  let version=0,ctx,source,audio,url,controller,active;
  const recordings=new WeakMap();

  // Called from the Ask/Enter gesture before waiting for the RAG response.
  function unlock(lang){
    if(lang==='en')return;
    try {
      const Context=window.AudioContext||window.webkitAudioContext;
      if(!Context)return;
      if(!ctx || ctx.state==='closed')ctx=new Context();
      if(ctx.state!=='running')ctx.resume().catch(()=>{});
    } catch { /* HTML audio can still work on this browser. */ }
  }
  function stop(){
    version++;
    controller?.abort();
    controller=null;
    window.speechSynthesis?.cancel();
    source?.stop();
    audio?.pause();
    if(url)URL.revokeObjectURL(url);
    if(active)active.textContent='Read aloud';
    url=audio=source=active=null;
  }
  async function play(text,lang,button){
    stop();
    unlock(lang);
    const id=version;
    active=button;
    const done=()=>{if(id===version)stop();};
    const retry=()=>{if(id===version)button.textContent=navigator.onLine?'Retry audio':'Connect for audio';};
    const synth=window.speechSynthesis;
    const voices=synth?.getVoices()||[];
    const locale=lang+'-IN';
    const voice=voices.find(v=>v.lang===locale)||voices.find(v=>v.lang.toLowerCase().split(/[-_]/)[0]===lang);
    function device(onError){
      if(!voice)return onError();
      try {
        const u=new SpeechSynthesisUtterance(text);
        u.lang=voice.lang;u.voice=voice;
        u.onend=done;
        u.onerror=()=>{if(id===version)onError();};
        button.textContent='Read aloud';
        synth.speak(u);
      }catch {onError();}
    }
    async function recorded(){
      let entry=recordings.get(button);
      if(!entry || entry.lang!==lang || entry.text!==text){
        button.textContent='Preparing audio...';
        controller=new AbortController();
        const timeout=setTimeout(()=>{if(id===version)controller?.abort();},22000);
        try{
          const r=await fetch('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({text,lang,provider:'device-fallback'}),signal:controller.signal});
          if(!r.ok)throw Error('Speech unavailable');
          const blob=await r.blob();
          if(id!==version)return;
          if(blob.size<=44)throw Error('Empty speech');
          entry={lang,text,blob};
          recordings.set(button,entry);
        }catch{
          if(id===version){
            if(lang!=='en' && voice)device(retry);
            else retry();
          }
          return;
        }finally{clearTimeout(timeout);}
      }
      if(id!==version)return;
      button.textContent='Read aloud';
      if(lang!=='en' && ctx?.state==='running'){
        try {
          entry.buffer??=await ctx.decodeAudioData(await entry.blob.arrayBuffer());
          if(id!==version)return;
          if(ctx.state==='running'){
            source=ctx.createBufferSource();
            source.buffer=entry.buffer;
            source.connect(ctx.destination);
            source.onended=done;
            source.start();
            return;
          }
        } catch {if(id!==version)return;}
      }
      // On a blocked autoplay the next tap uses the cached blob synchronously.
      url=URL.createObjectURL(entry.blob);
      audio=new Audio(url);
      audio.onended=done;
      try {await audio.play();}
      catch(e){
        if(id!==version)return;
        if(e.name==='NotAllowedError')button.textContent='Tap to play';
        else {recordings.delete(button);retry();}
      }
    }
    // Mobile browsers sometimes list Hindi/Kannada voices but silently skip their scripts.
    if(lang==='en' && voice)return device(recorded);
    if(!navigator.onLine && !recordings.has(button))return device(retry);
    return recorded();
  }
  window.replyAudio={stop,play,unlock};
  window.addEventListener('pagehide',stop);
})();
