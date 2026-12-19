# Packing Check: live demo run

Site: https://packing-check-iamai26.vercel.app
Input: codes typed in Settings > "Type a code" (stands in for the camera, same code path as a scan).

| # | Beat | Codes, in order | Expected |
|---|------|-----------------|----------|
| 0 | Reset | Settings > Reset counts | Checked 0, caught 0 |
| 1 | Clean pass | ORD-1042, FRM-E14567-BLK, LNS-BLU-125 | Green PASS, checked +1 |
| 2 | The catch | ORD-1043, FRM-S2210-GLD, LNS-BLU-175 (decoy) | Red STOP, names Progressive +2.00, caught +1 |
| 2b | Swap and rescan | LNS-PRG-200 | Green PASS |
| 3 | Torn label | ORD-1044, FRM-K0931-BLU, LNS-AR-075 | Green PASS (photo read needs a camera and API keys, so typed here) |
| 4 | Help bot | Ask page: "Why was order 1043 blocked?" | Answer with citations, or a clear error if keys are missing |

## Results

Run 1, 17 Dec 2026, live site in the Claude desktop browser (typed codes, the pane blocks the camera):
- Beat 1 clean pass: PASS for ORD-1042.
- Beat 2 catch: STOP "Wrong lens for ORD-1043", needs Progressive ADD +2.00. Swap to LNS-PRG-200: PASS.
- Beat 3: PASS for ORD-1044.
- Counter at the end: checked 3, caught 1, saved Rs 1,000.
- /api/health: db memory, openai false, gemini false, langsmith false. So the photo read and the help bot (beat 4) can't run yet. API keys still missing in Vercel.

Run 2, same code served locally in headless Chromium with a fake camera that shows the QR codes (no typing):
- All 10 scans read by the camera, same results as run 1. Recording: packing-demo-run.mp4 / .gif (about 55s).

Gotcha found: while the red STOP screen is up, Settings can't be opened, so typed entry needs a tap on "Swapping it" first. Camera rescans clear it on their own.
