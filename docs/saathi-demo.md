# Saathi live rehearsal

Start with Node 20 or newer. Run `npm ci` and `node scripts/dev-server.mjs 3000`, then open `http://localhost:3000/journey/index.html`. Use HTTPS for phone cameras and offline support. The link on the original packing station opens the same workspace.

## Set up once

Open the journey page on each device online. Wait for **Saved on device** before disabling networking. Use synthetic codes throughout. The existing station's mock labels and the new shipment QRs have different formats. Generate a fresh sheet in New order. Print it or display it on a laptop. For a two-device demo, create and pack on one device using typed labels, then scan the package from the second device.

## Two-minute run

| Time | Action | What to say |
| --- | --- | --- |
| 0:00 | Let a judge change the order ID and store. Choose Progressive and generate labels. | “You choose the order. Our factory and store staff will verify it offline.” |
| 0:15 | Disconnect both stations. Start Factory by scanning the order slip, or select Pack on this device. Check the frame and left packet. | “The phone tells the packer which label to check next.” |
| 0:35 | Scan the spare right lens. Show the blocked message. Replace it with the right packet. | “Until all three labels match, the system cannot issue a dispatch QR.” |
| 0:50 | At Store, enter a different store code and scan the package. Correct the destination and rescan. | “The receiving staff can catch a misrouted package before pickup.” |
| 1:10 | Select Hindi. Ask “Factory mein koi galti hui thi?” Then choose Explain lens. | “The correction came from the package record. The explanation comes from our demo guide.” |
| 1:30 | Enter a wrong pickup ID, then scan the pickup reference. | “We check the customer's order reference before handover.” |
| 1:45 | Reconnect both stations. Open Activity. Wait for zero pending events on each, then refresh. | “These are the actual scan attempts for this shipment.” |

If the camera is unavailable, use Read image or Copy transfer code. For plain printed labels, upload a close-up and verify the OCR result manually. The store can compare a frame photo under Identify a frame label. Browser voices vary. The text stays available.

## What the demo verifies

- Packet and frame IDs, destination and pickup reference. A match cannot verify physical optical power, identity or QR authenticity. The QR carries order and product codes, lens category and correction counts. It is readable and unsigned. Use mock data only.
- The store guide is illustrative and is not an official Lenskart policy. It makes no eligibility, price or clinical decisions. Known topics work locally in English, Hindi and Kannada. Typed questions may use the configured model routes for topic selection. Shortcuts stay local. No model decides an item match.
- Records persist in browser storage. Offline duplicates across separate devices can occur. After reconnecting, have each station sync and refresh Activity. The local server retains shared logs for the process lifetime. For serverless deployment, run `supabase/journey.sql` and configure the existing Supabase URL and server secret for persistent activity. Without it, separate instances may show different logs. If the table is missing, events stay local for retry.
- Public release requires a separate review of secrets, repository history, assets, data and eligibility. Keep all secrets server-side. Before production use, add staff authentication, store permissions, verified dispatch signatures and atomic pickup reservations.

## Regression checks

With dependencies installed, run `node --test tests/journey.test.js`. In another terminal with the dev server running and Python Playwright and Chromium installed, run `python tests/journey_browser.py`. The browser test uses isolated sessions, offline reloads, generated images, OCR, a simulated camera and real HTTP event sync. Rehearse on two physical devices before judging. Increment the cache version in `journey/sw.js` whenever changing offline assets.

Run `python tests/qr_batch.py` for 80 rendered package QR images, including a previously failing code. The fallback decoder is jsQR 1.4.0 from npm, bundled locally with its Apache 2.0 license.

## Architecture walkthrough

After the live handover, take 20 seconds to show the actual run. In Store, type a question with the network on. Select Architecture and switch through the three tabs.

- **Workflow** highlights the recorded steps, blocked counts and handover for the selected order.
- **System** separates the phone, activity sync and question service. Configured routes are labelled separately from successful calls.
- **Agents and runs** shows the guard, the model path and the attempts for this device. Select a printed tag to demonstrate OCR before the walkthrough. Only the store guide uses this model router. The packing and pickup rules remain deterministic.

Use [model setup](model-setup.md) to configure cloud inference or the CPU service. Demonstrate a real attempt before naming a provider.
