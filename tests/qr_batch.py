"""Exercise the image decoder at a previously troublesome mobile pixel size."""
import shutil
from playwright.sync_api import sync_playwright
from journey_browser import URL

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    page = browser.new_page()
    page.goto(URL)
    failures = page.evaluate("""async () => {
      const {createOrder,encode} = await import('./order.js');
      const {readImage} = await import('./scan.js');
      const reader = new Html5Qrcode('reader',{verbose:false});
      const failures = [];
      for (let i=0; i<80; i++) {
        // Reproduce a label that failed even after resampling, then vary shipment IDs.
        const key = i===0 ? 'd44c6b8b-d4f4-4be3-a020-cd31fee51231' : crypto.randomUUID();
        const order = createOrder({id:'LKB-837A',store:'DEL-72',frame:'FRM-E14567-BLK',
          left:'LEFT-025',right:'RIGHT-050',type:'Progressive'},key);
        const raw = encode(order,{frame:0,left:0,right:1});
        const q = qrcode(0,'M');
        q.addData(raw); q.make();
        const img = new Image();
        img.src = 'data:image/svg+xml;base64,' + btoa(q.createSvgTag({cellSize:4,margin:16,scalable:false}));
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 604;
        canvas.getContext('2d').drawImage(img,0,0,604,604);
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        const file = new File([blob],'q.png',{type:'image/png'});
        try {
          if (await readImage(reader,file,()=>false) !== raw) failures.push(key);
        } catch { failures.push(key); }
      }
      return failures;
    }""")
    assert not failures, failures
    print('All 80 package images decoded correctly')
