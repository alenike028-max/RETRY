"""Records the co-driver with Kokoro, an open speech model (Apache 2.0) that runs offline.

pip install kokoro-onnx soundfile imageio-ffmpeg
python build_voice.py <lines.json> <model.onnx> <voices.bin> <out folder> [it|en] [voice]

Writes one MP3 per language and an index with the start and the length of each line.
"""
import json
import re
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
from kokoro_onnx import Kokoro

VOICES = {"it": ("im_nicola", "it"), "en": ("bm_george", "en-gb")}
GAP = 0.12


def spoken(line):
    """What to pronounce for a written line."""
    line = re.sub(r"\b[A-Z]\. (?=[A-Z])", "", line)
    line = re.sub(r"\s*\(([^)]*)\)", r", \1,", line).replace(",.", ".").replace(",,", ",")
    line = line.replace("’", "'")
    return line if line[-1] in ".!?" else line + "."


def pace(line):
    words = len(line.split())
    if len(line) < 38 and line[0].islower():
        return 1.3 if " " in line else 1.12
    return 1.18 if words < 12 else 1.08


def trim(wave, rate):
    loud = np.abs(wave) > 0.012
    if not loud.any():
        return wave
    first, last = np.argmax(loud), len(wave) - np.argmax(loud[::-1])
    wave = wave[max(0, first - int(rate * 0.015)):last + int(rate * 0.05)].copy()
    fade = int(rate * 0.012)
    wave[:fade] *= np.linspace(0, 1, fade)
    wave[-fade:] *= np.linspace(1, 0, fade)
    level = np.sqrt((wave[np.abs(wave) > 0.02] ** 2).mean())
    return np.tanh(wave * 0.16 / level * 1.1) / 1.1


def main():
    lines, model, voices, out, *rest = sys.argv[1:]
    lines = json.load(open(lines, encoding="utf8"))
    kokoro = Kokoro(model, voices)
    for language in rest[:1] or list(VOICES):
        voice, accent = VOICES[language]
        voice = rest[1] if len(rest) > 1 else voice
        parts, index, at = [], {}, 0
        for line in lines[language]:
            wave, rate = kokoro.create(spoken(line), voice=voice, speed=pace(line), lang=accent)
            wave = trim(wave, rate)
            index[line] = [round(at / rate, 3), round(len(wave) / rate, 3)]
            silence = np.zeros(int(rate * GAP))
            parts += [wave, silence]
            at += len(wave) + len(silence)
        sound = np.concatenate(parts).astype(np.float32)
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
        subprocess.run([ffmpeg, "-y", "-v", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-", "-b:a", "48k", f"{out}/{language}.mp3"], input=sound.tobytes(), check=True)
        json.dump(index, open(f"{out}/{language}.json", "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print(language, voice, len(index), "lines", round(at / rate), "s")


main()
