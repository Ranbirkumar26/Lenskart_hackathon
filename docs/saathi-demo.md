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

Open [the flow diagram](../journey/architecture.html) beside the order desk in the same browser on the same deployment. Keep the diagram visible and use **Present**. The left and right arrows switch views. Escape exits. You can also choose **Show flow** after handover.

- **Workflow** follows a new order across tabs. Try the spare lens and pause to show the blocked step before correcting it. For a second device, use the same package QR and wait for both stations to sync. The visible diagram checks for new events every ten seconds. Select a specific order to keep it on screen.
- **System** shows device checks, sync and configured services. A configured route alone does not confirm a successful call.
- **Agents and runs** lets you switch between Store guide, Packing Check and Staff Q&A. Type a store question while online to show a real provider attempt. Shipment runs show recent store and OCR activity on this browser. The packing and pickup rules remain deterministic.
- **Proposed scale** is a separate design discussion. Open `journey/architecture.html#scale` or press the right arrow once from Agents and runs in presentation mode. Follow one wrong-lens scan through the proposed Postgres outbox and Kafka to search, alerts and reporting. The diagram is static. Kafka and Elasticsearch stay disabled in the demo.

### Keeping the diagram current

The order desk and diagram share stage names and event types from `journey/order.js`. Update the explanation in `journey/flow.js` and the system view in `journey/architecture.js` alongside changes to the workflow or services. The online agent view reads the compiled routes from `/api/architecture`. After changing a graph, run `node scripts/refresh-architecture.mjs` and commit the generated snapshot. Increment the cache version in `journey/sw.js` for offline changes.

Run `node --test tests/*.test.js` to check the offline graph against the live definitions. With the in-memory dev server running on port 3000, run `python tests/architecture_browser.py` to exercise the presentation, cross-device event sync, mobile layout and offline view.

Use [model setup](model-setup.md) to configure cloud inference or the CPU service. Demonstrate a real attempt before naming a provider.

## Integrated preview

The root station keeps the original single-lens mock orders. Use Settings to set a packer badge, then verify ORD-1042, FRM-E14567-BLK and LNS-BLU-125. Try LNS-BLU-175 before the correct lens to record a blocked scan. Open Supervisor to trace 1042 and report a defect. Use the Saathi link from the station to run the separate two-lens workflow with freshly generated labels. Its Activity tab tracks shipment events. The supervisor's original order lookup uses the station check log.

Run `node --test tests/*.test.js` and `python tests/station_browser.py` in addition to the journey checks above. The station browser test requires a local server with in-memory storage. Set DEMO_PORT for a nondefault local port. The original five station endpoints share one serverless function through vercel.json rewrites. Memory can still be isolated across instances or lost at restart. For shared persistent traces, use the project database with schema.sql, 002_drift.sql, 003_trace.sql and journey.sql applied in that order.
