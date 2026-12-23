# Saathi | One order, two teams

The six-minute walkthrough follows a synthetic progressive-lens order from a factory phone to the original store laptop. Listen for the spoken correction in Hindi, the next-step prompt in Kannada and the spoken answers to staff questions. Both cuts include English captions.

| Video | Download | Subtitles |
| --- | --- | --- |
| **Main walkthrough · 6 min** | [1080p MP4](https://raw.githubusercontent.com/Ranbirkumar26/Lenskart_hackathon/main/docs/demo-run/packing-demo-run.mp4) | [SRT](packing-demo-run.srt) · [WebVTT](packing-demo-run.vtt) |
| Short walkthrough · 3 min | [1080p MP4](https://raw.githubusercontent.com/Ranbirkumar26/Lenskart_hackathon/main/docs/demo-run/saathi-3min.mp4) | [SRT](saathi-3min.srt) · [WebVTT](saathi-3min.vtt) |

With the repository downloaded, open [the video player](../index.html) in a browser. Both videos and their chapter controls work from the repository.

[![Preview of the packing correction and handover](packing-demo-run.gif)](https://raw.githubusercontent.com/Ranbirkumar26/Lenskart_hackathon/main/docs/demo-run/packing-demo-run.mp4)

## Main demo chapters

| Start | What to watch for |
| --- | --- |
| 0:00 | A packer has two similar packets. Listen to the Hindi correction. |
| 0:35 | Create order LK-6439 for store BLR-04 and generate the slip, three item labels, spare and pickup reference. |
| 0:55 | Disconnect the factory device, confirm a printed frame code, try the spare lens, correct it and generate a package QR. |
| 2:05 | Scan the package at the store while the factory phone is offline. The correction travels with the order. |
| 2:35 | Ask a shipment question in Hindi using Latin letters. Check frame details, explain progressive lenses and review warranty and return guidance. Hear an earlier Kannada answer citing SOP-02. |
| 3:45 | Test a different pickup reference, complete the handover, reconnect and inspect Activity. See a separate packing station and supervisor example. |
| 4:15 | See local checks, retrieval, drafting and independent verification. The Kafka and Elasticsearch design is proposed. |
| 5:00 | Compare routine inference costs with cloud estimates, then review the QR, voice and OCR checks. |
| 5:40 | Follow the corrected order through to handover. |

## Recording and evidence

The walkthrough uses actual app screens, generated test labels and simulated camera input in desktop and phone browser layouts. The shipment, offline checks, pickup and database sync were exercised together. The Hindi answer uses the app’s speech endpoint. The earlier cloud Q&A examples are labelled, including a separate shipment used to show retrieval from two sources. The Kannada audio comes from a recorded API result. The narration uses a local synthetic voice.

- All 37 automated checks, 80 generated QR images and 78 recorded instruction segments passed in the recorded test environment. [Browser tests](../../tests) cover these checks.
- The offline OCR pipeline matched 219 of 240 synthetic, cropped, single-line labels exactly. Staff confirm the text. See the [OCR evaluation](../../ocr/README.md).
- Routine label checks and cached instructions use no paid model inference. The estimated ₹0.36 per assisted question uses seven requests matched to the model billing window. The separate ₹17 estimate covers 183 model invocations during development and testing.
- The example assumes 10 stores × 100 orders × 30 days. Shared Vercel and Supabase costs of ₹4,157 plus estimated model usage of ₹1,132 total ₹5,289 per month, or about ₹0.18 per order. It assumes 10% staff Q&A, 5% routing and 1% cloud vision use, within plan quotas, before taxes and hardware.

[Try the app](https://packing-check-iamai26.vercel.app/journey/index.html#order) · [Rehearse the workflow](../saathi-demo.md) · [Inspect the architecture](https://packing-check-iamai26.vercel.app/journey/architecture.html)
