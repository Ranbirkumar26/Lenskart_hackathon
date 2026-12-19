"""Benchmark printed single-line drafts after barcode failure in an offline browser."""
import base64
import io
from pathlib import Path
import shutil
import sys
from playwright.sync_api import sync_playwright
from journey_browser import station
sys.path.insert(0,str(Path(__file__).resolve().parents[1] / 'ocr'))
from train import generate, TRAIN, HELD_OUT, SEED


def image_png(im):
    buf = io.BytesIO()
    im.save(buf, format='PNG')
    return base64.b64encode(buf.getvalue()).decode()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    page = station(browser, 390, '#factory')
    used = set()
    for _ in generate(1800, TRAIN, SEED, used, True):
        pass
    for i, fonts in enumerate((TRAIN, HELD_OUT)):
        rows = list(generate(120, fonts, SEED+1+i, used))
        counts = {}
        for start in range(0,len(rows),12):
            chunk = rows[start:start+12]
            results = page.evaluate("""async images => {
              const {proposeLabel} = await import('./printed.js');
              const results = [];
              for (const img of images) {
                const bytes = Uint8Array.from(atob(img), c => c.charCodeAt(0));
                results.push(await proposeLabel(new Blob([bytes],{type:'image/png'})));
              }
              return results;
            }""", [image_png(img) for _,img in chunk])
            for (label,_),result in zip(chunk,results,strict=True):
                source = result['source']
                stats = counts.setdefault(source,{'total':0,'exact':0})
                stats['total'] += 1
                stats['exact'] += int(result.get('text') == label)
        print(('Training fonts','Unseen fonts')[i],counts,flush=True)
        assert sum(s['total'] for s in counts.values())==120
