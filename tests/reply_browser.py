"""Phone-sized regression test with silent device voices. Run npm run voices first."""
import base64
import os
import shutil
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = os.getenv('DEMO_URL', 'http://localhost:3793')
live = os.getenv('LIVE_ASK') == '1'
samples = [
    ('hi', 'sabse pehle kya scan karna chahiye', 'पहले ऑर्डर स्लिप क्यू आर को स्कैन करें।', 'SOP-01'),
    ('kn', 'kempu screen bandre enu madbeku', 'ಸರಿಯಾದ ವಸ್ತುವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.', 'SOP-02')
]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'),
                                 args=['--autoplay-policy=user-gesture-required'])
    page = browser.new_page(viewport={'width': 390, 'height': 844}, has_touch=True)
    errors, requests = [], []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.on('request', lambda r: requests.append(r.url) if '/api/tts' in r.url else None)
    page.add_init_script("""
        window.started = []
        window.deviceCalls = 0
        speechSynthesis.getVoices = () => [{lang:'hi-IN'},{lang:'kn-IN'},{lang:'en-IN'}]
        speechSynthesis.speak = () => deviceCalls++
        const start = AudioBufferSourceNode.prototype.start
        AudioBufferSourceNode.prototype.start = function(...args) {
          start.apply(this,args)
          const data = this.buffer.getChannelData(0)
          const energy = data.reduce((s,x)=>s+x*x,0)/data.length
          started.push([this.context.state,this.buffer.duration,Math.sqrt(energy)])
        }
    """)
    if os.getenv('AUDIO_OUT'):
        # Chromium can return an empty response.body() after consuming a blob.
        # Save the exact bytes that the player received instead.
        page.add_init_script("""
            const toBlob = Response.prototype.blob
            Response.prototype.blob = async function() {
              const blob = await toBlob.call(this)
              if (this.url.endsWith('/api/tts')) window.spokenAudio = blob
              return blob
            }
        """)
    if not live:
        page.route('**/api/ask', lambda r: r.fulfill(json={
            'answer': current[2], 'citations':[{'ref':current[3]}]}))
    page.goto(base+'/help.html')
    for i, current in enumerate(samples):
        lang, question, _, ref = current
        page.tap('[data-l='+lang+']')
        page.fill('#q',question)
        with page.expect_response('**/api/tts', timeout=50000) as event:
            page.tap('#send')
        r=event.value
        body=r.request.post_data_json
        print(lang, r.status, r.headers.get('x-tts-provider'), body['text'],flush=True)
        assert r.ok and r.headers.get('x-tts-provider')=='indic-tiny-tts'
        assert body['lang']==lang
        page.wait_for_function('started.length === '+str(i+1),timeout=25000)
        if os.getenv('AUDIO_OUT'):
            encoded = page.evaluate("""() => new Promise((resolve,reject) => {
              const reader = new FileReader()
              reader.onerror = reject
              reader.onload = () => resolve(reader.result.split(',')[1])
              reader.readAsDataURL(window.spokenAudio)
              window.spokenAudio = null
            })""")
            audio = base64.b64decode(encoded)
            assert audio.startswith(b'RIFF') and len(audio)>44
            Path(os.environ['AUDIO_OUT'], 'played-'+lang+'.wav').write_bytes(audio)
        bubble=page.locator('.bubble.a').first
        expect(bubble).to_contain_text(body['text'])
        assert ref in bubble.locator('.chip').all_inner_texts()
    page.locator('.bubble.a').last.locator('button').tap()
    page.wait_for_function('started.length === 3')
    info=page.evaluate('started')
    assert all(state=='running' and duration>0.5 and rms>0.01 for state,duration,rms in info),info
    assert info[0]==info[2] and len(requests)==2
    assert not errors and page.evaluate('deviceCalls')==0
    print('Verified both playback buffers and cached Hindi replay',info)
    browser.close()
