# Plan: Kafka, Elasticsearch and a full drift dashboard

Status: plan only, written 18 Dec 2026, 4 AM IST. Nothing here is built. Work starts only when Ranbir says "implement".

Scope chosen by Ranbir: all three, with the cut line at 18 Dec, 9 PM IST. Kafka consumer: Vercel drain endpoint.

## The honest summary

- About 38 hours remain before the event. The base demo still has not run once with real OpenAI, Gemini, Supabase and LangSmith keys. That comes first. Nothing in this plan is worth more than a clean packing catch on stage.
- The drift dashboard has the best value for the risk. It uses data we already store, needs no new account, and judges can see it in 15 seconds.
- Elasticsearch is medium risk. Supabase already does hybrid search, so Elasticsearch adds a scale story, not a new capability. It costs one free trial account.
- Kafka is the riskiest. Vercel functions cannot run a long-lived consumer, so something else has to read the stream. It adds a second account and a moving part that can sleep or drop on venue wifi.
- Rule for all three: they sit behind on and off switches, and the packing flow never waits on them. If Kafka or Elasticsearch is down, the app behaves exactly as it does today.

Total effort for me: about 10 to 12 hours of build and test. Ranbir: about 40 minutes of account setup and pasting keys into Vercel.

## Architecture and data flow

Today:

```
phone -> /api/check (LangGraph) -> Supabase checks table
phone -> /api/ask   (LangGraph) -> Supabase match_docs (pgvector + keyword) -> answer
supervisor.html -> /api/review -> Supabase (queue + simple drift)
```

After this plan:

```
phone -> /api/check -> Supabase checks table (still the source of truth)
                    -> after the response is sent: publish event to Kafka topic packing.checks
/api/review         -> Supabase update -> publish event to packing.reviews
/api/ask            -> publish event to packing.asks (question, language, refused, grounded, latency)

Kafka (Aiven free) -> consumer (see decision card) -> Elasticsearch index "checks" and "asks"

/api/ask retrieve node: Elasticsearch hybrid search (BM25 + vector, merged with RRF)
                        -> if that fails: Supabase match_docs -> if that fails: local keyword search

drift.html -> /api/drift -> Supabase SQL views (always on)
                         -> plus a pipeline strip from Kafka and Elasticsearch (events per minute, consumer lag, docs indexed)
```

Why Supabase stays the source of truth: if the stream drops events on stage, the check log, the review queue and the dashboard numbers stay correct. Kafka and Elasticsearch are the scale path, shown working, but not load bearing for the demo.

## Services

| Need | Pick | Free terms (checked 18 Dec 2026) | Fallback |
|---|---|---|---|
| Kafka | Aiven for Apache Kafka, free tier | No card. 5 topics, 2 partitions each, 250 KiB/s each way. Powers off when idle, and a new unused service can power off within hours. Free services are retired on 16 Jan 2027, which is after the event. No Kafka Connect. | Switch `KAFKA_ENABLED=false`. Events still land in Supabase. |
| Elasticsearch | Elastic Cloud, 14 day trial, Serverless Elasticsearch project | No card for the trial. Region: pick AWS Mumbai if it is offered, else Singapore. | Switch `SEARCH_BACKEND=supabase`. Bot uses pgvector as today. |
| Dashboard data | Supabase (existing) | Already set up | Memory mode, same as today |

Sources: [Aiven free Kafka](https://aiven.io/docs/products/kafka/free-tier/kafka-free-tier), [Elastic Cloud trial](https://www.elastic.co/cloud/cloud-trial-overview), [Elasticsearch Serverless GA](https://www.elastic.co/search-labs/blog/elasticsearch-serverless-now-ga).

Why not others: Upstash shut down its Kafka product, Confluent Cloud needs a card for its trial credit, and self-hosting either service on a free box is too fragile for a stage.

## Code changes

### Kafka (producer side)

- New `lib/events.js`. One kafkajs producer, connected lazily and reused across warm invocations. `publish(topic, event)` never throws and gives up after 1.5 seconds.
- `api/check.js`, `api/review.js`, `api/ask.js`: call `publish` through `waitUntil` from `@vercel/functions`, so the reply to the phone is sent before Kafka is touched.
- Event shape (JSON, one schema per topic, with a `v: 1` field): check id, time, station, order, step, scanned and expected code, read by (barcode, AI openai, AI gemini, phone OCR), model id, confidence, verdict, review status, latency in ms, LangSmith run id.
- Topics: `packing.checks`, `packing.reviews`, `packing.asks`. Two spare under the limit of five.
- New dependencies: `kafkajs`, `@vercel/functions`.

### Kafka (consumer side)

- New `lib/consumer.js`: reads a batch, writes to Elasticsearch with the bulk API, commits offsets only after Elasticsearch accepts. Idempotent because each document id is the check id, so a replay does not double count.
- Where it runs is an open choice (decision card). My pick: a Vercel endpoint `/api/drain` that reads for up to 8 seconds and exits. The dashboard calls it every 15 seconds while open, and `/api/check` pokes it after each scan. No new host, no new account.

### Elasticsearch

- New `lib/search.js` with the official `@elastic/elasticsearch` client.
- Index `sops`: title, content, source, and a 1536 dimension `dense_vector` filled with the same OpenAI embeddings we use now, so pgvector and Elasticsearch give comparable results.
- Index `checks` and `asks`: fed by the consumer, used by the bot for "what happened today" questions and by the pipeline strip.
- Hybrid query: one `retriever` with `rrf` over a `standard` match query and a `knn` query. Same idea as `match_docs` today, so the judge story is "we moved it to the system built for this at scale".
- `lib/askGraph.js` retrieve node: try Elasticsearch, then Supabase, then local keyword. The answer shows which backend served it, and that goes into the LangSmith trace.
- New script `scripts/es-setup.mjs`: creates the indexes and loads the 10 mock SOPs. I run it once with keys from env, never pasted in chat.

### Drift dashboard

- New page `drift.html` (same job ticket look and Lenskart palette, no emojis) and endpoint `/api/drift`.
- New Supabase columns on `checks`: `model`, `latency_ms`. New table `asks` (question in English, language, refused, grounded, backend, latency, run id). Migration file `supabase/002_drift.sql`.
- New SQL views: hourly AI read rejection rate, confidence buckets, results per provider, per station, and wrong pairing pairs (scanned versus expected on fails).
- Panels:
  1. AI read rejection rate over time, with the 20% alert line. Alert fires after at least 3 reviews, same rule as today.
  2. Confidence distribution of AI and OCR reads this session versus the baseline week. A shift is drift even before anyone rejects anything.
  3. Provider comparison: OpenAI, Gemini and phone OCR side by side on reject rate and latency.
  4. Most confused pairs: which lens or frame gets swapped for which. This is the ops insight Lenskart will care about.
  5. Help bot health: refusal rate and grounding failures by language. A jump in Kannada refusals is a drift signal too.
  6. Pipeline strip: Kafka events in the last minute, consumer lag, Elasticsearch doc count. Grey with "stream off" when the switch is off.
- Baseline history: a seed script writes about two weeks of synthetic checks so the charts have a shape. Every seeded row has `station = 'seed'` and the page labels it "synthetic baseline". Live demo scans show as today, on top.
- A "drift drill" button on the page, for the demo only: it inserts 5 low-confidence reads and rejects 3, so the alert fires on stage on purpose. Clearly labelled as a drill.
- Charts in plain SVG, drawn by our own code. No chart library, so nothing loads from a CDN on venue wifi.
- What stays out: a retraining loop. The page gets an "Export rejected reads" button (CSV of photo reads that a person rejected), and the slide says that file is the labelled set for retraining.

### Health and switches

- `/api/health` adds `kafka: connected | off | error` and `search: elastic | supabase`.
- New env vars: `KAFKA_ENABLED`, `KAFKA_BROKERS`, `KAFKA_USERNAME`, `KAFKA_PASSWORD`, `KAFKA_CA_CERT`, `SEARCH_BACKEND`, `ELASTIC_URL`, `ELASTIC_API_KEY`, `DRAIN_SECRET`.
- README and ARCHITECTURE_PLAN.md move these items from "slide only" to "built", with what is and is not tested.

## What Ranbir does himself (about 40 minutes)

Never paste keys into chat. Add them in Vercel, Project, Settings, Environment Variables.

0. First, the existing keys (OpenAI, Gemini, Supabase service role, LangSmith), redeploy, and check `/api/health`. This is not part of this plan, but it blocks everything.
1. Aiven: sign up at aiven.io (no card). Create a free Kafka service in the console. Turn on SASL if the free plan allows it, else download the client certificate and key. Create the three topics. Copy the service URI, user, password and the CA certificate into Vercel.
2. Elastic: start the 14 day trial at elastic.co (no card). Create a Serverless Elasticsearch project, AWS Mumbai if listed. Create an API key. Copy the endpoint URL and key into Vercel.
3. Set `DRAIN_SECRET` to any long random string.
4. Morning of 19 Dec: open the Aiven console and power the service on if it slept, then load the dashboard once so events flow.

## Order of steps

1. Base demo verified with real keys. Blocks everything else.
2. Drift dashboard on Supabase only (4 to 5 hours). Shippable on its own.
3. Elasticsearch hybrid search with fallback (2 to 3 hours). Needs Ranbir's Elastic key.
4. Kafka producer and drain consumer (3 hours). Needs Ranbir's Aiven keys.
5. End to end test on the live site, two rehearsals, new backup recording (1 to 2 hours).

Cut line: whatever is not passing on the live site by 18 Dec, 9 PM IST (the prep check) stays switched off and goes back to the slide. I push and deploy only after Ranbir says so, as with every change so far.

## Demo risk and fallback

| Risk | Chance | Fallback |
|---|---|---|
| Kafka service asleep or blocked by venue wifi | Medium | `KAFKA_ENABLED=false`. Pipeline strip shows "stream off". Say "events are in Postgres, the stream is the scale path" and move on. |
| Kafka connect adds delay to scans | Low | Publishing runs after the reply, with a 1.5 second cap. |
| Elasticsearch slow or trial issue | Low | Bot falls back to Supabase, then keyword. The answer still cites sources. |
| Dashboard shows nothing interesting | Medium without seed | Synthetic baseline plus the drift drill button. |
| A judge asks if the drift data is real | High | Say so plainly: baseline is synthetic and labelled, the scans from this demo are live. |
| Too many moving parts for a 2 minute slot | High | Keep the demo order: catch, bot, then dashboard for 15 seconds only if a technical judge asks. Pipeline strip is the proof Kafka and Elasticsearch are real. |

## Pitch line once built

"Every scan goes to Postgres and onto a Kafka stream. The stream feeds Elasticsearch, which the help bot searches. The drift page watches the AI's confidence and rejection rate per model and per language, and the rejected reads export as the next training set."
