"""
pumpbubble.fun — cinematic score. 128 BPM, F minor, 34 bars, 48 kHz stereo.

    python3 marketing/cinematic/score.py   -> marketing/cinematic/out/score.wav

Every sound is synthesised here (no samples, nothing to license). The structure
follows SCENARIO.md bar for bar: intro 0-4, build 4-8, groove 8-16 with a riser
into the drop at 16, drop 16-24, lighter groove 24-27, breakdown 27-29, final hit
at 29, tail to 34.
"""
import os
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

SR = 48000
BPM = 128
BEAT = 60 / BPM
BAR = BEAT * 4
BARS = 34
DUR = BARS * BAR + 1.5
N = int(DUR * SR)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'out')
rng = np.random.default_rng(11)

L = np.zeros(N)
R = np.zeros(N)
REV_L = np.zeros(N)  # reverb send
REV_R = np.zeros(N)
SIDE = np.ones(N)    # sidechain gain, carved by kicks


def mtof(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def tb(bar, beat=0.0):
    return (bar * 4 + beat) * BEAT


def lp(x, f, order=2):
    return sosfilt(butter(order, min(f, SR / 2 - 100) / (SR / 2), 'low', output='sos'), x)


def hp(x, f, order=2):
    return sosfilt(butter(order, f / (SR / 2), 'high', output='sos'), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo / (SR / 2), hi / (SR / 2)], 'band', output='sos'), x)


def add(t, sig, gain=1.0, pan=0.0, rev=0.0, duck=False):
    i = int(t * SR)
    if i >= N:
        return
    sig = sig[: N - i] * gain
    if duck:
        sig = sig * SIDE[i:i + len(sig)]
    lg, rg = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    L[i:i + len(sig)] += sig * lg * 1.414
    R[i:i + len(sig)] += sig * rg * 1.414
    if rev:
        REV_L[i:i + len(sig)] += sig * lg * rev
        REV_R[i:i + len(sig)] += sig * rg * rev


def tt(d):
    return np.arange(int(d * SR)) / SR


def saw(f, d, phase=0.0):
    t = tt(d)
    if np.isscalar(f):
        ph = f * t + phase
    else:
        ph = np.cumsum(f) / SR + phase
    return 2 * (ph % 1.0) - 1


def env(d, a=0.005, dec=0.2, s=0.6, r=0.1):
    n = int(d * SR)
    e = np.ones(n) * s
    na, nd, nr = int(a * SR), int(dec * SR), int(r * SR)
    e[:na] = np.linspace(0, 1, na) if na else e[:na]
    if nd:
        e[na:na + nd] = np.linspace(1, s, len(e[na:na + nd]))
    if nr:
        e[-nr:] *= np.linspace(1, 0, len(e[-nr:]))
    return e


# ------------------------------------------------------------------ voices
def kick(big=False):
    d = 0.55 if big else 0.38
    t = tt(d)
    f = 45 + 110 * np.exp(-t * 28)
    ph = np.cumsum(f) / SR
    body = np.sin(2 * np.pi * ph) * np.exp(-t * (6 if big else 9))
    click = hp(rng.standard_normal(len(t)), 2500) * np.exp(-t * 300) * 0.3
    return np.tanh((body + click) * 1.6)


def clap():
    d = 0.35
    t = tt(d)
    n = bp(rng.standard_normal(len(t)), 900, 4000)
    e = np.zeros(len(t))
    for o in (0, 0.011, 0.022):
        i = int(o * SR)
        e[i:] += np.exp(-(t[: len(t) - i]) * 40)
    e += np.exp(-t * 12) * 0.35
    return n * e * 0.6


def hat(open_=False):
    d = 0.25 if open_ else 0.06
    t = tt(d)
    return hp(rng.standard_normal(len(t)), 7000) * np.exp(-t * (12 if open_ else 70)) * 0.35


def snare():
    t = tt(0.25)
    tone = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25)
    n = bp(rng.standard_normal(len(t)), 1500, 8000) * np.exp(-t * 18)
    return (tone * 0.5 + n * 0.8) * 0.7


def supersaw(m, d, voices=7, detune=0.18, cut=3000, a=0.01, r=0.3, s=0.8):
    out = np.zeros(int(d * SR))
    for v in range(voices):
        dt = (v - (voices - 1) / 2) / ((voices - 1) / 2) * detune
        out += saw(mtof(m + dt), d, phase=rng.random())
    out /= voices
    return lp(out, cut) * env(d, a, 0.2, s, r)


def pluck(m, d=0.22, cut=4500):
    t = tt(d)
    x = saw(mtof(m), d) * 0.6 + saw(mtof(m + 12.07), d) * 0.3
    x = lp(x, cut) * np.exp(-t * 14)
    return x


def bass(m, d):
    t = tt(d)
    x = saw(mtof(m), d) * 0.7 + np.sin(2 * np.pi * mtof(m - 12) * t) * 0.8
    x = lp(x, 900) * env(d, 0.004, 0.08, 0.8, 0.04)
    return np.tanh(x * 1.5)


def braam(root, d=1.6):
    """Low brass-like stack, filter opening, distorted: the trailer hit."""
    t = tt(d)
    x = np.zeros(len(t))
    for m, g in ((root - 12, 1.0), (root, 0.8), (root + 7, 0.5), (root + 12, 0.35)):
        for k in range(5):
            x += saw(mtof(m + (k - 2) * 0.12), d, phase=rng.random()) * g
    # opening filter, chunked
    out = np.zeros(len(t))
    ch = 2048
    for i in range(0, len(t), ch):
        f = 200 + 2600 * min(1, (i / SR) / 0.35) * np.exp(-(i / SR) * 1.4)
        out[i:i + ch] = lp(x[i:i + ch], max(f, 150), 1)
    out = np.tanh(out * 0.5) * env(d, 0.02, 0.4, 0.6, 0.6)
    return out


def boom(d=3.0, f0=55):
    t = tt(d)
    f = f0 * (1 + 1.5 * np.exp(-t * 18))
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 1.6)
    n = lp(rng.standard_normal(len(t)), 1800) * np.exp(-t * 6) * 0.5
    return np.tanh((s + n) * 1.8)


def impact():
    t = tt(2.5)
    crack = hp(rng.standard_normal(len(t)), 1500) * np.exp(-t * 20) * 0.6
    return boom(2.5, 48) + crack


def riser(d, top=9000):
    t = tt(d)
    n = rng.standard_normal(len(t))
    out = np.zeros(len(t))
    ch = 1024
    for i in range(0, len(t), ch):
        p = i / len(t)
        c = 300 + (top - 300) * p ** 2
        out[i:i + ch] = bp(n[i:i + ch], c * 0.6, min(c * 1.5, SR / 2 - 200), 1)
    f = 200 + 1400 * (t / d) ** 2
    tone = saw(f, d) * 0.15
    return (out + lp(tone, 4000)) * (t / d) ** 2.2


def reverse_swell(d):
    t = tt(d)
    n = lp(rng.standard_normal(len(t)), 6000) * np.exp(-t * 4)
    return n[::-1] * 0.8


def whoosh(d=0.9):
    t = tt(d)
    n = rng.standard_normal(len(t))
    out = np.zeros(len(t))
    ch = 1024
    for i in range(0, len(t), ch):
        p = i / len(t)
        c = 400 + 5000 * np.sin(np.pi * p)
        out[i:i + ch] = bp(n[i:i + ch], c * 0.7, min(c * 1.4, SR / 2 - 200), 1)
    return out * np.sin(np.pi * t / d) ** 2


def drone(m, d):
    t = tt(d)
    x = np.zeros(len(t))
    for k, g in ((0, 1), (12, 0.4), (7, 0.25), (-12, 0.8)):
        x += np.sin(2 * np.pi * mtof(m + k) * t + 0.3 * np.sin(2 * np.pi * 0.2 * t)) * g
    return x * env(d, 1.5, 0.1, 1, 2.0) * 0.25


# ------------------------------------------------------------------ harmony
F = 41  # F2
CHORDS = [  # Fm, Db, Ab, Eb  (i - VI - III - VII)
    [41, 44, 48], [37, 41, 44], [44, 48, 51], [39, 43, 46],
]


def chord_at(bar):
    return CHORDS[bar % 4]


# ------------------------------------------------------------------ arrange
def sidechain(t, depth=0.65):
    i = int(t * SR)
    n = int(0.28 * SR)
    seg = 1 - depth * np.exp(-np.arange(n) / (0.07 * SR))
    j = min(N, i + n)
    SIDE[i:j] = np.minimum(SIDE[i:j], seg[: j - i])


def drums(bar, full=True, hats=True, claps=True):
    for b in range(4):
        sidechain(tb(bar, b))
    for b in range(4):
        add(tb(bar, b), kick(), 0.95)
        if claps and b in (1, 3):
            add(tb(bar, b), clap(), 0.55, 0.05, rev=0.25)
        if hats:
            for s in range(4):
                if full or s == 2:
                    add(tb(bar, b + s / 4), hat(s == 2 and full), 0.5 if s == 2 else 0.28, pan=0.3 if s % 2 else -0.3)


def bassline(bar, vol=0.5):
    root = chord_at(bar)[0] - 12 + (12 if chord_at(bar)[0] < 40 else 0)
    for b in range(4):
        for off in (0.5,):  # offbeat bass, pumping
            add(tb(bar, b + off), bass(root, BEAT * 0.45), vol, duck=True)
        if b in (0, 2):
            add(tb(bar, b), bass(root, BEAT * 0.3), vol * 0.7, duck=True)


def arp(bar, vol=0.22, oct_=24, cut=4500):
    ch = chord_at(bar)
    pat = [0, 1, 2, 1, 0, 2, 1, 2, 0, 1, 2, 1, 0, 2, 1, 2]
    for s in range(16):
        m = ch[pat[s]] + oct_ + (12 if s in (6, 14) else 0)
        add(tb(bar, s / 4), pluck(m, cut=cut), vol, pan=0.45 * np.sin(s * 1.3), rev=0.35, duck=True)


def pad(bar, vol=0.16, bars=1, cut=2400):
    for m in chord_at(bar):
        add(tb(bar), supersaw(m + 12, BAR * bars + 0.2, cut=cut, a=0.15, r=0.5), vol, rev=0.5, duck=True)


def lead(bar, vol=0.2):
    """A short hook over the drop, on the chord tones."""
    ch = chord_at(bar)
    top = ch[2] + 24
    hook = [(0, top, 0.75), (0.75, top, 0.25), (1, top + 2 if bar % 4 != 3 else top - 1, 0.5),
            (1.5, top, 0.5), (2.5, ch[1] + 24, 0.75), (3.25, ch[0] + 24, 0.75)]
    for b, m, d in hook:
        add(tb(bar, b), supersaw(m, BEAT * d * 0.95, voices=5, detune=0.12, cut=5200, a=0.005, r=0.08, s=0.9),
            vol, rev=0.3, duck=True)


# --- 0-4 cold open
add(0, drone(F - 12, BAR * 4 + 0.5), 0.9, rev=0.4)
for b in range(4):
    add(tb(b), boom(2.5, 45), 0.55 if b < 3 else 0.4, rev=0.3)
add(tb(3, 1), reverse_swell(BEAT * 3), 0.7, rev=0.2)
add(tb(2), riser(BAR * 2, 6000), 0.25)

# --- 4 reveal impact
add(tb(4), impact(), 1.0, rev=0.5)
add(tb(4), braam(F), 0.5, rev=0.4)
for bar in range(4, 8):
    drums(bar, full=False, hats=bar >= 6, claps=bar >= 6)
    bassline(bar, 0.42)
    arp(bar, 0.16 if bar < 6 else 0.2, cut=2500 + 700 * (bar - 4))
pad(4, 0.13, bars=4)

# --- 8-16 groove
for bar in range(8, 16):
    drums(bar, full=True)
    bassline(bar, 0.5)
    arp(bar, 0.2)
    if bar % 2 == 0:
        pad(bar, 0.11, bars=2)
for bar in (10, 12, 14):
    add(tb(bar), whoosh(0.8), 0.35, rev=0.3)
    add(tb(bar), boom(1.5, 60), 0.35)
# riser + snare roll into the drop
add(tb(14), riser(BAR * 2, 11000), 0.45, rev=0.2)
for k in range(16):
    add(tb(15, k / 4), snare(), 0.25 + 0.35 * k / 15, rev=0.2)

# --- 16-24 drop
for bar in range(16, 24):
    drums(bar, full=True)
    bassline(bar, 0.6)
    arp(bar, 0.17, oct_=36, cut=6000)
    lead(bar, 0.17)
    if bar % 2 == 0:
        pad(bar, 0.12, bars=2, cut=4200)
    if bar in (16, 20):
        add(tb(bar), braam(chord_at(bar)[0]), 0.55, rev=0.4)
        add(tb(bar), impact(), 0.8, rev=0.4)
    # a beat-synced whoosh per panel on the wall (16-20)
    if 16 <= bar < 20:
        for b in (1, 2, 3):
            add(tb(bar, b), whoosh(0.35), 0.18, pan=0.6 * np.sin(bar * 4 + b))
add(tb(22, 0), boom(1.2, 60), 0.4)

# --- 24-27 lighter groove
for bar in range(24, 27):
    drums(bar, full=False, hats=True, claps=True)
    bassline(bar, 0.45)
    arp(bar, 0.2)
pad(24, 0.12, bars=3)
add(tb(24), impact(), 0.6, rev=0.5)

# --- 27-29 breakdown + riser
pad(27, 0.15, bars=2, cut=1800)
add(tb(27), drone(F - 12, BAR * 2 + 0.3), 0.7, rev=0.4)
arp(27, 0.14, cut=2000)
arp(28, 0.16, cut=3500)
add(tb(27), riser(BAR * 2, 12000), 0.5, rev=0.2)
for k in range(8):
    add(tb(28, 2 + k / 4), snare(), 0.2 + 0.4 * k / 7, rev=0.2)

# --- 29-34 final hit and tail
add(tb(29), impact(), 1.0, rev=0.6)
add(tb(29), braam(F, 3.0), 0.6, rev=0.6)
for bar in range(29, 31):
    drums(bar, full=True)
    bassline(bar, 0.55)
    lead(bar, 0.15)
for m in CHORDS[0]:
    add(tb(31), supersaw(m + 12, BAR * 3, cut=3000, a=0.05, r=2.5), 0.16, rev=0.7)
add(tb(31), boom(3.5, 50), 0.6, rev=0.4)
add(tb(33), boom(4.0, 42), 0.7, rev=0.5)

# ------------------------------------------------------------------ mix
def reverb(x, seconds=2.6, seed=3):
    r = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = r.standard_normal(n) * np.exp(-t * 3.2 / seconds * 2)
    ir = lp(ir, 7000)
    ir[: int(0.012 * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2))
    return fftconvolve(x, ir)[: len(x)]


# section dynamics: the drop and the final hit must be the loudest moments
AUTO = np.ones(N)
def auto(b0, b1, g0, g1=None):
    i, j = int(tb(b0) * SR), min(N, int(tb(b1) * SR))
    AUTO[i:j] = np.linspace(g0, g0 if g1 is None else g1, j - i)
auto(4, 8, 0.62)
auto(8, 14, 0.7)
auto(14, 15.875, 0.7, 0.95)
auto(15.875, 16, 0.25)           # the breath before the drop
auto(24, 27, 0.68)
auto(27, 29, 0.6, 0.85)
L *= AUTO
R *= AUTO
REV_L *= AUTO
REV_R *= AUTO

wl = reverb(hp(REV_L, 200), seed=3) * 0.55
wr = reverb(hp(REV_R, 200), seed=4) * 0.55
L += wl
R += wr

mix = np.stack([L, R], 1)
mix = hp(mix.T, 25).T
# glue: gentle bus compression via soft clip, then limit
peak = np.max(np.abs(mix))
mix = mix / peak * 1.6
mix = np.tanh(mix) / np.tanh(1.6)
# fade the very end
fade = int(1.2 * SR)
mix[-fade:] *= np.linspace(1, 0, fade)[:, None]
mix *= 10 ** (-1 / 20)

os.makedirs(OUT, exist_ok=True)
path = os.path.join(OUT, 'score.wav')
with wave.open(path, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype('<i2').tobytes())
print(path, f'{DUR:.2f}s')
