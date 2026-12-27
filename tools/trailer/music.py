"""The beat of the trailer, made from scratch: 40 seconds at 120 beats a minute, so a bar lasts two seconds.

blender -b --factory-startup --python tools/trailer/music.py -- <out.wav>   (or any Python with numpy)
"""
import sys
import wave

import numpy as np

RATE, LENGTH, BEAT = 48000, 40.0, 0.5
DROP, REST, END = 2.0, 30.0, 36.0
rng = np.random.default_rng(7)
t_all = np.arange(int(RATE * LENGTH)) / RATE
mix = np.zeros((len(t_all), 2))


def add(at, sound, gain=1.0, pan=0.0):
    i = int(at * RATE)
    n = min(len(sound), len(mix) - i)
    if n > 0:
        mix[i:i + n, 0] += sound[:n] * gain * (1 - max(0, pan))
        mix[i:i + n, 1] += sound[:n] * gain * (1 + min(0, pan))


def t(seconds):
    return np.arange(int(RATE * seconds)) / RATE


def low(x, cutoff):
    """One-pole low-pass, in the frequency domain."""
    f = np.fft.rfftfreq(len(x), 1 / RATE)
    return np.fft.irfft(np.fft.rfft(x) / np.sqrt(1 + (f / cutoff) ** 4), len(x))


def kick():
    s = t(0.32)
    return np.sin(2 * np.pi * (48 * s + 5.2 * (1 - np.exp(-s * 34)))) * np.exp(-s * 9)


def noise(seconds, decay, cutoff):
    s = t(seconds)
    n = rng.standard_normal(len(s))
    return (n - low(n, cutoff)) * np.exp(-s * decay)


def bass(freq, seconds):
    s = t(seconds)
    saw = sum(np.sin(2 * np.pi * freq * k * s) / k for k in range(1, 9))
    return low(saw, 420) * np.minimum(1, s * 200) * np.exp(-s * 5)


def chord(freqs, seconds, bright):
    s = t(seconds)
    x = sum(np.sin(2 * np.pi * f * d * k * s + k) / k ** 1.3 for f in freqs for d in (0.997, 1.004) for k in range(1, 6))
    return low(x, bright) * np.minimum(1, s * 120) * np.exp(-s * 7)


NOTE = lambda n: 55 * 2 ** (n / 12)
ROOTS = [0, 0, 3, -2]
K, HAT, OPEN, CLAP = kick(), noise(0.06, 70, 7000), noise(0.22, 16, 6000), noise(0.2, 22, 1200)

# A hum that opens up while the lights count down, and again before the end.
for start, end in ((0.0, DROP), (REST - 2, REST)):
    s = t(end - start)
    rise = s / s[-1]
    add(start, (low(rng.standard_normal(len(s)), 2500) * rise ** 2) * 0.9 + np.sin(2 * np.pi * np.cumsum(110 + 330 * rise ** 2) / RATE) * rise * 0.12, 0.5)

beat = 0
at = DROP
while at < END - 0.01:
    bar = int((at - DROP) // 2)
    root = ROOTS[(bar // 2) % 4]
    quiet = REST - 2 <= at < REST
    if not quiet:
        add(at, K, 0.95)
        if beat % 2:
            add(at, CLAP, 0.34)
        add(at + BEAT / 2, OPEN, 0.2, 0.2)
        for k, step in enumerate((0, 0, 12, 0)):
            if k:
                add(at + k * BEAT / 4, bass(NOTE(root + step), 0.16), 0.42)
    for k in range(4):
        add(at + k * BEAT / 4, HAT, 0.09 if k % 2 else 0.13, -0.3)
    if beat % 4 in (0, 1) and at >= DROP + 4:
        minor = [NOTE(root + n) * 4 for n in (0, 3, 7, 10)]
        bright = 900 + 1800 * min(1, (at - DROP) / 24)
        add(at + BEAT * 0.75, chord(minor, 0.5, bright), 0.085)
        add(at + BEAT * 1.125, chord(minor, 0.5, bright * 0.7), 0.05, 0.4)
    beat += 1
    at += BEAT
# The last word.
s = t(4.0)
add(END, kick(), 1.0)
add(END, sum(np.sin(2 * np.pi * NOTE(n) * 2 * s) for n in (0, 7, 12, 15)) * np.exp(-s * 1.1) * 0.12)
add(END, noise(2.5, 1.8, 3000), 0.12)

mix = np.tanh(mix * 1.1)
mix *= 0.85 / np.abs(mix).max()
fade = np.minimum(1, (LENGTH - t_all) / 0.8)
data = (mix * fade[:, None] * 32767).astype('<i2')
with wave.open(sys.argv[-1], 'wb') as f:
    f.setnchannels(2)
    f.setsampwidth(2)
    f.setframerate(RATE)
    f.writeframes(data.tobytes())
print('MUSIC', data.shape)
