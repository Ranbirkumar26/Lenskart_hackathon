"""Run against a local memory-backed app with Playwright Python and Chromium."""
import os
import shutil
from playwright.sync_api import sync_playwright, expect

base = 'http://127.0.0.1:' + str(int(os.getenv('DEMO_PORT', '3000')))
errors = []
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page(viewport={'width':390,'height':850})
    page.set_default_timeout(10000)
    page.on('pageerror', lambda error: errors.append(str(error)))
    assert page.request.get(base + '/api/health').json()['db'] == 'memory'
    # Simulate a configured vision route for the preference persistence check.
    page.route('**/api/health', lambda route:route.fulfill(json={'vision':['bedrock']}))
    page.goto(base + '/')
    page.click('#settingsBtn')
    page.fill('#packer','P-DEMO')
    page.select_option('#provider','bedrock')
    page.click('#closeSettings')
    page.reload()
    expect(page.locator('#stationLine')).to_contain_text('P-DEMO')
    page.click('#settingsBtn')
    expect(page.locator('#provider')).to_have_value('bedrock')
    expect(page.locator('#provider option')).to_have_count(2)
    page.click('#closeSettings')

    def enter(code, verdict):
        page.click('#settingsBtn')
        page.fill('#manualCode',code)
        with page.expect_response('**/api/check') as event:
            page.click('#manualBtn')
        response = event.value
        assert response.request.post_data_json['packer']=='P-DEMO'
        assert response.request.post_data_json['provider']=='bedrock'
        assert response.json()['verdict']==verdict

    enter('ORD-1042','start')
    with page.expect_response('**/api/trace') as event:
        page.click('#restartBtn')
    assert event.value.ok
    enter('ORD-1042','start')
    enter('FRM-E14567-BLK','next')
    enter('LNS-BLU-175','fail')
    expect(page.locator('#ovTitle')).to_contain_text('Wrong lens')
    page.click('#ovBtn')
    enter('LNS-BLU-125','pass')
    expect(page.locator('#ovBody')).to_contain_text('P-DEMO')
    page.click('#ovBtn')
    page.click('a[href="supervisor.html"]')
    expect(page.locator('#escbar')).to_contain_text('got past the check')
    page.fill('#traceInput','1042')
    page.click('#traceForm button')
    expect(page.locator('#trace')).to_contain_text('P-DEMO')
    expect(page.locator('#trace')).to_contain_text('Wrong lens caught')
    page.select_option('#defect','wrong_lens')
    page.fill('#note','Synthetic rehearsal')
    page.click('#reportForm button')
    expect(page.locator('#trace')).to_contain_text('Escaped defect logged')
    page.click('a[href="index.html"]')
    page.click('a[href="journey/index.html"]')
    expect(page.locator('h1')).to_contain_text('Create a test order')
    assert not errors, errors
    print('Station settings, correction, supervisor trace, defect reporting and Saathi navigation passed')
