# Saathi and Packing Check

Open **/journey/index.html** for the factory-to-store demo. The Architecture link opens live workflow, system and agent views. See the [rehearsal](docs/saathi-demo.md), [model setup](docs/model-setup.md) and [trained OCR results](ocr/README.md). Run locally with Node 20 or newer using `npm ci` then `node scripts/dev-server.mjs 3000`.

## Original Packing Check station

Hackathon demo for the Lenskart Vision Hack, Track 07 (staff assistance).

A phone becomes a packing station. The packer scans the order slip, then the frame, then the lens, and the screen only ever shows the next step. If the frame or lens doesn't match the slip, the order is blocked on a red screen that names the item to swap.

When a label won't scan, the AI reads it from a photo (Claude or GPT, switch in Settings). With no network, Tesseract reads it on the phone instead.

Every order and SKU is mock data from `data.js`. The rupees-saved figure is an assumption, and you can change it in Settings.

## How it works

- The station (`index.html`) applies barcode scans on the phone straight away and logs them to the server in the background. Photo reads go through the agent graph.
- The agent graph (`lib/checkGraph.js`, served at `/api/check`) is built with LangGraph.js. Intake cleans up the input. The vision agent reads the label with a configured Claude or GPT route. The rules agent compares the item to the order with fixed rules, so the AI never decides pass or fail. The eval agent scores confidence, and anything under 0.85 waits for a person before it is logged.
- If a provider times out, the other one takes over. If cloud readers fail, the phone reads the label itself. If the server can't be reached at all, the phone keeps checking with its own copy of the rules.
- The supervisor page (`supervisor.html`, `/api/review`) is where someone approves or rejects the AI reads it wasn't sure about. It also raises a drift alert when more than 20% of reviewed reads get rejected.
- The help bot (`help.html`, `lib/askGraph.js`, `/api/ask`) translates the question to English and searches the mock SOPs plus the live check log (pgvector and keyword search, merged by rank). It answers with citations, a second model checks each claim, and the answer goes back out in Hindi or Kannada. If the sources don't back the answer up, it refuses.
- Voice: hold to talk. Speech-to-text is `/api/stt` (gpt-4o-mini-transcribe, Gemini as fallback). Text-to-speech is `/api/tts` (gpt-4o-mini-tts, then Gemini TTS, then the phone's own voice).
- Every graph run is traced in LangSmith once its env vars are set, and the help bot shows the run id.
- The database is Supabase project `packing-check-demo` on the free tier in Mumbai (ap-south-1), at your own Supabase project URL. The schema is in `supabase/schema.sql`. The 10 mock SOP docs are already loaded, and their embeddings get filled in on the first question.
- Without database keys the app runs in memory. Everything works, but it forgets on restart.
- The drift page (`drift.html`, `/api/drift`) shows how often a person rejects the AI's photo reads, by day and by reader (Bedrock Claude, Claude API, OpenAI, historical Gemini, phone OCR), how sure the AI is compared with the baseline, which items get swapped for which, and help bot refusals by language. The two weeks before today are a synthetic baseline (station `seed`, order ids ORD-5xxx), labelled as such on the page. "Run drift drill" makes the alert fire on purpose. "Export rejected reads" downloads the labelled set for retraining.
- Kafka (switch `KAFKA_ENABLED`): after each check, review and bot question is saved in Postgres and the reply has gone out, a copy is published to `packing.checks`, `packing.reviews` or `packing.asks`. Publishing gives up after 1.5 seconds and never fails a scan.
- The drain consumer (`lib/consumer.js`) reads the stream for a few seconds, writes to Elasticsearch, then commits. Vercel can't hold a long-lived consumer, so the drift page calls it every 15 seconds while open. Document ids are row ids, so a replay never double counts, and a check event never undoes a review indexed before it.
- Elasticsearch (switch `SEARCH_BACKEND=elastic`): the bot searches the SOPs with BM25 and kNN merged by reciprocal rank fusion, then falls back to Supabase, then to keyword search. The reply says which one answered (`searchedWith`). Indexes are created and the SOPs loaded on first use. The check log the bot cites still comes from Postgres, because the stream is a few seconds behind and "why was 1043 just blocked" needs the latest row.

## Files

- `index.html`, `app.js`, `style.css`: the station. `help.html` is the voice bot, `supervisor.html` is review and drift, `labels.html` prints the props.
- `match.js` (browser) and `match.cjs` (server) must stay identical. So must the mock orders in `data.js` and `lib/catalog.js`.
- `lib/` holds the graphs, model calls and database code. `api/` holds the Vercel functions: `check`, `review`, `ask`, `stt`, `tts`, `health`.
- `drift.html` is the drift dashboard. `lib/drift.js` has the maths, the synthetic baseline and the drill. `lib/events.js` is the Kafka producer, `lib/consumer.js` the drain consumer, `lib/search.js` Elasticsearch.
- `scripts/dev-server.mjs` runs the site and API locally. `scripts/mock-ai.mjs` fakes OpenAI for tests.
- `vendor/` has local copies of html5-qrcode, tesseract.js (with its wasm and English data), qrcode-generator and the fonts, so scanning and OCR work without internet.

## Deploy

The existing deployment is https://packing-check-iamai26.vercel.app. Verify the Vercel project and branch before promoting a build. See [model setup](docs/model-setup.md) for Bedrock, direct API and local instructions.

Add these in Vercel under Project, Settings, Environment Variables. Add them yourself and never paste keys into chat.

- `ANTHROPIC_API_KEY` and `OPENAI_API_KEY` for optional direct calls. `GEMINI_API_KEY` remains optional for legacy voice fallback.
- `SUPABASE_URL` = `https://<your-project-ref>.supabase.co`
- `SUPABASE_SERVICE_ROLE_KEY`, from Supabase, Project Settings, API keys (the secret key, server only)
- `LANGSMITH_TRACING=true`, `LANGSMITH_API_KEY`, `LANGSMITH_PROJECT=packing-check`
- Optional model overrides: `OPENAI_MODEL` (default gpt-4.1-mini), `GEMINI_MODEL` (gemini-flash-latest), `OPENAI_STT_MODEL` (gpt-4o-mini-transcribe), `OPENAI_TTS_MODEL` (gpt-4o-mini-tts, which OpenAI retires on 6 Jan 2027), `GEMINI_TTS_MODEL`

Scale path (all optional, each off unless set):

- Kafka on Aiven: `KAFKA_ENABLED=true`, `KAFKA_BROKERS` (host:port from the Aiven service page), and either `KAFKA_USERNAME` plus `KAFKA_PASSWORD` (SASL, set `KAFKA_SASL_MECHANISM` if it is not scram-sha-256) or `KAFKA_CLIENT_CERT` plus `KAFKA_CLIENT_KEY`. Always `KAFKA_CA_CERT`. Certificates can be pasted as PEM text or base64.
- Elasticsearch: `SEARCH_BACKEND=elastic`, `ELASTIC_URL` (the project endpoint), `ELASTIC_API_KEY` (the encoded key).
- To switch either one off on stage, set `KAFKA_ENABLED=false` or `SEARCH_BACKEND=supabase` and redeploy. Nothing else changes.

Then redeploy and open `/api/health`. `/api/health?deep=1` also connects to Kafka and lists the `packing.*` topics, and pings Elasticsearch. Confirm the intended database and enabled providers. Backend status alone does not test model inference.

Vercel login is off for production so judges can open the link. Turn it back on after the event.

## What's tested and what isn't

Tested locally in headless Chrome: the barcode flow, the wrong-lens block, an AI photo read, a low-confidence read going to the supervisor and back, the AI being down and the phone OCR taking over, the help bot answering in Kannada with citations, the refusal, and both speech endpoints. All AI calls were mocked because there are no keys here, and the database ran in memory. The Supabase search function was tested on its own in SQL.

Not tested until the keys are in: real model output, how Kannada sounds, LangSmith traces, and Supabase writes from Vercel. Default model ids come from the provider docs as of 17 Dec 2026. If one errors, set its override.

Tested on 18 Dec for the scale path, locally against real Kafka 4.1 and Elasticsearch 9.2 in Docker, with OpenAI mocked: checks, reviews and questions reach Kafka and then Elasticsearch through the drain, a replay does not double count, a review is never undone by a late check event, hybrid RRF search answers the bot, and with Kafka and Elasticsearch both stopped scans still answer in milliseconds and the bot falls back to keyword search. Not tested until Ranbir's keys are in: Aiven's TLS and auth, Elastic Cloud Serverless, and the drain timing from Vercel Mumbai to Aiven.

## Before going on stage

- Morning of the demo: open the Aiven console and power the Kafka service on if it slept. Open `drift.html`, press "Redraw baseline up to yesterday", then "Clear drill". Check the pipeline strip shows Kafka on and a drain with lag 0.

- Print `labels.html` at 100% and stick the labels on the props. Cover or tear the QR on `LNS-AR-075` and leave the printed code readable.
- Open Settings and reset the counters.
- Try the AI read on the venue wifi. Then tick "Force offline OCR" and try again, so you know both paths work.
- Ask the bot a question in Kannada and in Hindi on the real phone and listen to the reply.
- Keep the supervisor page open on a second phone or laptop.
- Record a backup video of the full run in case the wifi dies.
- If the camera fails, use Settings and type the code.
- Turn the volume up. The fail buzz is the moment the room notices.

## Pitch

1. In an eyewear lab, one wrong lens in the right box means a remake, a late customer and a lost referral. Optical shops redo roughly 12 to 15% of orders, across all causes.
2. Packing Check turns any phone into a packing station that walks the packer through slip, frame and lens. When something doesn't match, it blocks the box and says what to swap.
3. Barcodes cover the normal case, AI vision reads the torn labels, and the phone reads them itself when offline. No new hardware, so it works on the lab line now and at store counters later.

Remake rate sources: Eyecare Business, May 2012 (about 12%) and AAPC Optometry Alert, Dec 2016 (about 15%). Both are US figures. Lenskart hasn't published one, so ask their ops team.

## Demo script (about 2 minutes)

0:00, the hook. "Every pair of glasses is a custom job: one frame, one lens, one customer. Mix two up at packing and someone gets the wrong power."

0:10, clean pass. Scan slip ORD-1042, the black frame, then the Blue Cut -1.25 lens. Green screen. "One instruction at a time. The packer doesn't have to remember anything."

0:30, the catch. Scan slip ORD-1043 and the gold frame, then pick up the decoy Blue Cut -1.75 lens. The screen goes red and buzzes. Read it out: "Order 1043 needs Progressive +2.00. Swap the lens." Swap it, rescan, green. Point at the counter: "That one never reached a customer."

0:55, the torn label. Scan slip ORD-1044 and the kids frame. Hold up the lens packet with the QR torn off and tap "Label won't scan? Read it from a photo". The model reads LNS-AR-075 and it passes. "Labels get damaged. When the barcode fails, the AI reads the text, and if the wifi drops the phone does it."

1:15, the bot (30 seconds). Open Ask, pick Kannada or Hindi, hold the mic and ask "Why was order 1043 blocked?" It answers out loud in that language and cites the check log and SOP-02. Ask it something it has no source for and it says so instead of guessing.

1:45, close. "It doesn't just scan. It tells the packer what to do next. Any phone works, so it runs on your lab line today and at store counters after that."

With only 90 seconds, skip the clean pass and open on the catch.

## Questions judges might ask

- Why not a fixed barcode scanner? A scanner beeps. This tells the packer the next step and the exact swap. It also reads damaged labels, and it runs on any phone.
- Where does the rupee figure come from? It's an assumption, and the screen says so. Ask them for their real remake cost.
- Is the human review a LangGraph interrupt? No. A review-queue node parks the check in the database and the station polls for the answer. That survives serverless, where a checkpointer would need its own store. An interrupt with a Postgres checkpointer is the production version.
- How do you stop it making things up? Answers can only use the retrieved sources, a second model checks every claim, and anything unsupported gets refused. The refusal text is fixed, so it can't invent anything in Hindi or Kannada either.
- What about the lens power? Reading the power off the packet and checking it against the prescription is the next step. It isn't built.
