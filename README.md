# Saathi | Staff assistance for eyewear teams

**Track 07 · Staff Assistance**

[Try the live demo](https://packing-check-iamai26.vercel.app/journey/index.html#order) · [Guided walkthrough](https://packing-check-iamai26.vercel.app/journey/explore.html) · [Live architecture](https://packing-check-iamai26.vercel.app/journey/architecture.html)

## Demo videos

**[Download the full walkthrough · 6 min](https://raw.githubusercontent.com/Ranbirkumar26/Lenskart_hackathon/main/docs/demo-run/packing-demo-run.mp4)** · [Download the short cut · 3 min](https://raw.githubusercontent.com/Ranbirkumar26/Lenskart_hackathon/main/docs/demo-run/saathi-3min.mp4) · [Chapters and subtitles](docs/demo-run/demo-run.md)

[![Saathi main demo. Follow one order from a factory correction to store pickup. Download the six-minute MP4.](docs/demo-run/saathi.jpg)](https://raw.githubusercontent.com/Ranbirkumar26/Lenskart_hackathon/main/docs/demo-run/packing-demo-run.mp4)

Turn on sound to hear the English, Hindi and Kannada instructions. Both videos include English captions. To play them offline with chapter controls, download the repository and open `docs/index.html`.

## How Saathi helps

A factory employee picks up the wrong right-lens packet. Saathi blocks dispatch and says what to replace in the employee's language. When a store employee scans the corrected package, they can see what happened, even if the factory phone is still offline. The same scan gives them the order context to explain the lenses and check the pickup reference.

The demo uses synthetic orders, labels and guidance. Use fresh sample data only. The app has no connection to Lenskart's inventory or customer systems.

## Try one order on two devices

| Step | What to do | What to look for |
| --- | --- | --- |
| 1. Laptop | Open **New order**, keep the generated ID, select **Progressive**, and choose **Generate labels**. | The sheet includes a spare right lens for testing. |
| 2. Phone | Open [Factory](https://packing-check-iamai26.vercel.app/journey/index.html#factory). Wait for **Saved on device**, choose Hindi or Kannada, tap **Listen** and enable **Auto after scan**. Disconnect the phone. | Scan the laptop's order slip. The employee hears the next step. |
| 3. Phone | Scan the frame and left lens, then the spare right lens. Scan the correct right lens after the warning. | The wrong packet blocks packing. Once all three labels match, the phone creates the dispatch QR locally. |
| 4. Laptop | Open [Store](https://packing-check-iamai26.vercel.app/journey/index.html#store), check the destination, and scan the phone's package QR. Keep the phone offline. | **Packing history** shows the correction from the QR. Change **Reply language**, then try **Explain lens**, **Price and warranty**, **After-sales** or **Identify a frame label**. |
| 5. Laptop | Try a wrong pickup reference, then the original order ID. Reconnect the phone. On both devices, open **Activity** and refresh. | Only the matching reference releases the order. After synchronization, both devices can see the shared event history. |
| 6. Laptop | Open **Architecture** and select **Present**. | Inspect the workflow, system and agent runs. **Proposed scale** shows the optional Kafka and Elasticsearch design. Both services are off in the live demo. |

If a camera is unavailable, use **Read image** or **Copy transfer code**. To test a damaged barcode, upload a close crop of a printed frame code without its QR. The on-device reader proposes an editable draft. Staff must confirm it. [OCR training and evaluation](ocr/README.md) documents the synthetic dataset and limits.

## Run locally

Use Node.js 22 or newer. From the repository root, run the following commands.

```sh
npm ci
node scripts/dev-server.mjs 3000
```

Open [the local order desk](http://localhost:3000/journey/index.html#order). Use HTTPS for camera access and offline caching on a separate phone. Keep both devices on the same deployment. The local server works without cloud credentials and retains shared activity in memory until restart.

- [Setup and database migrations](docs/model-setup.md) covers server-side credentials for Supabase and AWS Bedrock. Never put keys in browser code or commit them.
- [Spoken instructions](docs/speech.md) describes the bundled English, Hindi and Kannada cues. Dynamic replies can depend on voices available on the device.
- [Rehearsal and troubleshooting](docs/saathi-demo.md) covers the workflow, offline mode, model routes and presentation controls.
- The [staff Q&A page](https://packing-check-iamai26.vercel.app/help.html) uses sample procedures. The [packing station](https://packing-check-iamai26.vercel.app/), [supervisor review](https://packing-check-iamai26.vercel.app/supervisor.html) and [drift dashboard](https://packing-check-iamai26.vercel.app/drift.html) use a separate set of [sample labels](https://packing-check-iamai26.vercel.app/labels.html).

## Verification

Run `node --test tests/*.test.js`. With the local server running, Python Playwright and Chromium installed, run the browser checks from a second terminal.

```sh
python tests/journey_browser.py
python tests/instructions_browser.py
python tests/architecture_browser.py
python tests/station_browser.py
python tests/dictation_browser.py
python tests/ocr_browser.py
python tests/qr_batch.py
```

The tests use generated labels, simulated camera input and isolated browser sessions. The app compares identifiers. It cannot measure optical power, authenticate a customer or verify the authenticity of an unsigned QR. Staff must check actual store policy before making any price, warranty or service commitment.

