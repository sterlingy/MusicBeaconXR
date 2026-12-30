"""One clip in, the closest SynthKit patches out."""
from .clip import other_notes
from .engine import shared
from .features import Target
from .search import Pool, _render, certainty, search
from .space import SYNTHS, Space

# Searches side by side, rounds, steps a round, random starts per synth, steps for the final three.
EFFORT = {"quick": (10, 7, 12, 300, 60), "normal": (14, 12, 16, 700, 120), "thorough": (24, 18, 20, 2000, 250)}


def match(audio, notes, tune=0.0, synths=None, effects=None, tempo=None, effort="normal", seed=1, workers=None, ignore_width=False, bed=None, starts=None, log=print):
    """Returns {best, by_synth, settings, nearest, tried, target, spaces}. effects: {synth: {"use": [...], "set": {id: value}, "tempo": bpm}}."""
    synths = synths or SYNTHS
    phrase = len({round(n[0], 3) for n in notes}) > 1
    steps = other_notes(audio, notes)
    spaces = {}
    for s in synths:
        fx = (effects or {}).get(s, {})
        spaces[s] = Space(s, fx.get("use", ()), phrase, fx.get("tempo") or tempo, fx.get("fixed"), steps)
    args = (audio, notes, tune, ignore_width, bed)
    pool = Pool(args, spaces, workers)
    try:
        n, rounds, gens, randoms, polish = EFFORT[effort]
        found, archive, nearest, by_synth = search(pool, spaces, seed, n, rounds, gens, randoms, polish, starts, log)
        best = found[0]
        _, best["parts"] = pool([(best["key"], best["c"], best["x"])])[0]
        settings = certainty(pool, spaces, best, archive)
        tried = pool.count
    finally:
        pool.close()
    return {"best": best, "by_synth": by_synth, "settings": settings, "nearest": nearest, "tried": tried, "target": Target(*args), "spaces": spaces}


def render(m, which=None):
    """The match as audio, levelled to the clip. Returns ([2, frames], gain in dB)."""
    b = which or m["best"]
    y = _render(shared(), m["spaces"][b["key"]], m["target"], b["c"], b["x"])
    gain = m["target"].distance(y)[2]
    return y * 10 ** (gain / 20), gain


def patch(m, which=None):
    """The match as {instrument, params} in SynthKit's preset format, and how it was played."""
    b = which or m["best"]
    sp = m["spaces"][b["key"]]
    params, play = sp.decode(b["c"], b["x"])
    # The octave belongs to the notes; presets keep only what differs from the defaults.
    keep = {k: round(v, 4) for k, v in params.items() if abs(v - sp.defaults[k]) > 1e-4}
    return {"format": 1, "instrument": b["key"], "params": keep}, play
