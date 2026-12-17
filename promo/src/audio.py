#!/usr/bin/env python3
"""
Ad Blocker promo — звук. Всё синтезируется с нуля (никаких семплов, поэтому без авторских прав).
  python3 src/audio.py [build/cues.json] [build]
Пишет build/music.wav (бит), build/sfx.wav (щелчки по таймкодам из cues.json) и build/mix.wav.
Озвучку добавляет mux.sh (если есть promo/voice.wav), музыка под голосом приглушается.
"""
import json, sys, pathlib
import numpy as np
from scipy.signal import butter, sosfilt
from scipy.io import wavfile

SR = 48000
ROOT = pathlib.Path(__file__).resolve().parent.parent
cues_path = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'build' / 'cues.json'
out = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'build'
data = json.loads(cues_path.read_text(encoding='utf-8'))
DUR = float(data['dur'])
K = float(data.get('k', 1))  # растяжение времени: темп музыки падает вместе с картинкой
N = int(DUR * SR)
rng = np.random.default_rng(7)


def tt(d):
    return np.arange(int(d * SR)) / SR


def env(d, a=0.002, decay=0.1):
    t = tt(d)
    return np.minimum(1, t / max(a, 1e-4)) * np.exp(-t / decay)


def filt(x, kind, f):
    sos = butter(2, f, btype=kind, fs=SR, output='sos')
    return sosfilt(sos, x)


def noise(d):
    return rng.standard_normal(int(d * SR))


def sweep(f0, f1, d, shape='sin'):
    t = tt(d)
    f = f0 * (f1 / f0) ** (t / d)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) if shape == 'sin' else np.sign(np.sin(ph))


def add(buf, x, t0, g=1.0):
    i = int(t0 * SR)
    if i >= len(buf) or i + len(x) <= 0:
        return
    if i < 0:
        x = x[-i:]; i = 0
    j = min(len(buf), i + len(x))
    buf[i:j] += g * x[: j - i]


def stereo(x, pan=0.0):
    l = np.cos((pan + 1) * np.pi / 4); r = np.sin((pan + 1) * np.pi / 4)
    return np.stack([x * l * 1.41, x * r * 1.41], 1)


# ------------------------------------------------------------------ звуковые эффекты
def s_click():
    n = filt(noise(0.04), 'highpass', 2500) * env(0.04, 0.0005, 0.006)
    b = np.sin(2 * np.pi * 1900 * tt(0.04)) * env(0.04, 0.0005, 0.012)
    th = np.sin(2 * np.pi * 140 * tt(0.06)) * env(0.06, 0.001, 0.015)
    th[: len(n)] += 0.55 * n / 0.5 + 0.35 * b / 0.5
    return 0.5 * th


def s_ping():
    t = tt(0.35)
    return (np.sin(2 * np.pi * 1320 * t) + 0.5 * np.sin(2 * np.pi * 1980 * t)) * env(0.35, 0.002, 0.09) * 0.45


def s_whoosh(d=0.4):
    x = noise(d)
    t = tt(d)
    lo = filt(x, 'bandpass', [300, 1800]); hi = filt(x, 'bandpass', [1800, 6000])
    k = t / d
    y = lo * (1 - k) + hi * k
    e = np.sin(np.pi * k) ** 1.5
    return y * e * 0.5


def s_boom():
    t = tt(0.9)
    b = sweep(110, 38, 0.9) * np.exp(-t / 0.35)
    n = filt(noise(0.9), 'lowpass', 900) * env(0.9, 0.001, 0.05)
    return 0.9 * b + 0.3 * n


def s_pop():
    return sweep(500, 950, 0.07) * env(0.07, 0.001, 0.025) * 0.6


def s_zip():
    d = 0.55
    x = filt(noise(d), 'bandpass', [1500, 7000]) * 0.3 + sweep(300, 2400, d, 'sq') * 0.06
    return x * np.minimum(1, tt(d) / 0.05) * (1 - tt(d) / d)


def s_thud2():
    a = np.sin(2 * np.pi * 75 * tt(0.22)) * env(0.22, 0.001, 0.07)
    c = s_click(); a[: len(c)] += 0.4 * c
    return a


def s_glitch():
    d = 0.22
    t = tt(d)
    sq = np.sign(np.sin(2 * np.pi * (220 + 600 * (np.floor(t * 40) % 3)) * t))
    crush = np.round(filt(noise(d), 'lowpass', 3000) * 4) / 4
    return (0.25 * sq + 0.2 * crush) * (np.floor(t * 60) % 2)


def s_tick():
    return np.sin(2 * np.pi * 3000 * tt(0.03)) * env(0.03, 0.0003, 0.006) * 0.5


def s_key():
    n = filt(noise(0.035), 'bandpass', [2500, 7000]) * env(0.035, 0.0003, 0.005)
    b = np.sin(2 * np.pi * 220 * tt(0.035)) * env(0.035, 0.0005, 0.008)
    return 0.6 * n + 0.25 * b


def s_ding():
    t = tt(1.2)
    return (np.sin(2 * np.pi * 1568 * t) + 0.6 * np.sin(2 * np.pi * 2349 * t) + 0.3 * np.sin(2 * np.pi * 3136 * t)) * env(1.2, 0.002, 0.35) * 0.35


def s_hum():
    d = 0.9
    t = tt(d)
    x = (np.sin(2 * np.pi * 110 * t) + 0.5 * np.sin(2 * np.pi * 220 * t) + 0.25 * np.sin(2 * np.pi * 330 * t))
    e = np.minimum(1, t / 0.25) * np.exp(-np.maximum(0, t - 0.25) / 0.25)
    return x * e * 0.22 + filt(noise(d), 'bandpass', [2000, 6000]) * e * 0.03


def s_swish():
    return s_whoosh(0.18) * 0.9


def s_riser():
    d = 1.45 * K
    t = tt(d)
    x = noise(d)
    out = np.zeros_like(x)
    # шум, открывающийся фильтром + растущий тон
    for k, (a, b) in enumerate([(200, 800), (800, 2500), (2500, 8000)]):
        out += filt(x, 'bandpass', [a, b]) * np.clip((t / d) * 3 - k, 0, 1)
    tone = sweep(55, 220, d, 'sq') * 0.08
    return (out * 0.18 + tone) * (t / d) ** 1.4


SFX = {'click': s_click, 'ping': s_ping, 'whoosh': s_whoosh, 'boom': s_boom, 'pop': s_pop, 'zip': s_zip,
       'thud': s_thud2, 'glitch': s_glitch, 'tick': s_tick, 'key': s_key, 'enter': lambda: s_key() * 1.6,
       'ding': s_ding, 'hum': s_hum, 'swish': s_swish, 'riser': s_riser}
cache = {}

sfx = np.zeros((N, 2))
for i, c in enumerate(data['cues']):
    if c['s'] not in cache:
        cache[c['s']] = SFX[c['s']]()
    x = cache[c['s']]
    pan = ((i * 37) % 11 - 5) / 20  # лёгкий разброс по панораме
    add(sfx, stereo(x, pan), c['t'], 0.55 * c['v'])

# ------------------------------------------------------------------ музыка (120 BPM, ля минор)
BPM = 120 / K  # 88 BPM при K = 60/44: удары совпадают с событиями в кадре
beat = 60 / BPM
GRID0 = 2.2 * K  # первый удар после «щелчка»
music = np.zeros((N, 2))


def kick():
    t = tt(0.4)
    return sweep(150, 45, 0.4) * np.exp(-t / 0.12) + 0.2 * filt(noise(0.4), 'lowpass', 2000) * env(0.4, 0.0005, 0.006)


def hat(open_=False):
    d = 0.25 if open_ else 0.06
    return filt(noise(d), 'highpass', 7000) * env(d, 0.0005, 0.07 if open_ else 0.015) * 0.35


def clap():
    d = 0.25
    x = filt(noise(d), 'bandpass', [900, 4000])
    e = np.zeros(int(d * SR))
    for o in (0, 0.012, 0.024):
        e += np.roll(env(d, 0.0005, 0.05), int(o * SR))
    return x * e * 0.25


def note(f, d, kind='bass'):
    t = tt(d)
    if kind == 'bass':
        saw = 2 * ((f * t) % 1) - 1
        x = filt(saw, 'lowpass', 520) + 0.6 * np.sin(2 * np.pi * f * t)
        e = np.minimum(1, t / 0.005) * np.exp(-t / 0.22)
        return x * e * 0.5
    # pad
    x = sum(2 * (((f * m) * t) % 1) - 1 for m in (1, 1.0045, 0.9955)) / 3
    x = filt(x, 'lowpass', 1400)
    e = np.minimum(1, t / 0.3) * np.minimum(1, (d - t) / 0.4)
    return x * e * 0.12


A2, F2, C3, G2 = 110.0, 87.31, 130.81, 98.0
prog = [(A2, [220, 261.63, 329.63]), (F2, [174.61, 220, 261.63]), (C3, [196, 261.63, 329.63]), (G2, [196, 246.94, 293.66])]
KICK, H, HO, CL = kick(), hat(), hat(True), clap()


def section(t):
    """0 — тишина, 1 — без бочки (брейк), 2 — полный бит."""
    if t < GRID0 - 0.01:
        return 0
    if 32.5 * K <= t < 35.5 * K:
        return 1
    if t >= 43.2 * K:
        return 0
    return 2


# дрон в хуке
d0 = tt(1.45 * K)
drone = (np.sin(2 * np.pi * 55 * d0) + 0.4 * np.sin(2 * np.pi * 110.5 * d0)) * np.minimum(1, d0 / 0.4) * 0.16
add(music, stereo(drone), 0.0)

nbeats = int((DUR - GRID0) / beat) + 1
for b in range(nbeats):
    t0 = GRID0 + b * beat
    sec = section(t0)
    bar = b // 4
    root, chord = prog[bar % 4]
    if sec == 0:
        continue
    if sec == 2:
        add(music, stereo(KICK), t0, 0.9)
        if b % 2 == 1:
            add(music, stereo(CL, 0.1), t0, 0.8)
        add(music, stereo(H, 0.3), t0 + beat / 2, 0.9)
        if b % 4 == 3:
            add(music, stereo(HO, -0.3), t0 + beat / 2, 0.6)
    # бас восьмыми
    for e in range(2):
        add(music, stereo(note(root if e == 0 else root * 2, beat / 2, 'bass')), t0 + e * beat / 2, 0.9 if sec == 2 else 0.5)
    if b % 4 == 0:
        dur = 4 * beat
        for i, f in enumerate(chord):
            add(music, stereo(note(f, dur, 'pad'), (i - 1) * 0.5), t0, 1.0 if sec == 2 else 1.4)

# сайдчейн: бочка приглушает бас и пэд
sc = np.ones(N)
for b in range(nbeats):
    t0 = GRID0 + b * beat
    if section(t0) == 2:
        i = int(t0 * SR)
        d = tt(0.25)
        g = 1 - 0.55 * np.exp(-d / 0.08)
        j = min(N, i + len(g)); sc[i:j] = np.minimum(sc[i:j], g[: j - i])
music *= sc[:, None]
# финальный аккорд
fin = sum(note(f, 1.4, 'pad') for f in (220, 261.63, 329.63, 440)) * 1.6
add(music, stereo(fin), DUR - 1.4)
# плавный конец
fade = np.ones(N); fl = int(0.35 * SR); fade[-fl:] = np.linspace(1, 0, fl)
music *= fade[:, None]; sfx *= fade[:, None]


def norm(x, peak):
    m = np.abs(x).max()
    return x / m * peak if m > 0 else x


music = norm(music, 0.5)
sfx = norm(sfx, 0.8)
mix = music * 0.75 + sfx * 0.9
mix = np.tanh(mix * 1.1) / np.tanh(1.1)
out.mkdir(parents=True, exist_ok=True)
for name, x in (('music', music), ('sfx', sfx), ('mix', mix)):
    wavfile.write(out / f'{name}.wav', SR, (np.clip(x, -1, 1) * 32767).astype(np.int16))
print('audio ok:', out)
