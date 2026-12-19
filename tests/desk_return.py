"""Use the same laptop for steps 1 and 3. Stream actual QR images into a simulated webcam."""
import base64,os,shutil,uuid
from playwright.sync_api import sync_playwright,expect
base=os.getenv('APP_BASE','http://localhost:3795')
errors=[]
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=shutil.which('chromium'),args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
    def station(width,fragment):
        p=b.new_page(viewport={'width':width,'height':860})
        p.set_default_timeout(20000)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.goto(base+'/journey/index.html#'+fragment)
        return p
    desk=station(1280,'order')
    phone=station(390,'factory')
    order='LK-'+uuid.uuid4().hex[:6].upper()
    desk.fill('[name=id]',order)
    desk.select_option('[name=type]','Progressive')
    desk.click('#create button')
    expect(desk.locator('.labels svg')).to_have_count(6)
    labels=[desk.locator('.labels svg').nth(i).screenshot() for i in range(6)]
    print('Created',order,flush=True)
    for i in [0,1,2,4,3]:
        with phone.expect_file_chooser() as picker:phone.click('#upload')
        picker.value.set_files({'name':'qr.png','mimeType':'image/png','buffer':labels[i]})
        expect(phone.locator('#capture')).to_be_hidden(timeout=20000)
        if i==4:expect(phone.locator('#notice')).to_contain_text('Packing blocked')
    phone.click('#enlarge')
    packet=phone.locator('.dispatchZoom svg').screenshot()
    print('Phone generated dispatch QR after correction',flush=True)
    desk.click('nav a[href="#store"]')
    expect(desk.locator('#synced')).to_contain_text(order,timeout=26000)
    desk.evaluate("""async png=>{
      const img=new Image();img.src='data:image/png;base64,'+png;await img.decode();
      const canvas=document.createElement('canvas');canvas.width=1280;canvas.height=720;
      const ctx=canvas.getContext('2d');
      const paint=()=>{
        ctx.fillStyle='#767676';ctx.fillRect(0,0,1280,720);ctx.save();
        ctx.translate(617,345);ctx.rotate(.065);ctx.filter='blur(0.55px)';
        ctx.fillStyle='white';ctx.fillRect(-120,-242,240,485);
        ctx.drawImage(img,-108,-108,216,216);ctx.restore();
      };
      paint();setInterval(paint,90);
      navigator.mediaDevices.getUserMedia=async()=>canvas.captureStream(12);
    }""",base64.b64encode(packet).decode())
    desk.click('#scan')
    expect(desk.locator('h1')).to_contain_text('Match the pickup slip',timeout=13000)
    expect(desk.locator('#answer')).to_contain_text('right lens (1)')
    print('Laptop decoded phone image through camera and received original shipment',flush=True)
    desk.select_option('#language','hi')
    desk.fill('#question','is order ka status kya hai')
    with desk.expect_response('**/api/tts',timeout=32000) as speech:
        desk.press('#question','Enter')
    expect(desk.locator('#answer span')).to_contain_text('स्टोर')
    assert speech.value.headers['x-tts-provider']=='indic-tiny-tts'
    print('Store reply',desk.inner_text('#answer span'),flush=True)
    desk.fill('#raw',order);desk.press('#raw','Enter')
    expect(desk.locator('h1')).to_contain_text('complete')
    desk.click('nav a[href="#activity"]')
    expect(desk.locator('#orderStatus')).to_contain_text('Handover complete')
    expect(desk.locator('.metric b')).to_have_text(['1','0','0','1'],timeout=20000)
    expect(desk.locator('.step')).to_have_count(7,timeout=20000)
    expect(desk.locator('main')).to_contain_text('0 pending',timeout=20000)
    print('Activity confirmed 7 events and handover',flush=True)
    desk.click('a[href="/help.html"]')
    expect(desk.locator('#context option:checked')).to_contain_text(order)
    desk.click('[data-l=kn]')
    desk.fill('#q','which store for '+order)
    with desk.expect_response('**/api/tts',timeout=30000) as speech:
        desk.press('#q','Enter')
    assert speech.value.headers['x-tts-provider']=='indic-tiny-tts'
    expect(desk.locator('.bubble.a').first).to_contain_text('BLR-04')
    print('Q&A shipment reply',desk.locator('.bubble.a').first.inner_text(),flush=True)
    if os.getenv('REAL_RAG'):
        for q in ['Which lens feature is on this shipment and how does it work?', 'What should I do on a red STOP screen?']:
            desk.fill('#q',q)
            with desk.expect_response('**/api/ask',timeout=38000) as ask:
                desk.press('#q','Enter')
            result=ask.value.json()
            print(q,result.get('citations'),result.get('answer'),flush=True)
            assert not result['refused'] and result['citations']
    assert not errors,errors
    b.close()
