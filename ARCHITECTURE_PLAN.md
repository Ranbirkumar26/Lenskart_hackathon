# Packing Check v2: agents, eval, RAG and voice

Status on 17 Dec 2026: everything marked Built is coded, tested locally with mocked AI, and deployed. It still needs real API keys. "Built" means it really runs on 19 Dec. "Slide" means it only appears on the architecture slide.

## Demo order

1. The packing catch: a wrong lens gets blocked, and a torn label is read by the AI.
2. The bot (30 seconds): a store staffer holds the mic and asks in Hindi or Kannada why order 1043 was blocked. The bot answers out loud in that language and cites the SOP and the check log.
3. If a technical judge wants more, show the LangSmith trace for that run, then the supervisor page, then the slide.

## Built

| Piece | How it works | Notes |
|---|---|---|
| Agent graph | LangGraph.js in a Vercel function, `/api/check` | One graph run per scan, traced in LangSmith |
| Intake agent | Cleans up barcode, typed or photo input | No AI |
| Vision agent | Reads a torn label with OpenAI, then Gemini, then OCR on the phone | Timeouts and provider fallback |
| Rules agent | Compares the item to the order | Fixed rules. The model never decides pass or fail, and that is the main guardrail |
| Eval agent | Scores confidence: barcode 1.0, exact AI read 0.95, fuzzy AI read 0.6 | Under 0.85 goes to a person |
| Human review | A review-queue node in Supabase. The supervisor approves or rejects and the station polls | Not a LangGraph interrupt. The production version is an interrupt with a Postgres checkpointer |
| Drift (simple) | Share of reviewed AI reads that were rejected. Alert above 20%, after at least 3 reviews | Shown on the supervisor page |
| Drift dashboard | `drift.html`: rejection rate by day, certainty against baseline, readers side by side, most swapped items, bot refusals by language, pipeline strip, drill and export | Baseline is synthetic and labelled. Built 18 Dec |
| Kafka stream | Aiven free Kafka. Checks, reviews and questions are published after the reply. A drain endpoint moves them into Elasticsearch | Behind `KAFKA_ENABLED`. Postgres stays the source of truth |
| Elasticsearch | Hybrid SOP search (BM25 plus kNN, RRF) for the bot, and the indexed event stream | Behind `SEARCH_BACKEND`. Falls back to Supabase, then keyword |
| Guardrails | Input checks and size limits, a vision prompt that ignores instructions printed on labels, RAG refusal, fixed refusal text | |
| Tracing | LangSmith traces every check and every answer. The bot shows the run id | Needs the LANGSMITH_* env vars |
| Storage | Supabase Postgres with pgvector (free tier, Mumbai). Tables `checks` and `docs`, plus `match_docs` for vector and keyword search merged by rank | Falls back to memory with no keys |
| RAG bot | Normalise the question, search SOPs and the check log, answer with citations, have a second model check it, then translate or refuse | |
| Languages | English, Hindi, Kannada | |
| Voice | Hold to talk. Speech-to-text with gpt-transcribe (Gemini fallback). Speech out with gpt-4o-mini-tts, then Gemini TTS, then the phone's voice | Kannada quality untested |

## Slide only, not built

- A long-running Kafka consumer service (today a drain endpoint does the job) and a stream per store
- The retraining loop itself (the export of rejected reads is built)
- Multi-store rollout with logins and roles, and a lens power check against the prescription
- A RAG agent that can call the real order system

## Left before 19 Dec

1. Ranbir adds the keys in Vercel and redeploys.
2. Check `/api/health`, then try a real photo read, a Kannada voice question and a LangSmith trace.
3. Two rehearsals on the real phone, and a backup screen recording.

## Risks

- Venue wifi. Only scanning and OCR work without a network, and the backup video covers the rest.
- How Kannada sounds is unknown until the keys are in.
- Model ids can change. Each one has an env var override.
