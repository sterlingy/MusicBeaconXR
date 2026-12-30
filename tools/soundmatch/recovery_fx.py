"""Known-answer tests for the effects estimates: dry SynthKit phrases with an
echo, a reverb or a ducking curve of known size added here, and traps with none."""
import numpy as np

from . import effects
from .engine import SR, shared
from .space import Space


def phrase(synth, params, seconds=9.0, step=None, seed=0, hold=0.12, base=57):
    """Notes at uneven gaps (or every `step` seconds), and their audio."""
    rng = np.random.default_rng(seed)
    t, notes = 0.1, []
    while t < seconds - 2.2:
        notes.append((t, base + int(rng.choice([0, 3, 5, 7, 10])), float(rng.uniform(0.6, 0.95)), t + hold))
        t += step or float(rng.uniform(0.7, 1.9))
    sp = Space(synth)
    return np.array(shared().render(synth, {**sp.defaults, **sp.fixed, **params}, notes, seconds)), notes


PLUCK = {"osc1.wave": 0, "osc2.level": 3, "filter.cutoff": 1400, "aenv.decay": 0.12, "aenv.sustain": 0, "aenv.release": 0.06, "fenv.decay": 0.1}
SHORT = {**PLUCK, "aenv.sustain": 6, "aenv.release": 0.02}
HELD = {"filter.cutoff": 1500, "aenv.sustain": 8, "aenv.attack": 0.02, "chorus.mix": 2}


def add_echo(x, seconds, level, feedback):
    d, wet = int(seconds * SR), np.zeros_like(x)
    for i in range(d, x.shape[1], d):
        j = min(i + d, x.shape[1])
        wet[:, i:j] = x[:, i - d: j - d] + feedback * wet[:, i - d: j - d]
    return x + level * wet


def add_reverb(x, rt60, level, dark=1.0, seed=3):
    """Decaying noise, left and right apart; dark < 1 makes the highs die sooner."""
    from scipy.signal import butter, fftconvolve, sosfilt
    rng = np.random.default_rng(seed)
    n = int(rt60 * 1.3 * SR)
    t = np.arange(n) / SR
    ir = rng.standard_normal((2, n))
    hi = sosfilt(butter(8, 1500, "highpass", fs=SR, output="sos"), ir)
    lo = sosfilt(butter(8, 1500, "lowpass", fs=SR, output="sos"), ir)
    ir = lo * 10 ** (-3 * t / rt60) + 0.4 * hi * 10 ** (-3 * t / (rt60 * dark))
    ir /= np.sqrt((ir ** 2).sum(1, keepdims=True))
    wet = np.stack([fftconvolve(x[c], ir[c])[: x.shape[1]] for c in (0, 1)])
    return x + level * wet


def add_pump(x, times, depth, recovery):
    g = np.zeros(x.shape[1])
    for k in times:
        t = np.arange(x.shape[1]) / SR - k
        g = np.minimum(g, np.where(t < 0, 0, -depth * np.clip(t / 0.005, 0, 1) * np.exp(-2.3 * np.maximum(0, t - 0.01) / recovery)))
    return x * 10 ** (g / 20)


def run(log=print):
    """[(test, passed, what it said)]"""
    out = []

    def note(name, ok, got):
        out.append((name, bool(ok), got))
        log(f"  {'pass' if ok else 'FAIL'}  {name}: {got}")

    dry, _ = phrase("Comet", PLUCK)
    for sec, lev, fb in ((0.375, 0.5, 0.5), (0.25, 0.35, 0.35), (0.31, 0.6, 0.7)):
        e = effects.echo(add_echo(dry, sec, lev, fb))
        note(f"echo {sec} s, {20 * np.log10(lev):.0f} dB, feedback {fb}", e["found"] and abs(e["seconds"] - sec) < 0.012 and abs((e["feedback"] or 0) - fb) < 0.15, e)
    e = effects.echo(dry)
    note("no echo, uneven notes", not e["found"] or e["sure"] == "low", e)
    even, _ = phrase("Comet", PLUCK, step=0.375, seed=2)
    e = effects.echo(even)
    note("no echo, but notes every 0.375 s (trap)", not e["found"] or e["sure"] == "low", e)
    sk, _ = phrase("Comet", {**PLUCK, "delay.mix": 4, "delay.feedback": 5, "delay.division": 5, "delay.on": 1})
    e = effects.echo(sk)
    note("SynthKit's own ping-pong echo, 1/8 dotted at 120", e["found"] and abs(e["seconds"] - 0.375) < 0.012, e)
    short, _ = phrase("Comet", SHORT, hold=0.3)
    for rt, lev, dark in ((1.2, 0.3, 1.0), (2.5, 0.2, 0.5), (0.7, 0.4, 0.6)):
        r = effects.reverb(add_reverb(short, rt, lev, dark))
        ok = r["found"] and abs(np.log2(r["rt60"] / rt)) < 0.42 and (dark == 1.0 or (r["dark"] or 1) < 0.85)
        note(f"reverb {rt} s, highs x{dark}", ok, r)
    r = effects.reverb(short)
    note("no reverb, short release", not r["found"], r)
    slow, _ = phrase("Comet", {**SHORT, "aenv.release": 0.6}, hold=0.3)
    r = effects.reverb(slow)
    note("no reverb, long release (trap)", not r["found"] or r["sure"] == "low", r)
    sp = Space("Lumen")
    notes = [(t0, n, 0.8, t0 + 1.9) for t0 in (0.05, 2.05, 4.05, 6.05) for n in (57, 60, 64)]
    held = np.array(shared().render("Lumen", {**sp.defaults, **sp.fixed, **HELD}, notes, 8.2))
    beat = np.arange(0.05, 8.0, 0.5)
    for dep, rec in ((6, 0.2), (12, 0.3)):
        p = effects.pumping(add_pump(held, beat, dep, rec), beat)
        note(f"pumping {dep} dB, back in {rec} s", p["found"] and abs(p["depth_db"] - dep) < max(1.5, dep * 0.25) and p["recovery_ms"] and abs(np.log2(p["recovery_ms"] / 1000 / rec)) < 0.8, p)
    p = effects.pumping(held, beat)
    note("no pumping", not p["found"], p)
    rnd, _ = phrase("Comet", PLUCK, seed=5, step=0.23)
    p = effects.pumping(rnd, beat)
    note("no pumping, busy part (trap)", not p["found"] or p["sure"] == "low", p)
    d1 = effects.dynamics(short)
    sq = np.tanh(short / np.abs(short).max() * 6) * 0.3
    d2 = effects.dynamics(sq)
    note("squashed copy reads as squashed", d2["crest_db"] < d1["crest_db"] - 1.5, f"crest {d1['crest_db']} -> {d2['crest_db']} dB")
    return out
