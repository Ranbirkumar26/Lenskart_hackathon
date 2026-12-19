"""Verify decoded speech and the cue actually started after each scan in Chromium."""
import os
import shutil
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

url = os.getenv("DEMO_URL", "http://localhost:3000/journey/index.html")
base = urlsplit(url)._replace(path='/', query='', fragment='').geturl()
# Capture actual playback, including the decoded track identity. A successful start
# alone would not detect sample misalignment, silence or digital clipping.
probe = """window.starts=[];
const decode=AudioContext.prototype.decodeAudioData;
const fetchBuffer = Response.prototype.arrayBuffer;
const files = new WeakMap(), tracks = new WeakMap();
Response.prototype.arrayBuffer=async function(){
  const bytes=await fetchBuffer.call(this);
  files.set(bytes,new URL(this.url).pathname);
  return bytes;
};
AudioContext.prototype.decodeAudioData=async function(bytes){
  const buffer=await decode.call(this,bytes);
  tracks.set(buffer,files.get(bytes));
  return buffer;
};
const start=AudioBufferSourceNode.prototype.start;
AudioBufferSourceNode.prototype.start=function(t,offset,duration){
  start.call(this,t,offset,duration);
  starts.push([tracks.get(this.buffer),offset,duration,this.context.state]);
};"""


def played(page, lang, key):
    page.wait_for_function("""([path,offset,length])=>{
        const s=starts.at(-1);
        return s && s[0]===path && s[1]===offset && s[2]===length && s[3]==='running';
    }""", arg=[f'/voice/{lang}.mp3', *times[lang][key]], timeout=15000)
    cue = page.locator('.cue:visible small').last
    expect(cue).to_have_text(prompts[key][['en','hi','kn'].index(lang)])
    expect(cue).to_have_attribute('lang',lang)


with sync_playwright() as playwright:
    b = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    page = b.new_page(viewport={"width":360,"height":780})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(probe)
    page.goto(url)
    expect(page.locator("#connection")).to_contain_text('Saved on device',timeout=80000)
    page.context.set_offline(True)
    page.reload()
    times, prompts = page.evaluate("""async()=>Promise.all(['timing','prompts'].map(
        name=>fetch('/voice/'+name+'.json').then(r=>r.json())))""")
    failures = page.evaluate("""async times=>{
      const issues=[];
      const decoder=new OfflineAudioContext(1,1,22050);
      for(const [lang,segments] of Object.entries(times)){
        const bytes=await (await fetch('/voice/'+lang+'.mp3')).arrayBuffer();
        const buffer=await decoder.decodeAudioData(bytes);
        const samples=buffer.getChannelData(0);
        for(const [key,[offset,duration]] of Object.entries(segments)){
          const first=Math.round(offset*buffer.sampleRate), last=Math.round((offset+duration)*buffer.sampleRate);
          let energy=0,clipped=0;
          for(let i=first;i<last;i++){
            energy+=samples[i]**2;
            if(Math.abs(samples[i])>=0.99)clipped++;
          }
          const rms=Math.sqrt(energy/(last-first));
          if(!(rms>0.02 && rms<0.25) || clipped/(last-first)>0.001)issues.push([lang,key,rms,clipped]);
        }
      }
      return issues;
    }""",arg=times)
    assert not failures, failures
    print('Offline audio levels and clipping passed for',sum(map(len,times.values())),'cues')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.click('.cue button')
    played(page,'en','order')
    page.check('.cue input')
    for lang in ['hi','kn']:
        page.select_option('.cue select',lang)
        played(page,lang,'order')
        order = page.input_value('[name=id]')
        page.click('#create button')
        played(page,lang,'labels')
        images=page.locator('.qr svg')
        frame=images.nth(1).screenshot()
        page.click('#begin')
        played(page,lang,'frame')
        with page.expect_file_chooser() as upload:
            page.click('#upload')
        upload.value.set_files({'name':'frame.png','mimeType':'image/png','buffer':frame})
        played(page,lang,'left')
        for code,key in [('L-125','right'),('R-350','badRight'),('R-250','dispatch')]:
            page.fill('#raw',code)
            page.press('#raw','Enter')
            played(page,lang,key)
        page.click('nav a[href="#store"]')
        played(page,lang,'receive')
        page.click('#local')
        played(page,lang,'pickup')
        for code,key in [('WRONG','held'),(order,'complete')]:
            page.fill('#raw',code)
            page.press('#raw','Enter')
            played(page,lang,key)
        page.click('#next')
        print(lang,'offline QR, lens correction, dispatch and pickup passed')
        page.click('nav a[href="#order"]')
        played(page,lang,'order')
    page.reload()
    expect(page.locator('.cue select')).to_have_value('kn')
    expect(page.locator('.cue input')).to_be_checked()
    page.context.set_offline(False)
    page.goto(base)
    expect(page.locator('#instrTitle')).to_have_text('No camera')
    for lang in ['hi','kn']:
        page.select_option('.cue:visible select',lang)
        for code,key in [('ORD-1042','frame'),('FRM-E14567-BLK','lens'),
                         ('LNS-BLU-175','badLens'),('LNS-BLU-125','pack')]:
            page.click('#settingsBtn')
            page.fill('#manualCode',code)
            page.click('#manualBtn')
            played(page,lang,key)
            if key in ('badLens','pack'):
                page.click('#ovBtn')
        print(lang,'packing station scan, hold and pass passed')
    assert not errors, errors
