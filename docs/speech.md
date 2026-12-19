# Speech for packing and store staff

The station and Saathi share a spoken-language selector. Choose English, Hindi or Kannada, then Listen for a single cue or Auto after scan for subsequent steps. The cue summarizes the action. Check the screen for the actual order ID, item codes and mismatch details. The store guide's Reply language controls answers separately. The language selector for Staff Q&A controls the response, independent of the input script.

## Spoken answers

Ask a question in English, Hindi or Kannada, including Hindi and Kannada written with English letters. The packing assistant normalizes the question for English document search and checks order references before retrieval. For example, try `laal screen aaye to kya karu` or `kempu screen bandre enu madbeku`. Both ask what to do when the red screen appears.

Typed answers play automatically where supported. Tap **Read aloud** or **Tap to play** if the browser needs a gesture. For Hindi and Kannada the server synthesizes the answer with the same Indic Tiny TTS voices as the scan instructions. English prefers a matching system voice. If synthesis fails or the local models are missing, [eSpeak NG via Echogarden](https://www.npmjs.com/package/@echogarden/espeak-ng-emscripten) (GPL-3.0) provides a lower-quality backup. No paid speech API is required. Vercel runs the speech model on CPU. Document search and server speech require a connection. Store guide shortcuts work offline, with speech when an offline device voice is available. Replays reuse audio held in memory on the current page.

Vercel installs the two verified model bundles automatically. For local development, run `npm ci` and `npm run voices` from the repository root. This installs approximately 122 MiB of weights under `node_modules/saathi-voices`. To reuse files from the offline build, set `INDIC_MODELS` to the model directory before running the command. Start `node scripts/dev-server.mjs 3793`, then run `python tests/reply_browser.py` in a separate shell to exercise Hindi and Kannada playback with synthetic questions. The test requires Chromium and Playwright.

## Offline instructions

All 78 recordings are bundled. The 26 actions in `voice/prompts.json` each have English, Hindi and Kannada captions. The browser plays just the matching segment of one language track, using offsets and lengths in seconds from `voice/timing.json`. Switching languages stops the previous instruction. Fixed cues require no speech service, device voices, model download at runtime or per-use charge. Audio never advances an order or authorizes a handover.

1. Open the [journey](../journey/index.html) or [packing station](../index.html) online over HTTPS or localhost. Wait for **Saved on device · 3 voices** on each screen you plan to use offline.
2. Choose a language and tap **Listen**. Enable **Auto after scan** for subsequent steps. A browser may need another tap after a reload.
3. Disconnect, reload and switch languages. The static files, including all three tracks, remain available in that browser profile while site storage is retained. Cloud sync and live questions need connectivity.
4. When upgrading a previously cached version, open the page online, let the new files download, then close all tabs for that site and reopen it. An active tab keeps its matching audio and timing map until closed.

## Voice credits

* English uses [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) with `af_heart`, via [Kokoro ONNX v1.0](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0) (Apache 2.0 weights). eSpeak NG supplies phonemes during the build.
* Hindi uses the female voice of [Indic Tiny TTS Hindi](https://huggingface.co/sulabhkatiyar/indic-tiny-tts-hindi). Kannada uses the male voice of [Indic Tiny TTS Kannada](https://huggingface.co/sulabhkatiyar/indic-tiny-tts-kannada). Sulabh Katiyar released the acoustic models under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and the runtime under MIT.
* Both selected Indic voices were trained on [AI4Bharat Rasa](https://huggingface.co/datasets/ai4bharat/Rasa) (CC BY 4.0). Credit goes to Praveen Srinivasa Varadhan, Ashwin Sankar, Giri Raju and Mitesh M. Khapra, *Rasa: Building Expressive Speech Synthesis Systems for Indian Languages in Low-resource Settings*, INTERSPEECH 2024. The Indic models use [Vocos](https://huggingface.co/charactr/vocos-mel-24khz) (MIT).
* The build uses unmodified pretrained models to synthesize the fixed text locally. It trims silence, adjusts each clip toward −18 LUFS, limits peaks, adds silence around boundaries and encodes 24 kHz mono MP3 at 80 kbps. Only the finished audio and timing data ship to browsers.

## Rebuild

Use Python 3.12 in a clean virtual environment with curl and FFmpeg (libmp3lame). Keep the weights and build environment outside the repository. The fetch step verifies the pinned model files and the bundled Indic Python runtime using SHA-256 digests. The render step runs on CPU without network access.

```sh
python -m pip install -r scripts/voice-requirements.txt
python scripts/fetch-voice-models.py ../saathi-voice-models
python scripts/build-voice.py ../saathi-voice-models
```

After editing prompts, regenerate all tracks, commit them with their timing map and bump the cache version in `journey/sw.js`. The packing station imports that same worker with a separate scope and cache.

## Optional server speech

Set `SPEECH_ROLE_ARN` for a Vercel OIDC role trusted by the intended preview environment, and `SPEECH_REGION` for its AWS region (default ap-south-1). Enable synthesis only when approved and deploy again. Leave these settings unset to keep AWS speech off.

* `SPEECH_POLLY=1` requires `polly:SynthesizeSpeech`. The optional Polly endpoint uses the Kajal neural voice for English and Hindi. The staff interfaces request the device fallback separately. The fixed instructions never call Polly.
* Scope the action to the chosen region. Keep preview access protection on. Protect the endpoints with staff authentication and spending controls before exposing them publicly.
* The original direct OpenAI and Gemini speech paths are separate optional integrations. See `/api/health` for configured speech services.

## Checks

Run `node --test tests/*.test.js`. Against a local server, run `python tests/instructions_browser.py` for all 78 offline playback and caption checks, scan flows and station reloads and `python tests/dictation_browser.py` to verify typed questions without microphone access. Neither test incurs AWS charges. Check speech accuracy with staff and background noise before real use.
