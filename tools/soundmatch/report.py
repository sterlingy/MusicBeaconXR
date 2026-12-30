"""Writes what a match found: clips to listen to, a page to compare them on, and the numbers."""
import base64
import html
import json

import numpy as np
from scipy.signal import lfilter

from . import clip
from .engine import SR
from .features import PARTS, measure
from .match import patch, render
from .recovery import hf_db
from .space import EFFECTS

# The "never shrill" limits of tools/tone_check.gd, in dB above 2.5 kHz.
SHRILL = {"bass": -30, "keys": -22, "lead": -22, "pluck": -15, "texture": -22, "pad": -25}
SYNTH_PART = {"Undertow": "bass", "Driftwood": "pluck"}


def loudness(y):
    """Loudness in dB as broadcasters measure it (BS.1770 weighting), over the whole clip."""
    a = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], y, axis=1)
    b = lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], a, axis=1)
    return float(10 * np.log10((b ** 2).mean(1).sum() + 1e-14))


def level(clips, peak=0.89):
    """The clips at one loudness, all turned down together if one would clip."""
    ref = loudness(clips[0])
    out = [y * 10 ** ((ref - loudness(y)) / 20) for y in clips]
    g = peak / max(np.abs(y).max() for y in out)
    return [np.asarray(y * g, np.float32) for y in out]


def words(d):
    # Measured on SynthKit presets: opening the filter by a quarter is about 0.07,
    # doubling its cutoff 0.18, and another preset altogether 1.4 (docs/sound-matching.md).
    return ("very close by these measures" if d < 0.07 else "close: like the same patch with the filter a little moved" if d < 0.2 else "the same kind of sound, clearly different in detail" if d < 0.4
            else "a loose likeness only" if d < 0.7 else "not matched")


def movement(m, audio):
    """Brightness, loudness and pitch at moments after the first note starts: [(ms, original, copy)]."""
    T = m["target"]
    g = measure(audio, T.f0_at)
    on = m["target"].notes[0][0]
    rows = []
    for ms in (10, 30, 60, 120, 250, 500, 1000, 1500):
        t = on + ms / 1000
        if t > T.seconds - 0.02:
            break
        e, k = int(t * SR / 128), int(round(t * SR / 1024))
        if k >= len(g["brightness"]):
            break
        rows.append({"ms": ms, "level": [round(float(f["env"][e] - f["env"].max()), 1) for f in (T.f, g)],
                     "bright": [int(2 ** f["brightness"][k]) if f["mid_db"][k] > f["mid_db"].max() - 45 else None for f in (T.f, g)]})
    return rows


def show(p, v, sp):
    i = sp.info.get(p)
    if i and i["options"]:
        return i["options"][int(v)]
    if i and i["type"] == "bool":
        return "on" if v else "off"
    return f"{v:.3g}{' ' + i['unit'] if i and i['unit'] else ''}"


def write(folder, name, audio, m, fx, part=None, old=None, source=None, remarks=()):
    """Everything goes in `folder` (under analysis/, which git ignores). Returns the report as a dict."""
    folder.mkdir(parents=True, exist_ok=True)
    y, _ = render(m)
    clips = [("original", audio), ("copy", y)] + ([("old_matcher", old["audio"])] if old else [])
    levelled = level([c for _, c in clips])
    for (n, _), c in zip(clips, levelled):
        clip.save(folder / f"{n}.wav", c)
    gap = np.zeros((2, int(0.4 * SR)), np.float32)
    clip.save(folder / "side_by_side.wav", np.concatenate([levelled[0], gap, levelled[1], gap, levelled[0], gap, levelled[1]], 1))
    best = m["best"]
    sp = m["spaces"][best["key"]]
    pre, play = patch(m)
    pre["name"], pre["description"] = name, "Matched to a recording by tools/match_sound.py; not checked by ear."
    (folder / "patch.json").write_text(json.dumps(pre, indent=1), "utf-8")
    rivals = sorted(({"synth": k, "distance": round(v, 3)} for k, v in m["by_synth"].items() if k != best["key"]), key=lambda r: r["distance"])
    part = part or SYNTH_PART.get(best["key"], "lead")
    rep = {"name": name, "source": source, "notes": [{"note": clip.note_name(n), "on": round(a, 3), "off": round(o, 3)} for a, n, _, o in m["target"].notes], "tuning_cents": round(m["target"].tune, 1),
           "synth": best["key"], "distance": round(best["cost"], 3), "meaning": words(best["cost"]), "started_from": best["origin"], "sounds_tried": m["tried"],
           "gaps": {k: {"gap": round(v, 2), "unit": PARTS[k][0], "share": round(v / PARTS[k][1], 2)} for k, v in best["parts"].items()},
           "nearest_preset": {"name": m["nearest"][0], "synth": m["nearest"][1], "distance": round(float(m["nearest"][2]), 3)} if m["nearest"] else None,
           "other_synths": rivals, "movement": movement(m, y), "settings": m["settings"], "echo_tempo": sp.tempo if any("echo" in k or "delay" in k for k in sp.floats) else None, "played": {k: round(float(v), 3) for k, v in play.items()}, "effects": fx,
           "old_matcher": {k: v for k, v in old.items() if k != "audio"} if old else None,
           "shrill": {"part": part, "above_2.5k_db": round(hf_db(y), 1), "original_db": round(hf_db(audio), 1), "limit_db": SHRILL[part]}, "remarks": list(remarks)}
    s = rep["shrill"]
    if s["above_2.5k_db"] > s["limit_db"]:
        rep["remarks"].append(f"This copy is over the never-shrill limit for {part} ({s['above_2.5k_db']} dB against {s['limit_db']}): it can't ship as it is.")
    worst = max(rep["gaps"], key=lambda k: rep["gaps"][k]["share"])
    rep["remarks"].append(f"The largest remaining gap is {worst}: {rep['gaps'][worst]['gap']} {rep['gaps'][worst]['unit']}.")
    own = EFFECTS[best["key"]]
    for k in ("echo", "reverb"):
        e = fx.get(k, {})
        if e.get("found") and e.get("sure") in ("good", "fair") and k not in own:
            size = f"{e['seconds']} s, feedback {e['feedback']}" if k == "echo" else f"about {e['rt60']} s, {e['level_db']} dB under the note"
            rep["remarks"].append(f"The recording seems to have {'an echo' if k == 'echo' else 'a reverb'} ({size}; {e['sure']}), but {best['key']} has none: the copy is without it.")
    p = fx.get("pumping", {})
    if p.get("found"):
        rep["remarks"].append(f"The part seems to duck {p['depth_db']} dB after each kick and come back in {p['recovery_ms']} ms ({p['sure']}). SynthKit has no sidechain, so this is a target for a mix effect.")
    if rep["echo_tempo"]:
        rep["remarks"].append(f"The synth's echo follows the tempo: this patch echoes at the measured time when the tempo is {rep['echo_tempo']:.0f} BPM.")
    close = [r["synth"] for r in rivals if r["distance"] < best["cost"] + 0.04]
    if close:
        rep["remarks"].append(f"{' and '.join(close)} came almost as close, so the choice of synth is not certain.")
    rep["remarks"].append("Settings marked unsure can be moved a lot without the measured sound changing much: another patch may sound the same.")
    (folder / "report.json").write_text(json.dumps(rep, indent=1, default=float), "utf-8")
    (folder / "report.html").write_text(page(rep, sp, [n for n, _ in clips], folder), "utf-8")
    return rep


def page(r, sp, clips, folder):
    """One file with the clips inside it, so it plays wherever it is opened."""
    e = lambda v: html.escape(str(v))
    row = lambda *c, t="td": "<tr>" + "".join(f"<{t}>{e(x)}</{t}>" for x in c) + "</tr>"
    tab = lambda head, rows: "<table>" + row(*head, t="th") + "".join(row(*x) for x in rows) + "</table>"
    names = {"original": "Original", "copy": "Copy", "old_matcher": "Old matcher's copy"}
    out = [f"<h1>{e(r['name'])}</h1><p>{e(r['source'] or '')} · note {e(', '.join(n['note'] for n in r['notes'][:8]))}</p>"]
    for n in clips + ["side_by_side"]:
        out.append(f"<p><b>{names.get(n, 'Original, copy, original, copy')}</b><br><audio controls preload=auto src='data:audio/wav;base64,{base64.b64encode((folder / (n + '.wav')).read_bytes()).decode()}'></audio></p>")
    out.append(f"<h2>Result</h2><p>Closest: <b>{e(r['synth'])}</b>, distance <b>{r['distance']}</b> ({e(r['meaning'])}). 0 is identical. "
               + (f"The nearest existing preset, {e(r['nearest_preset']['name'])}, is at {r['nearest_preset']['distance']}." if r["nearest_preset"] else "")
               + (f" The old matcher's result is at {r['old_matcher']['distance']}." if r["old_matcher"] else "") + " These are measurements: only listening can say whether it sounds right.</p>")
    out.append("<h2>What is uncertain</h2><ul>" + "".join(f"<li>{e(x)}</li>" for x in r["remarks"]) + "</ul>")
    if r["other_synths"]:
        out.append("<p>How close the other synths came (they got less of the search, so a narrow gap means little): " + e(", ".join(f"{o['synth']} {o['distance']}" for o in r["other_synths"])) + ".</p>")
    out.append("<h2>Gaps left</h2>" + tab(("What", "Gap", "Unit", "1.0 = clearly different"), [(k, v["gap"], v["unit"], v["share"]) for k, v in r["gaps"].items()]))
    out.append("<h2>Over time</h2>" + tab(("After the start", "Level, original", "copy", "Brightness, original", "copy"),
               [(f"{m['ms']} ms", f"{m['level'][0]} dB", f"{m['level'][1]} dB", *(f"{b} Hz" if b else "-" for b in m["bright"])) for m in r["movement"]]))
    out.append("<h2>Effects around it</h2>" + "".join(f"<h3>{e(k)}</h3>" + tab(("", ""), [(a, b) for a, b in v.items()]) for k, v in r["effects"].items() if isinstance(v, dict)))
    order = {"sure": 0, "fair": 1, "unsure": 2, "no audible effect here": 3}
    rows = sorted((s for s in r["settings"] if not s["id"].startswith("_")), key=lambda s: (order[s["verdict"]], -s["effect"]))
    out.append("<h2>Settings</h2><p>Effect: how much the distance grows when only this moves. Spread: how far it varies among near-equal matches (0 to 1).</p>"
               + tab(("Setting", "Value", "How sure", "Effect", "Spread"), [(s["id"], show(s["id"], s["value"], sp), s["verdict"], s["effect"], s["spread"]) for s in rows]))
    return ("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>" + e(r["name"]) + "</title><style>body{font:16px/1.5 system-ui;max-width:52rem;margin:2rem auto;padding:0 1rem;"
            "background:#12161c;color:#e4e8ee}table{border-collapse:collapse;margin:.5rem 0}td,th{padding:.2rem .8rem .2rem 0;text-align:left;border-bottom:1px solid #2c3440;vertical-align:top}audio{width:100%}</style>" + "".join(out))
