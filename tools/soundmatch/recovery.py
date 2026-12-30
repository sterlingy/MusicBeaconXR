"""The recovery test: SynthKit patches with known settings, matched blind.

Each target is a random patch (never one of the presets the search starts
from). The matcher gets only the audio: not the synth, the note, the timing or
any setting. Judged on the sound, because different settings can sound alike,
and on the settings, where they can be compared.
"""
import numpy as np

from . import clip
from .engine import SR, shared
from .features import Target
from .match import match, render
from .space import SYNTHS, Space, play_notes


def hf_db(audio):
    """Share of energy above 2.5 kHz, in dB (as tools/tone_check.gd)."""
    from scipy.signal import lfilter
    x = audio.mean(0).astype(np.float64)
    a = np.exp(-2 * np.pi * 2500 / SR)
    h = x
    for _ in range(4):
        h = h - lfilter([1 - a], [1, -a], h)
    return float(10 * np.log10(max((h ** 2).sum(), 1e-15) / max((x ** 2).sum(), 1e-12)))


def make_target(synth, rng):
    """A random, audible, pitched and not shrill patch playing one random note."""
    sp = Space(synth)
    while True:
        c, x = sp.random(rng)
        params, _ = sp.decode(c, x)
        midi = int(rng.integers(33, 46) if synth == "Undertow" else rng.integers(48, 73))
        on, hold = 0.15, float(rng.uniform(0.25, 1.2))
        y = shared().render(synth, params, [(on, midi, 0.8, on + hold)], 2.2)
        y = np.array(y)
        if np.abs(y).max() < 0.02 or hf_db(y) > -14:
            continue
        env = clip.envelope(y.mean(0))
        if (env > env.max() - 30).mean() < 0.08:
            continue
        try:
            notes, tune, _ = clip.segment(y)
        except SystemExit:
            continue
        if len(notes) != 1:
            continue  # a patch that jumps in pitch: real ones are given by hand
        return {"synth": synth, "c": c, "x": x, "params": params, "midi": midi, "on": on, "hold": hold, "audio": y, "notes": notes, "tune": tune}


OSCS = {"Undertow": [(f"osc{i}.wave", f"mix.osc{i}", f"mix.osc{i}_on") for i in (1, 2, 3)],
        "Comet": [("osc1.wave", "osc1.level", None), ("osc2.wave", "osc2.level", None)],
        "Lumen": [("osc1.wave", "osc1.level", None), ("osc2.wave", "osc2.level", None)]}


def waves(sp, params):
    """The waveforms of the oscillators that are heard, whichever oscillator plays them."""
    out = []
    for w, lev, on in OSCS.get(sp.instrument, []):
        top = max(params[l] for _, l, o in OSCS[sp.instrument] if o is None or params[o]) if any(o is None or params[o] for _, _, o in OSCS[sp.instrument]) else 0
        if (on is None or params[on]) and params[lev] > 0.25 * top:
            out.append(sp.info[w]["options"][params[w]])
    return sorted(out)


def compare_settings(t, m):
    """How far the found settings are from the true ones, if the synth is the same."""
    b = m["best"]
    if b["key"] != t["synth"]:
        return None
    sp = m["spaces"][b["key"]]
    # What the target really reacts to: only those settings can be found at all.
    T = Target(t["audio"], t["notes"], t["tune"])
    play = {"_oct": 0, "_shift": 0.0, "_cents": 0.0, "_gate": 0.0}
    true = [(t["on"], t["midi"], 0.8, t["on"] + t["hold"])]
    out = {"choices_right": 0, "choices": 0, "errors": {}, "wrong": []}
    if t["synth"] in OSCS:
        out["waves"] = {"true": waves(sp, t["params"]), "found": waves(sp, sp.decode(b["c"], b["x"])[0])}
    for k, o in sp.choices.items():
        if k == "_oct":
            continue
        gaps = []
        for v in o:
            if v != t["c"][k]:
                params, _ = sp.decode({**t["c"], k: v}, t["x"])
                gaps.append(T.distance(shared().render(t["synth"], params, true, T.seconds))[0])
        if min(gaps) > 0.05:
            out["choices"] += 1
            ok = b["c"][k] == t["c"][k]
            out["choices_right"] += ok
            if not ok:
                out["wrong"].append(k)
    for i, k in enumerate(sp.floats):
        if k.startswith("_"):
            continue
        gaps = []
        for d in (-0.15, 0.15):
            x = t["x"].copy()
            x[i] = x[i] + d if 0 <= x[i] + d <= 1 else x[i] - d
            params, _ = sp.decode(t["c"], x)
            gaps.append(T.distance(shared().render(t["synth"], params, true, T.seconds))[0])
        if np.mean(gaps) > 0.05:
            out["errors"][k] = round(float(abs(b["x"][i] - t["x"][i])), 3)
    return out


def other_note(t, m, up=7):
    """The same two patches a fifth higher: does the copy hold where it was never compared?"""
    b = m["best"]
    sp = m["spaces"][b["key"]]
    on, off = t["on"], t["on"] + t["hold"]
    y = shared().render(t["synth"], t["params"], [(on, t["midi"] + up, 0.8, off)], 2.2)
    params, play = sp.decode(b["c"], b["x"])
    notes = [(a, n + up, v, o) for a, n, v, o in t["notes"]]
    z = shared().render(b["key"], params, play_notes(notes, play, 2.2), 2.2, cents=t["tune"] + play["_cents"])
    return Target(np.array(y), notes, t["tune"]).distance(z)[0]


def summary(rows):
    med = lambda v: float(np.median(v)) if len(v) else float("nan")
    same = [r for r in rows if r["settings"]]
    err = [e for r in same for e in r["settings"]["errors"].values()]
    return {"sounds": len(rows), "right_synth": len(same), "distance_median": round(med([r["distance"] for r in rows]), 3), "distance_worst": max(r["distance"] for r in rows),
            "nearest_preset_median": round(med([r["nearest_preset"] for r in rows]), 3), "other_note_median": round(med([r["other_note"] for r in rows]), 3),
            "choices_right": f"{sum(r['settings']['choices_right'] for r in same)} of {sum(r['settings']['choices'] for r in same)}",
            "numbers_error_median": round(med(err), 3), "numbers_within_10_percent": f"{sum(e <= 0.1 for e in err)} of {len(err)}"}


def run(per_synth=2, synths=None, effort="normal", seed=7, only_synth=False, save=None, log=print):
    rows = []
    for s in synths or SYNTHS:
        rng = np.random.default_rng([seed, SYNTHS.index(s)])  # the same sounds whichever synths are run
        for k in range(per_synth):
            t = make_target(s, rng)
            log(f"\n{s} {k + 1}: note {clip.note_name(t['midi'])}, held {t['hold']:.2f} s; heard as {clip.note_name(t['notes'][0][1])} at {t['notes'][0][0]:.3f} s")
            m = match(t["audio"], t["notes"], t["tune"], [s] if only_synth else None, effort=effort, seed=seed + k, log=log)
            y, _ = render(m)
            cs = compare_settings(t, m)
            r = {"synth": s, "found": m["best"]["key"], "distance": round(m["best"]["cost"], 3), "nearest_preset": round(m["nearest"][2], 3),
                 "other_note": round(other_note(t, m), 3), "parts": {k2: round(v, 2) for k2, v in m["best"]["parts"].items()}, "settings": cs, "tried": m["tried"]}
            rows.append(r)
            log("  " + str({k2: v for k2, v in r.items() if k2 != "tried"}))
            if save:
                clip.save(save / f"{s}_{k + 1}_original.wav", t["audio"])
                clip.save(save / f"{s}_{k + 1}_copy.wav", y)
    return rows
