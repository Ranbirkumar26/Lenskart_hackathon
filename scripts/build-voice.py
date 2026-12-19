"""Generate the offline instruction tracks with espeakng-loader and ffmpeg."""
import ctypes as c
import json
from pathlib import Path
import subprocess
import sys

from espeakng_loader import get_data_path, load_library

voice = Path(__file__).resolve().parents[1] / 'voice'
engine = load_library()
rate = engine.espeak_Initialize(2, 0, bytes(Path(get_data_path()).parent), 0)
if rate <= 0:
    raise RuntimeError('Unable to initialize eSpeak NG')

# All offsets and gaps are counts of whole 16-bit samples, including at 22050 Hz.
samples = bytearray()
width = c.sizeof(c.c_int16)


@c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_int, c.c_void_p)
def collect(data, count, _events):
    if data:
        samples.extend(c.string_at(data, count * width))
    return 0


engine.espeak_SetSynthCallback(collect)


def speak(text, lang):
    samples.clear()
    if engine.espeak_SetVoiceByName(lang.encode()) or engine.espeak_SetParameter(1, 151, 0):
        raise RuntimeError(f'Missing speech settings for {lang}')
    buf = c.create_string_buffer(text.encode())
    if engine.espeak_Synth(buf, c.c_size_t(len(buf)), 0, 1, 0, 1, None, None) or len(samples) < rate:
        raise RuntimeError(f'Unable to speak {text}')
    return samples


prompts = json.loads((voice / 'prompts.json').read_text(encoding='utf8'))
times = {}
for index, language in enumerate(('en', 'hi', 'kn')):
    raw = bytearray()
    times[language] = {}
    for key, lines in prompts.items():
        clip = speak(lines[index], language)
        times[language][key] = [round((n // width) / rate, 5) for n in (len(raw), len(clip))]
        raw.extend(clip)
        raw.extend(bytes((rate // 4) * width))
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16' + ('le' if sys.byteorder == 'little' else 'be'),
                    '-ar', str(rate), '-ac', '1', '-i', '-', '-b:a', '48k', voice / (language + '.mp3')],
                   input=raw, check=True)
(voice / 'timing.json').write_text(json.dumps(times, separators=(',', ':')) + '\n')
