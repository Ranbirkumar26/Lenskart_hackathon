// Bind each dynamic answer to its own output language, including replays.
(() => {
  let version=0, audio, url, retryButton;
  function stop(){
    version++;
    window.speechSynthesis?.cancel();
    audio?.pause();
    if(url) URL.revokeObjectURL(url);
    url=audio=retryButton=null;
  }
  async function play(text,lang,button){
    // Some phones require a fresh tap after the network request. Replay the
    // prepared audio immediately inside that gesture instead of fetching again.
    if(button===retryButton && audio){
      try {await audio.play();button.textContent='Read aloud';}
      catch {stop();button.textContent='Audio unavailable';}
      return;
    }
    stop();
    const id=version;
    button.textContent='Read aloud';
    const synth=window.speechSynthesis;
    const voices=synth?.getVoices() || [];
    const locale=lang+'-IN';
    const voice=voices.find(v=>v.lang===locale) || voices.find(v=>v.lang.toLowerCase().split(/[-_]/)[0]===lang);
    async function fallback(){
      if(id!==version)return;
      try{
        const r=await fetch('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({text,lang,provider:'device-fallback'})});
        if(!r.ok)throw Error();
        const blob=await r.blob();
        if(id!==version)return;
        url=URL.createObjectURL(blob);
        audio=new Audio(url);
        audio.onended=()=>{if(id===version)stop();};
        await audio.play();
      }catch{
        if(id!==version)return;
        if(audio){retryButton=button;button.textContent='Tap to play';}
        else button.textContent=navigator.onLine?'Retry audio':'Connect for audio';
      }
    }
    if(!voice)return fallback();
    const u=new SpeechSynthesisUtterance(text);
    u.lang=locale;u.voice=voice;
    u.onerror=e=>{if(!['canceled','interrupted'].includes(e.error))fallback();};
    synth.speak(u);
  }
  window.replyAudio={stop,play};
  window.addEventListener('pagehide',stop);
})();
