# Speech for packing and store staff

The station and Saathi share a spoken-language selector. Choose English, Hindi or Kannada, then Listen for a single cue or Auto after scan for subsequent steps. The cue summarizes the action. Check the screen for the actual order ID, item codes and mismatch details. The store guide's Reply language controls answers separately. An installed voice may be required for dynamic replies.

The 26 fixed cues per language are synthetic clips created with eSpeak NG 1.52 at 151 words per minute. The corresponding text is in `voice/prompts.json`. Timing values in `voice/timing.json` are offsets and durations in seconds for each language's MP3 file. The journey service worker caches all three files for offline use. Load once online and wait for Saved on device. A browser may require a tap on Listen after a reload. Audio has no permission to advance a packing step.

To regenerate all three tracks after editing the cues, install FFmpeg and `espeakng-loader==0.2.4` in your build environment. Run `python scripts/build-voice.py`, commit the MP3 files with the timing map, and increment the offline cache version in `journey/sw.js`. The audio is signed 16-bit PCM before encoding. Keep silence gaps aligned to whole samples to avoid corrupting the next clip.

## Optional server speech

Set `SPEECH_ROLE_ARN` for a Vercel OIDC role trusted by the intended preview environment, and `SPEECH_REGION` for its AWS region (default ap-south-1). Enable synthesis only when approved and deploy again. Leave these settings unset to keep AWS speech off.

* `SPEECH_POLLY=1` requires `polly:SynthesizeSpeech`. Staff Q&A uses the Kajal neural voice for English and Hindi. Kannada uses device speech. The fixed instructions never call Polly.
* Scope the action to the chosen region. Keep preview access protection on. Protect the endpoints with staff authentication and spending controls before exposing them publicly.
* The original direct OpenAI and Gemini speech paths are separate optional integrations. See `/api/health` for configured speech services.

## Checks

Run `node --test tests/*.test.js`. Against a local server, run `python tests/instructions_browser.py` for offline instruction playback and `python tests/dictation_browser.py` to verify typed questions without microphone access. Neither test incurs AWS charges. Check speech accuracy with staff and background noise before real use.
