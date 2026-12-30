"""Measures a sound over time, and how far apart two sounds are.

Everything is kept as tracks through the note, never averaged first: tone at
three window sizes (5 ms steps for attacks up to a 171 ms window that separates
a bass's harmonics), loudness, brightness, harmonics, pitch, stereo width, and
how fast each of them wobbles. Two sounds are compared frame by frame.
"""
import functools

import numpy as np
from scipy import fft as sfft

SR = 48000
RANGE = 60.0  # dB below the loudest moment that still counts
WINDOWS = {"fast": (1024, 256, 32), "mid": (4096, 1024, 72), "fine": (8192, 2048, 120)}  # window, step, bands
HARMONICS = 16
# What each part of the comparison is measured in, and how big a gap counts as
# 1.0 ("clearly a different sound"), then its weight.
PARTS = {
    "fast": ("dB, tone over time, 5 ms steps", 9.0, 1.0),
    "mid": ("dB, tone over time, 21 ms steps", 9.0, 1.5),
    "fine": ("dB, tone over time, harmonics apart", 10.0, 1.0),
    "attack": ("dB, loudness in each note's first 80 ms", 8.0, 0.6),
    "loudness": ("dB, loudness over time", 6.0, 1.0),
    "brightness": ("octaves, brightness over time", 0.7, 1.0),
    "harmonics": ("dB, harmonics 1-16 over time", 9.0, 1.0),
    "pitch": ("cents, pitch over time", 35.0, 0.4),
    "wobble": ("dB, speed and depth of movement", 2.5, 0.8),
    "width": ("dB, side against middle over time", 12.0, 0.4),
}


@functools.lru_cache(None)
def window(n):
    return np.hanning(n + 1)[:-1].astype(np.float32)


@functools.lru_cache(None)
def bank(n, bands, lo=30.0, hi=16000.0):
    """Triangular bands, evenly spaced in pitch, at least one FFT bin wide. [bands, bins]"""
    edges = np.geomspace(lo, hi, bands + 2)
    hz = sfft.rfftfreq(n, 1 / SR)
    df = hz[1]
    out = np.zeros((bands, len(hz)), np.float32)
    for i in range(bands):
        c = edges[i + 1]
        l, r = min(edges[i], c - df), max(edges[i + 2], c + df)
        out[i] = np.maximum(0, np.minimum((hz - l) / (c - l), (r - hz) / (r - c)))
    return out


_BUF = {}


def spectra(x, n, hop, slot=0):
    """Complex spectra of centred frames up to 16.5 kHz. [frames, bins]
    Reuses one buffer per slot (fresh large arrays are slow with many workers):
    a result is overwritten by the next call with the same slot and shape."""
    frames, bins = len(x) // hop + 1, int(16500 * n / SR)
    pad = np.pad(x, n // 2)
    view = np.lib.stride_tricks.sliding_window_view(pad, n)[::hop][:frames]
    key = slot, len(view), bins
    if key not in _BUF:
        _BUF[key] = np.empty((len(view), bins), np.complex64)
    out, w = _BUF[key], window(n) * np.float32(2.0 / n)
    step = max(1, 65536 // n)
    for i in range(0, len(view), step):
        out[i: i + step] = sfft.rfft(view[i: i + step] * w, axis=1)[:, :bins]
    return out


def db(p):
    return 10.0 * np.log10(np.maximum(p, 1e-14))


def measure(audio, f0_at):
    """audio: [2, frames] at 48 kHz. f0_at(times) gives the played note's Hz (0 between notes)."""
    mid = (audio[0] + audio[1]) * 0.5
    side = (audio[0] - audio[1]) * 0.5
    out = {}
    for name, (n, hop, bands) in WINDOWS.items():
        X = spectra(mid, n, hop)
        P = X.real ** 2 + X.imag ** 2
        hz = sfft.rfftfreq(n, 1 / SR)[: P.shape[1]]
        out[name] = db(P @ bank(n, bands)[:, : P.shape[1]].T)
        if name == "mid":
            use = (hz > 30) & (hz < 14000)
            tot = P[:, use].sum(1)
            out["mid_db"] = db(tot)
            # Brightness: the power-weighted mean pitch, in octaves (the root of power, so quiet highs count).
            m = np.sqrt(P[:, use])
            out["brightness"] = (m @ np.log2(hz[use])) / np.maximum(m.sum(1), 1e-9)
            # Pitch and width move slowly: every other frame (43 ms) is enough.
            t = np.arange(0, len(X), 2) * hop / SR
            out["pitch"], out["pitch_sure"] = pitch_track(mid, X[::2], n, hop * 2, f0_at(t))
            S = spectra(side, n, hop * 2, 1)
            P = P[::2]
            PS = S.real ** 2 + S.imag ** 2
            w = []
            for lo, hi in ((30, 250), (250, 2000), (2000, 12000)):
                b = (hz >= lo) & (hz < hi)
                w.append(np.clip(db(PS[:, b].sum(1)) - db(P[:, b].sum(1)), -30, 6))
            out["width"] = np.stack(w, 1)
        if name == "fine":
            t = np.arange(len(X)) * hop / SR
            out["harmonics"] = harmonic_levels(P, n, f0_at(t))
    # Loudness every 2.7 ms: short enough for attacks, smoothed over at least a cycle of the note.
    hop = 128
    f = f0_at(np.arange(0, len(mid), 2048) / SR)
    low = f[f > 0].min() if (f > 0).any() else 200.0
    k = int(np.clip(SR / low, 240, 1440))
    c = np.cumsum(np.concatenate([[0.0], np.pad(np.asarray(mid, np.float64) ** 2, (k // 2, k))]))
    i = np.arange(0, len(mid), hop)
    out["env"] = db((c[i + k] - c[i]) / k * 2)
    return out


def harmonic_levels(P, n, f0):
    """Level of each harmonic of the played note. [frames, HARMONICS], NaN between notes."""
    out = np.full((len(P), HARMONICS), np.nan, np.float32)
    df = SR / n
    for f in np.unique(f0[f0 > 0]):
        rows = np.where(f0 == f)[0]
        for h in range(1, HARMONICS + 1):
            c = f * h
            if c > 15000:
                break
            half = max(df * 1.5, min(c * 0.03, f * 0.45))
            a, b = max(1, int(np.floor((c - half) / df))), int(np.ceil((c + half) / df)) + 1
            out[rows, h - 1] = db(P[rows, a:b].max(1))
    return out


def pitch_track(mid, X, n, hop, f0):
    """Cents away from the played note, from how each harmonic's phase advances
    over 5 ms, and how much of the sound that pitch explains (0..1)."""
    d = 240
    Y = spectra(np.concatenate([mid[d:], np.zeros(d, mid.dtype)]), n, hop, 2)
    cents = np.zeros(len(X), np.float32)
    sure = np.zeros(len(X), np.float32)
    P = np.abs(X)
    tot = P.sum(1) + 1e-9
    df = SR / n
    for f in np.unique(f0[f0 > 0]):
        rows = np.where(f0 == f)[0]
        num = np.zeros(len(rows))
        den = np.zeros(len(rows)) + 1e-12
        for h in range(1, 9):
            c = f * h
            if c > 6000:
                break
            half = max(df * 1.2, c * 0.04)
            if half > f * 0.5:
                half = f * 0.5
            a, b = max(1, int(round((c - half) / df))), int(round((c + half) / df)) + 1
            k = a + P[rows, a:b].argmax(1)
            ph = np.angle(Y[rows, k] * np.conj(X[rows, k]))
            exp = 2 * np.pi * k * df * d / SR
            hz = (exp + (ph - exp + np.pi) % (2 * np.pi) - np.pi) / (2 * np.pi * d / SR)
            ct = 1200 * np.log2(np.maximum(hz, 1) / c)
            w = P[rows, k] * (np.abs(ct) < 150) * np.sqrt(h)
            num += w * ct
            den += w
        cents[rows] = num / den
        sure[rows] = np.minimum(1, 4 * den / tot[rows])
    return cents, sure


def wobble(track, weight):
    """Size of a track's movement at 1-24 Hz, as rough level per speed band. [bands, ...]"""
    w = weight[:, None]
    x = track - (track * w).sum(0) / (w.sum(0) + 1e-9)
    # Take out the slow trend (a decay is not a wobble).
    t = np.linspace(-1, 1, len(x))
    for b in (t, t ** 2 - 1 / 3):
        b = b[:, None]
        x = x - b * ((x * b * w).sum(0) / ((b * b * w).sum(0) + 1e-9))
    m = np.abs(sfft.rfft(x * w * np.hanning(len(x))[:, None], n=1024, axis=0)) * 4 / max(1.0, w.sum())
    return m


SPEEDS = np.geomspace(1.0, 24.0, 11)


def wobbles(f):
    """Movement of loudness, of 8 tone bands and of pitch, by speed."""
    fast, hop = f["fast"], WINDOWS["fast"][1]
    top = fast.max()
    x = np.maximum(fast, top - RANGE)
    env = db((10 ** (x / 10)).sum(1))
    w = np.clip((env - env.max() + 40) / 20, 0, 1)
    bands = x.reshape(len(x), 8, 4).max(2)
    rel = np.clip((bands.max(0) - top + 45) / 20, 0, 1)
    m = wobble(np.column_stack([env, bands]), w) * np.concatenate([[1.0], rel])
    hz = sfft.rfftfreq(1024, hop / SR)
    out = [m[(hz >= a) & (hz < b)].max(0) for a, b in zip(SPEEDS[:-1], SPEEDS[1:])]
    return np.array(out)


class Target:
    """A measured sound to compare others with. notes: [(on, midi, vel, off)] in seconds.
    bed: what the recording sounds like just before the note (hiss, bleed, an older
    tail). Nothing is judged below it, in each band: the copy can't be blamed for it."""

    def __init__(self, audio, notes, tune=0.0, ignore_width=False, bed=None):
        self.notes, self.tune = notes, tune
        self.seconds = audio.shape[1] / SR
        self.ignore = {"width"} if ignore_width else set()
        self.f = measure(audio, self.f0_at)
        self.wob = wobbles(self.f)
        self.floor = self._floors(bed)
        e = self.f["env"]
        self.env_t = np.arange(len(e)) * 128 / SR
        self.attack = np.zeros(len(e), bool)
        for on, *_ in notes:
            self.attack |= (self.env_t >= on - 0.02) & (self.env_t < on + 0.08)

    def _floors(self, bed):
        """The level under which each track says nothing: 50-60 dB down, or 3 dB over the bed."""
        f = self.f
        base = {"fast": RANGE, "mid": RANGE, "fine": RANGE, "env": 50.0, "harmonics": 55.0, "mid_db": 45.0}
        floor = {k: np.nanmax(f[k]) - v for k, v in base.items()}
        if bed is not None and bed.shape[1] >= 4096:
            low = min(self.notes, key=lambda n: n[1])[1]
            g = measure(bed, lambda t: np.full(len(t), 440.0 * 2 ** ((low - 69) / 12 + self.tune / 1200)))
            for k in base:
                # Never so high that the note itself is hidden.
                b = np.nan_to_num(np.nanmedian(g[k], axis=0), nan=-200.0) + 3
                floor[k] = np.maximum(floor[k], np.minimum(b, np.nanmax(f[k]) - 12))
        return floor

    def f0_at(self, t):
        """The latest started note's pitch (chords: the lowest of the notes started together)."""
        out = np.zeros(len(t))
        for on, midi, _, off in sorted(self.notes, key=lambda n: (n[0], -n[1])):
            out[t >= on - 0.01] = 440.0 * 2 ** ((midi - 69) / 12 + self.tune / 1200)
        return out

    def distance(self, audio):
        """(total, {part: gap in its own unit}, gain in dB that levels the two)."""
        g = measure(audio, self.f0_at)
        f = self.f
        if g["mid_db"].max() < -90 or not np.isfinite(audio).all():
            return 20.0, {}, 0.0
        d = {}
        # Level the two sounds first: overall level is the volume knob, not the sound.
        a, b = db((10 ** (f["mid"] / 10)).sum(1)), db((10 ** (g["mid"] / 10)).sum(1))
        w = np.clip((np.maximum(a - a.max(), b - b.max()) + 35) / 20, 0, 1)
        gain = float((w * (np.maximum(a, a.max() - 45) - np.maximum(b, b.max() - 45))).sum() / (w.sum() + 1e-9))
        for name in WINDOWS:
            top = f[name].max()
            x, y = np.maximum(f[name], self.floor[name]), np.maximum(g[name] + gain, self.floor[name])
            w = 0.03 + (np.maximum(x, y) - top + RANGE) / RANGE
            d[name] = float((w * np.abs(x - y)).sum() / w.sum())
        top = f["env"].max()
        x, y = np.maximum(f["env"], self.floor["env"]), np.maximum(g["env"] + gain, self.floor["env"])
        w = 0.1 + (np.maximum(x, y) - top + 50) / 50
        gap = np.abs(x - y) * w
        d["loudness"] = float(gap.sum() / w.sum())
        d["attack"] = float(gap[self.attack].sum() / (w[self.attack].sum() + 1e-9))
        w = np.clip((f["mid_db"] - self.floor["mid_db"]) / 30, 0, 1)
        w2 = w * np.clip((g["mid_db"] - g["mid_db"].max() + 60) / 30, 0, 1)
        d["brightness"] = float((w2 * np.abs(f["brightness"] - g["brightness"])).sum() / (w2.sum() + 1e-9))
        h1, h2 = f["harmonics"], g["harmonics"] + gain
        ok = ~np.isnan(h1) & ~np.isnan(h2)
        if ok.any():
            top = h1[ok].max()
            fl = np.broadcast_to(self.floor["harmonics"], h1.shape)[ok]
            x, y = np.maximum(h1[ok], fl), np.maximum(h2[ok], fl)
            w = 0.03 + (np.maximum(x, y) - top + 55) / 55
            d["harmonics"] = float((w * np.abs(x - y)).sum() / w.sum())
        slow = np.clip((f["mid_db"] - f["mid_db"].max() + 35) / 20, 0, 1)[::2]
        w = slow * f["pitch_sure"]
        if w.sum() > 1:
            d["pitch"] = float((w * np.minimum(100, np.abs(f["pitch"] - g["pitch"]))).sum() / w.sum())
        gap = np.abs(self.wob - wobbles(g))
        d["wobble"] = float(gap.mean(0).max() * 0.5 + gap.mean() * 0.5)
        w = slow[:, None] * np.ones(3)
        d["width"] = float((w * np.abs(f["width"] - g["width"])).sum() / w.sum())
        tot = wt = 0.0
        for k, v in d.items():
            if k in self.ignore:
                continue
            _, scale, weight = PARTS[k]
            tot += weight * v / scale
            wt += weight
        return tot / wt, d, gain
