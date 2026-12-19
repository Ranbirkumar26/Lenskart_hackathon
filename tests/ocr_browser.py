"""Check the trained reader directly with a real browser canvas and no network."""
import shutil
from playwright.sync_api import sync_playwright
from journey_browser import URL, station

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=shutil.which('chromium'))
    page = station(browser,390,'#factory')
    results = page.evaluate("""async () => {
      const {readLabel} = await import('../ocr/reader.js');
      const results = [];
      for (const label of ['FRM-E14567-BLK','L-125','R-250','']) {
        const canvas = document.createElement('canvas');
        canvas.width = 900;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = 'white';
        ctx.fillRect(0,0,900,180);
        ctx.fillStyle = 'black';
        ctx.font = '80px monospace';
        ctx.fillText(label,50,110);
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        results.push([label,await readLabel(blob)]);
      }
      return results;
    }""")
    for label, result in results:
        if not label:
            assert result is None
        else:
            assert result and result["text"] == label, (label,result)
            assert result["score"] >= .75, (label,result)
    print("Local model read three printed codes and rejected a blank image offline.")
