"""Run against the local demo. Share only synthetic events between test contexts."""
import os,shutil
from playwright.sync_api import sync_playwright,expect
base='http://localhost:'+str(int(os.getenv('DEMO_PORT','3000')))
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('chromium'))
    ctx=b.new_context(viewport={'width':1366,'height':840})
    presenter,station=ctx.new_page(),ctx.new_page()
    errors=[]
    for page in [presenter,station]:
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_default_timeout(40000)
    expect.set_options(timeout=18000)
    api_calls=[]
    presenter.on('request',lambda req:api_calls.append(req.url) if '/api/' in req.url else None)
    presenter.goto(base+'/journey/architecture.html#scale')
    expect(presenter.locator('#scaleHeading')).to_contain_text('Proposed architecture')
    expect(presenter.locator('#proposal')).to_contain_text('Apache Kafka')
    expect(presenter.locator('#proposal')).to_contain_text('Elasticsearch')
    expect(presenter.locator('#shipmentHeading')).to_be_hidden()
    assert not api_calls,api_calls
    presenter.click('nav a[href="#workflow"]')
    expect(presenter.locator('#diagram')).to_contain_text('No order selected')
    station.goto(base+'/journey/index.html')
    expect(station.locator('#connection')).to_contain_text('Saved on device',timeout=90000)
    station.click('#create button')
    expect(presenter.locator('[data-stage=frame] span')).to_have_text('Next')
    station.click('#begin')
    for code in ['FRM-E14567-BLK','L-125','R-350','R-250']:
        station.fill('#raw',code)
        station.press('#raw','Enter')
        if code=='R-350':
            expect(presenter.locator('[data-stage=right] span')).to_have_text('Blocked')
            expect(presenter.locator('[data-stage=dispatch] span')).to_have_text('Waiting')
            if os.getenv('SNAP'):presenter.screenshot(path=os.environ['SNAP']+'/held.png')
    expect(presenter.locator('[data-stage=right] span')).to_have_text('Corrected')
    expect(presenter.locator('[data-stage=dispatch] span')).to_have_text('Complete')
    key=presenter.input_value('#shipment')
    package=station.locator('textarea').input_value()
    store=b.new_page()
    store.goto(base+'/journey/index.html#store')
    for store_id in ['DEL-72','BLR-04']:
        store.fill('#station',store_id)
        store.fill('#raw',package)
        store.press('#raw','Enter')
    for ref in ['WRONG',package.split('|')[2]]:
        store.fill('#raw',ref)
        with store.expect_response('**/api/journey') as response:
            store.press('#raw','Enter')
        assert response.value.ok
    expect(store.get_by_text('Show flow',exact=True)).to_be_visible()
    expect(presenter.locator('.map')).to_contain_text('Handover complete',timeout=30000)
    expect(presenter.locator('.feed li')).to_have_count(9)
    expect(presenter.locator('.exceptions')).to_contain_text('Pickup holds · 1')
    assert not presenter.evaluate("k=>JSON.parse(localStorage.getItem('saathi.v1.run.'+k)).done",key)
    print('Cross-tab updates and remote pickup passed without mutating the local order')
    presenter.click('#present')
    presenter.keyboard.press('ArrowRight')
    expect(presenter.locator('.services')).to_contain_text('Server memory')
    presenter.keyboard.press('ArrowRight')
    expect(presenter.locator('.graph')).to_contain_text('Deployed graph')
    for graph,count in [('packing',6),('help',6),('store',3)]:
        presenter.click('[data-graph='+graph+']')
        expect(presenter.locator('.graphsteps li')).to_have_count(count)
    presenter.keyboard.press('ArrowRight')
    expect(presenter.locator('#proposal')).to_be_visible()
    expect(presenter.locator('#diagram')).to_be_hidden()
    presenter.keyboard.press('ArrowRight')
    expect(presenter.locator('.map')).to_contain_text('Handover complete')
    presenter.keyboard.press('Escape')
    expect(presenter.locator('#present')).to_have_text('Present')
    presenter.set_viewport_size({'width':360,'height':800})
    for tab in ('workflow','system','scale','agents'):
        presenter.click(f'nav a[href="#{tab}"]')
        assert presenter.evaluate('document.documentElement.scrollWidth<=innerWidth'),tab
    ctx.set_offline(True)
    presenter.reload()
    expect(presenter.locator('.graph')).to_contain_text('Offline graph')
    presenter.click('nav a[href="#scale"]')
    presenter.reload()
    expect(presenter.locator('#proposal')).to_be_visible()
    assert not errors,errors
    print('Graph routing, presentation, mobile and offline fallback passed')
