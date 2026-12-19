# Model setup and verification

## Choose a server

Run `npm ci` with Node 22 or newer. Start the local web app with `node scripts/dev-server.mjs 3000`. Open `/journey/index.html` and wait for **Saved on device** on every demo device. The local station, SKU reader, Tesseract and store guide shortcuts work without credentials.

For Vercel, deploy the repository root from the branch containing this file. Check the deployment commit before recording. Use the project’s Environment Variables settings for the relevant Preview or Production environment. Redeploy after changes. Keep keys out of public variables, the repository, screenshots and browser code. Protect paid endpoints with host access controls, request limits and provider budgets before exposing them.

## Bedrock first

Both inference profiles below answered a short store topic request through Bedrock Converse in us-east-1 on 19 December 2026. This verified the connected AWS account. Each app runtime needs its own credentials.

| Server variable | Value |
| --- | --- |
| BEDROCK_REGION | us-east-1 |
| BEDROCK_CLAUDE_MODEL_ID | us.anthropic.claude-haiku-4-5-20251001-v1:0 |
| BEDROCK_GPT_MODEL_ID | us.openai.gpt-5.4 |

Claude image requests use Bedrock InvokeModel with the native Messages format. Text routes use Converse. A live test sent a synthetic label using the app-generated InvokeModel request through AWS Core. Replaying the live response in the packing graph read LNS-BLU-175 and blocked order ORD-1042, which required LNS-BLU-125. This exercised the payload and decision logic separately from Vercel authentication.

On Vercel set `BEDROCK_ROLE_ARN` for the selected Preview branch to use Vercel OIDC and a 15-minute AWS session. Scope the role trust to the exact team issuer, audience and preview subject for this project. The default Vercel subject covers all preview branches in the project. Restrict `bedrock:InvokeModel` to the chosen profiles and their destination models. No static AWS keys are required.

Without a role ARN, the AWS SDK uses its default credential chain. Prefer a workload role with limited Bedrock invocation permissions. Where temporary credentials are needed, configure AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_SESSION_TOKEN together in the server secret settings. Renew before expiration. Inference profiles require access to the profile and the destination model resources. No AWS credentials are copied from chat connections to the app.

Automatic routing tries Bedrock Claude, Bedrock GPT, direct Claude, direct GPT and finally the optional local topic service. Only configured routes are attempted. A preference moves a route to the front. Local CPU and local rules selections stay local. Store topic selection limits each request to 3.5 seconds within an 8.2 second budget. The original packing station uses Claude via Bedrock, direct Claude or direct GPT for vision. Its help graph uses configured cloud routes. The original audio endpoints and embeddings have separate provider requirements.

## Optional direct APIs and database

| Variable | Purpose |
| --- | --- |
| ANTHROPIC_API_KEY | Direct Claude Messages API |
| ANTHROPIC_MODEL | Optional override for claude-haiku-4-5-20251001 |
| OPENAI_API_KEY | Direct GPT Responses API, embeddings and original voice features |
| OPENAI_MODEL | Optional override for gpt-4.1-mini |
| SUPABASE_URL | Project URL |
| SUPABASE_SERVICE_ROLE_KEY | Server-only database access |

Prefer a dedicated `SUPABASE_SECRET_KEY` stored as a sensitive server variable. The older service role key takes precedence if both are set. For a new demo database, apply `supabase/schema.sql`, `supabase/002_drift.sql`, `supabase/003_trace.sql`, `supabase/journey.sql` and `supabase/004_access.sql` in order. Existing projects should apply only the missing changes. Check Data API grants for the server role and leave row-level security enabled. Without Supabase, the dev server stores activity in process memory. Serverless instances can have separate histories. Browser records remain local to each device. Use synthetic data. Typed questions go to configured providers and may enter LangSmith if enabled. The store app sends the question and provider choice without attaching the order record. Browser route logs contain route names, IDs and durations.

## Optional local language model

The CPU service classifies store questions. It has no access to the dispatch decision. It uses the [Qwen2.5 0.5B Instruct GGUF quantization](https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/tree/41ba88dbac95fed2528c92514c131d73eb5a174b) and a constrained output grammar. It binds to loopback and serves one request at a time. Use these Linux commands from the repository root. Keep the model and native dependency outside the app root.

```sh
mkdir -p ../saathi-local
cp scripts/local-topic.mjs ../saathi-local/
cd ../saathi-local
npm install --prefix . node-llama-cpp@3.22.4
curl -fL 'https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/41ba88dbac95fed2528c92514c131d73eb5a174b/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf' -o saathi.gguf
echo '6eb923e7d26e9cea28811e1a8e852009b21242fb157b26149d3b188f3a8c8653  saathi.gguf' | sha256sum -c -
node local-topic.mjs ./saathi.gguf
```

In another terminal from the repository root, run the following commands.

```sh
LOCAL_LLM_URL=http://127.0.0.1:3217/topic node scripts/dev-server.mjs 3000
```

The local service is available only to the web server on this machine. A Vercel function cannot reach this loopback URL. With no network the phone uses local rules and the bundled multilingual guide.

## Check the path in use

1. Open `/api/health`. The `routes` and `vision` fields report configuration only.
2. Generate a progressive order, complete the three scans and receive the package. In Store, select Model routing. Choose a configured route and ask “Explain progressive lenses”.
3. Open Architecture, then Agents and runs. Inspect the provider, elapsed time, guard result and run ID. A failed route may fall back to a different provider or to rules. An entry marked local rules means the model did not supply the final topic.
4. Run `node --test tests/*.test.js` for automated logic and simulated provider contract checks. With the server running, use `python tests/journey_browser.py`, `python tests/ocr_browser.py` and `python tests/qr_batch.py` for browser checks. With Qwen enabled locally, use `python tests/local_router.py`. See [OCR training](../ocr/README.md) for the separate benchmark.
