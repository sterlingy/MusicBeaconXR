"""Which SynthKit settings the search may move, per synth.

A point in the space is (choices, x): the picked option of every choice
setting, and the rest as numbers 0..1 across each setting's range (even steps
in pitch or time for the settings SynthKit marks as logarithmic).

Left out on purpose: velocity settings (every note plays at one velocity, so a
clip can't reveal them), output volume (levels are matched separately), bend
range, voice counts and quality.
"""
import json

import numpy as np

from .engine import ROOT, shared

SKIP = {
    "Undertow": {"ctrl.tune", "ctrl.bend_range", "ctrl.priority", "ctrl.legato", "mix.ext_on", "mix.ext", "filter.velocity", "lenv.velocity", "out.volume"},
    "Comet": {"filter.velocity", "aenv.velocity", "vibrato.wheel", "perf.legato", "perf.bend_range", "perf.glide_mode", "out.volume", "delay.on"},
    "Lumen": {"filter.velocity", "aenv.velocity", "voice.polyphony", "voice.bend_range", "out.volume", "chorus.on"},
    "Driftwood": {"perf.velocity", "out.volume"},
    # Prism's 12 modulation slots are cut to the three below; engine-wide and player settings are left out.
    "Prism": {"env1.velocity", "macro1", "macro2", "macro3", "macro4", "voice.polyphony", "voice.bend_range", "voice.priority",
              "voice.quality", "voice.budget", "voice.mode", "out.volume", "out.gain", "lfo1.sync", "lfo2.sync", "lfo3.sync", "lfo2.rate",
              "lfo2.shape", "lfo3.rate", "lfo3.shape", "lfo1.retrigger", "filter.balance"} | {f"mod{i}.{k}" for i in range(4, 13) for k in ("src", "dst", "amount")},
}
GLIDE = {"ctrl.glide", "perf.glide", "voice.glide"}  # only searched when the clip has more than one note
# Echo and reverb: set from the effects estimate first, then only refined.
EFFECTS = {
    "Undertow": {},
    "Comet": {"off": {"delay.mix": 0}, "echo": ["delay.mix", "delay.feedback", "delay.tone", "delay.pingpong"]},
    "Lumen": {"off": {"reverb.mix": 0}, "reverb": ["reverb.mix", "reverb.decay", "reverb.size", "reverb.damping"]},
    "Driftwood": {"off": {"reverb.mix": 0}, "reverb": ["reverb.mix", "reverb.decay", "reverb.size"]},
    "Prism": {"off": {"send.space": 0, "send.echo": 0}, "echo": ["send.echo", "echo.feedback"], "reverb": ["send.space", "space.decay", "space.size"]},
}
ALL_EFFECTS = {"delay.mix", "delay.feedback", "delay.tone", "delay.pingpong", "delay.division", "reverb.mix", "reverb.decay", "reverb.size",
               "reverb.damping", "send.space", "send.echo", "space.size", "space.decay", "echo.time", "echo.feedback"}
# Prism's modulation slots: fixed sources, searched destinations.
MODS = {"mod1": [4], "mod2": [2], "mod3": [3]}  # LFO 1, Env 2, Env 3
MOD_DST = {"mod1": [0, 1, 4, 5, 10, 14, 19], "mod2": [0, 1, 4, 5, 10, 12], "mod3": [0, 1, 4, 5, 10, 13]}
SYNTHS = list(SKIP)
# Not part of the patch: how the clip was played. Name: (low, high) around the measured value.
PLAY = {"_shift": (-0.03, 0.03), "_cents": (-25.0, 25.0), "_gate": (-1.0, 1.0)}


class Space:
    def __init__(self, instrument, effects=(), phrase=False, tempo=None, fixed=None, steps=()):
        """effects: which of "echo", "reverb" to refine; fixed: settings held at a value;
        steps: transpositions to try besides octaves."""
        self.instrument = instrument
        self.info = {p["id"]: p for p in shared().info(instrument)}
        self.defaults = {k: p["default"] for k, p in self.info.items()}
        self.fixed = dict(EFFECTS[instrument].get("off", {}))
        if instrument == "Prism":
            self.fixed.update({f"mod{i}.src": 0 for i in range(4, 13)})
            self.fixed.update({k: v[0] for k, v in ((f"{m}.src", s) for m, s in MODS.items())})
            self.fixed["voice.quality"] = 2
        self.fixed.update(fixed or {})
        self.tempo = tempo
        allowed = {k for e in effects for k in EFFECTS[instrument].get(e, [])}
        self.choices, self.floats = {}, []
        for k, p in self.info.items():
            if k in SKIP[instrument] or k in self.fixed and k not in allowed or k in ALL_EFFECTS and k not in allowed:
                continue
            if k in GLIDE and not phrase or k.endswith(".src"):
                continue
            if p["type"] in ("enum", "bool") or p["options"]:
                n = len(p["options"]) or 2
                self.choices[k] = MOD_DST.get(k.split(".")[0], list(range(n))) if k.endswith(".dst") else list(range(n))
            elif p["type"] == "int":
                self.choices[k] = list(range(int(p["min"]), int(p["max"]) + 1))
            else:
                self.floats.append(k)
        self.choices["_oct"] = [0, -12, 12, *steps]
        for k in allowed:
            self.fixed.pop(k, None)
        self.floats += list(PLAY)
        self.ckeys = list(self.choices)
        # Settings that do nothing in a given choice (an oscillator that is off) aren't reported as found.
        self.dim = len(self.floats)

    # ---- between settings and 0..1 ----
    def _range(self, k):
        if k in PLAY:
            return (*PLAY[k], False)
        p = self.info[k]
        return p["min"], p["max"], p["log"]

    def unit(self, k, v):
        lo, hi, log = self._range(k)
        u = np.log(max(v, lo) / lo) / np.log(hi / lo) if log else (v - lo) / (hi - lo)
        return float(np.clip(u, 0, 1))

    def value(self, k, u):
        lo, hi, log = self._range(k)
        return float(lo * (hi / lo) ** u if log else lo + u * (hi - lo))

    def encode(self, params):
        """The nearest point to a preset's settings (what the space leaves out is dropped)."""
        full = {**self.defaults, **{k: v for k, v in params.items() if not isinstance(v, (dict, list))}}
        c = {k: (0 if k == "_oct" else min(o, key=lambda v: abs(v - full[k]))) for k, o in self.choices.items()}
        x = np.array([0.5 if k in PLAY else self.unit(k, full[k]) for k in self.floats])
        return c, x

    def decode(self, c, x):
        """(SynthKit settings, how to play them)."""
        params = {**self.fixed}
        play = {"_oct": c["_oct"]}
        for k, v in c.items():
            if k != "_oct":
                params[k] = int(v)
        for k, u in zip(self.floats, x):
            (play if k in PLAY else params)[k] = self.value(k, float(np.clip(u, 0, 1)))
        return params, play

    def random(self, rng):
        c = {k: o[rng.integers(len(o))] for k, o in self.choices.items()}
        c["_oct"] = 0
        x = rng.random(self.dim)
        for i, k in enumerate(self.floats):
            if k in PLAY:
                x[i] = 0.5
            elif k.endswith(("resonance", "emphasis", "noise", "drive", "fold", "ring")):
                x[i] *= rng.random()  # these ruin most sounds when high
        return c, x

    def presets(self):
        """Every SynthKit preset for this synth, factory and beacon, as points."""
        out = []
        base = ROOT / "addons/synthkit/presets/factory"
        for e in json.loads((base / "index.json").read_text("utf-8")).get(self.instrument, []):
            out.append((e["name"], json.loads((base / e["file"]).read_text("utf-8"))["params"]))
        beacon = ROOT / "data/beacon_presets.json"
        if beacon.exists():
            out += [(p["name"], p["params"]) for p in json.loads(beacon.read_text("utf-8"))["presets"].get(self.instrument, [])]
        return out


def play_notes(notes, play, seconds):
    """The clip's notes with the timing the search picked: shift in seconds, gate from
    a third to three times as long, moved up or down if the pitch was misheard."""
    out = []
    for i, (on, midi, vel, off) in enumerate(notes):
        nxt = min([n[0] for n in notes if n[0] > on + 0.01] or [seconds + 1])
        o = max(0.0, on + play["_shift"])
        end = min(o + (off - on) * 3 ** play["_gate"], max(nxt + play["_shift"], o + 0.02))
        out.append((o, int(np.clip(midi + play["_oct"], 0, 127)), vel, end))
    return out
