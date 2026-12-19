"""Run against the local dev server using Playwright Python and Chromium."""
import base64
import os
import shutil
from playwright.sync_api import sync_playwright, expect

URL = os.getenv("DEMO_URL", "http://localhost:3000/journey/index.html")
errors = []


def station(browser, width, route):
    page = browser.new_page(viewport={"width": width, "height": 860}, device_scale_factor=2)
    page.set_default_timeout(8000)
    page.on("pageerror", lambda err: errors.append(str(err)))
    page.on("console", lambda msg: print(msg.text[:140]) if msg.type == "error" else None)
    page.goto(URL + route)
    expect(page.locator("#connection")).to_contain_text("Saved on device", timeout=30000)
    page.context.set_offline(True)
    page.reload()
    expect(page.locator("#connection")).to_contain_text("Offline")
    assert page.locator(".brand img").evaluate("(img) => img.naturalWidth > 0")
    return page


def image(page, png, selector="#upload"):
    with page.expect_file_chooser() as event:
        page.click(selector)
    event.value.set_files({"name": "label.png", "mimeType": "image/png", "buffer": png})
    expect(page.locator("dialog")).to_be_hidden(timeout=15000)


def manual(page, value):
    page.fill("#raw", value)
    page.press("#raw", "Enter")


def narrow(page):
    assert page.evaluate("document.body.scrollWidth <= innerWidth")


def run(browser):
    desk = station(browser, 1100, "#order")
    factory = station(browser, 390, "#factory")
    store = station(browser, 360, "#store")
    desk.fill("[name=id]", "LKB-837A")
    desk.fill("[name=store]", "DEL-72")
    desk.fill("[name=left]", "LEFT-025")
    desk.fill("[name=right]", "RIGHT-050")
    desk.select_option("[name=type]", "Progressive")
    desk.click("#create button")
    labels = desk.locator(".qr svg")
    expect(labels).to_have_count(6)
    slip, frame, left, right, spare, pickup = [labels.nth(i).screenshot() for i in range(6)]
    image(factory, slip)
    expect(factory.locator("h1")).to_contain_text("frame")
    image(factory, frame)
    image(factory, left)
    image(factory, spare)
    expect(factory.locator("#notice")).to_contain_text("Packing blocked")
    expect(factory.locator(".qr")).to_have_count(0)
    factory.reload()
    expect(factory.locator("h1")).to_contain_text("right lens")
    image(factory, right)
    narrow(factory)
    packet = factory.locator(".qr svg").screenshot()
    image(store, packet)
    expect(store.locator("#notice")).to_contain_text("Wrong store")
    expect(store.locator("#ask")).to_have_count(0)
    store.fill("#station", "DEL-72")
    image(store, packet)
    expect(store.locator("#answer")).to_contain_text("right lens (1)")
    store.select_option("#language", "hi")
    expect(store.locator("#answer")).to_contain_text("दायाँ")
    store.click("[data-topic=lens]")
    expect(store.locator("#answer")).to_contain_text("प्रोग्रेसिव")
    store.select_option("#language", "kn")
    expect(store.locator("#answer")).to_contain_text("ಪ್ರೋಗ್ರೆಸಿವ್")
    store.select_option("#language", "en")
    store.fill("#question", "Can I get a refund?")
    store.press("#question", "Enter")
    expect(store.locator("#answer")).to_contain_text("service desk")
    store.get_by_text("Identify a frame label", exact=True).click()
    image(store, frame, "#frameImage")
    expect(store.locator("#frameResult")).to_contain_text("matte black")
    narrow(store)
    manual(store, "NO-ORDER")
    expect(store.locator("#notice")).to_contain_text("Handover blocked")
    image(store, pickup)
    expect(store.locator("h1")).to_contain_text("complete")
    store.reload()
    expect(store.locator("h1")).to_contain_text("complete")
    store.click("#next")
    image(store, packet)
    expect(store.locator("#notice")).to_contain_text("Already handed over")
    store.click(".archLink")
    expect(store.locator("#diagram")).to_contain_text("Recorded packing blocks · 1")
    for tab in ("system","agents"):
        store.click(f"nav a[href='#{tab}']")
        narrow(store)
    expect(store.locator("#diagram")).to_contain_text("Local rules")
    store.click("#back")
    expect(store.locator("h1")).to_contain_text("Receive a package")
    print("Offline label scans, correction, receiving, advice, pickup and diagrams passed")
    for page in (factory, store):
        page.click("a[href='#activity']")
        with page.expect_response("**/api/journey") as response:
            page.context.set_offline(False)
        assert response.value.ok
        expect(page.locator("main")).to_contain_text("0 pending")
    factory.click("#sync")
    expect(factory.locator(".metric b")).to_have_text(["1", "1", "1", "1"])
    expect(factory.locator(".step")).to_have_count(9)
    narrow(factory)
    desk.context.set_offline(False)
    desk.click("a[href='#activity']")
    expect(desk.locator(".metric b")).to_have_text(["1", "1", "1", "1"])
    print("Cross-device activity passed")
    assert not errors, errors


def test_reader(browser):
    page = station(browser, 390, "#order")
    page.click("#create button")
    page.click("#begin")
    # No barcode in this image. Check first-use OCR with the network disabled.
    png = page.evaluate("""() => {
        const c = document.createElement('canvas');
        c.width = 900; c.height = 180;
        const ctx = c.getContext('2d');
        ctx.fillStyle = 'white'; ctx.fillRect(0,0,900,180);
        ctx.fillStyle = 'black'; ctx.font = '80px monospace';
        ctx.fillText('FRM-E14567-BLK',50,110);
        return c.toDataURL().split(',')[1];
    }""")
    image(page, base64.b64decode(png))
    expect(page.locator("#raw")).to_have_value("FRM-E14567-BLK")
    expect(page.locator("#notice")).to_contain_text("SKU reader")
    expect(page.locator("h1")).to_contain_text("frame")
    # Exercise the live camera path by streaming a QR into getUserMedia.
    page.evaluate("""() => {
        const q = qrcode(0,'M'); q.addData('FRM-E14567-BLK'); q.make();
        const vid = document.createElement('canvas'); vid.width=640; vid.height=480;
        const ctx = vid.getContext('2d');
        const img = new Image(); img.src=q.createDataURL(12,36);
        setInterval(() => {
            ctx.fillStyle='white'; ctx.fillRect(0,0,640,480);
            ctx.drawImage(img,145,68);
        }, 50);
        navigator.mediaDevices.getUserMedia=async () => vid.captureStream(15);
    }""")
    page.click("#scan")
    expect(page.locator("h1")).to_contain_text("left",timeout=10000)
    assert not errors, errors
    print("Offline OCR and simulated camera passed")


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=shutil.which("chromium"),
            args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"])
        run(browser)
        test_reader(browser)
