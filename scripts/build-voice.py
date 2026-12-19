"""Render the three offline cue tracks locally. See docs/speech.md for setup."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import numpy as np
import onnxruntime as ort
import pyloudnorm as pyln
from kokoro_onnx import Kokoro

VOICE = Path(__file__).resolve().parents[1] / "voice"
RATE = 24000
METER = pyln.Meter(RATE)
GAP = np.zeros(RATE // 4, dtype="<f4")


def english(root):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    session = ort.InferenceSession(str(root / "model.onnx"), options, providers=["CPUExecutionProvider"])
    model = Kokoro.from_session(session, str(root / "voices.bin"))

    def speak(_key, text):
        audio, rate = model.create(text, voice="af_heart", speed=1.0, lang="en-us")
        if rate != RATE:
            raise ValueError("Unexpected Kokoro sample rate")
        return audio

    return speak


def indic(folder, voice):
    from indic_tiny_tts import TinyTTSOnnx
    model = TinyTTSOnnx(folder, threads=1)
    if model.sample_rate != RATE:
        raise ValueError("Unexpected Indic sample rate")
    # Reproduce the takes selected in transcript checks, especially left and right.
    seeds = {
        "hi": {"badLeft": 7, "frame": 1, "held": 25},
        "kn": {"order": 1, "right": 1, "badLens": 7, "held": 1, "invalid": 7},
    }[model.lang]
    return lambda key, text: model.synthesize(text, voice=voice, seed=seeds.get(key, 42))


def master(audio):
    # Preserve quiet consonants and leave room for differences in MP3 decoder delay.
    active = np.flatnonzero(np.abs(audio) > 0.001)
    if not active.size or not np.isfinite(audio).all():
        raise ValueError("Invalid or silent clip")
    clip = audio[max(0, active[0] - RATE // 12):active[-1] + RATE // 8].astype(float)
    level = METER.integrated_loudness(clip)
    if not np.isfinite(level) or len(clip) < RATE // 2:
        raise ValueError("Missing speech")
    clip *= 10 ** ((-18 - level) / 20)
    # Limit occasional peaks without compressing the rest of the phrase.
    high = np.abs(clip) > 0.65
    clip[high] = np.sign(clip[high]) * (0.65 + 0.18 * np.tanh((np.abs(clip[high]) - 0.65) / 0.18))
    return np.pad(clip, (RATE // 16, RATE // 10)).astype("<f4")


def render(prompts, index, speak, target):
    times, parts, cursor = {}, [], 0
    for key, lines in prompts.items():
        clip = master(speak(key, lines[index]))
        times[key] = [round(n / RATE, 6) for n in (cursor, len(clip))]
        parts.extend((clip, GAP))
        cursor += len(clip) + len(GAP)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE),
                    "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", "80k", target],
                   input=np.concatenate(parts).tobytes(), check=True)
    print(f"{target.name}  {len(times)} cues  {cursor/RATE:.2f} seconds", flush=True)
    return times


def build(root):
    sys.path.insert(0, str(root / "hindi"))
    prompts = json.loads((VOICE / "prompts.json").read_text(encoding="utf8"))
    # Finish every language before replacing any published audio or its timing map.
    with TemporaryDirectory(dir=VOICE) as tmp:
        out = Path(tmp)
        times = {
            "en": render(prompts, 0, english(root), out / "en.mp3"),
            "hi": render(prompts, 1, indic(root / "hindi", "female"), out / "hi.mp3"),
            "kn": render(prompts, 2, indic(root / "kannada", "male"), out / "kn.mp3"),
        }
        (out / "timing.json").write_text(json.dumps(times, separators=(",", ":")) + "\n")
        for path in out.iterdir():
            path.replace(VOICE / path.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("model_dir", type=Path)
    build(parser.parse_args().model_dir.resolve())
