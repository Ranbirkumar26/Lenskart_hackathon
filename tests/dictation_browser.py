"""The staff UI should work without a microphone, even on speech-enabled servers."""
import os
import shutil
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

url = os.getenv('VOICE_URL','http://localhost:3000/help.html')
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width':360,'height':820})
    page.set_default_timeout(30000)
    requests = []
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('request',lambda req:requests.append(urlsplit(req.url).path))
    page.add_init_script("""window.micRequests=0;
        navigator.mediaDevices.getUserMedia=constraints=>{
          if(constraints.audio)micRequests++;
          throw Error('Unexpected media request');
        };""")
    page.route('**/api/health',lambda r:r.fulfill(json={
        'speech':{'recognition':'amazon-transcribe'},'routes':['bedrock','bedrock-gpt']
    }))
    page.route('**/api/ask',lambda r:r.fulfill(json={'answer':'पर्ची जाँचें।','citations':[{'ref':'SOP-01'}]}))
    page.goto(url)
    expect(page.locator('#mic')).to_have_count(0)
    page.click('[data-l=hi]')
    page.fill('#q','पर्ची कहाँ है?')
    with page.expect_response('**/api/ask') as sent:
        page.press('#q','Enter')
    assert sent.value.request.post_data_json['lang']=='hi'
    expect(page.locator('#log')).to_contain_text('SOP-01')
    assert page.evaluate('micRequests===0')
    page.goto(urlsplit(url)._replace(path='/journey/index.html',query='',fragment='').geturl())
    page.click('#create button')
    page.click('#begin')
    for value in ('FRM-E14567-BLK','L-125','R-250'):
        page.fill('#raw',value)
        page.press('#raw','Enter')
    page.click('nav a[href="#store"]')
    page.click('#local')
    expect(page.locator('#talk,#speechHint')).to_have_count(0)
    expect(page.locator('#question')).to_be_visible()
    expect(page.locator('#modelRoute option')).to_have_count(4)
    assert page.locator('#modelRoute option').evaluate_all('els=>els.map(e=>e.value)')==['auto','bedrock','bedrock-gpt','rules']
    page.select_option('#language','kn')
    page.click('[data-topic=lens]')
    expect(page.locator('#answer')).to_contain_text('ಲೆನ್ಸ್')
    assert page.evaluate('micRequests===0')
    assert not {'/api/stt','/voice/dictate.js'}.intersection(requests)
    assert not errors,errors
    print('Typed Hindi Q&A and Kannada store shortcuts passed without microphone controls or capture.')
