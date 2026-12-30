"""Works out a SynthKit patch, and the effects around it, from a synth sound in
a recording, by following how the sound moves over time.

    tools/.venv/Scripts/python.exe tools/match_sound.py find  part.wav
    tools/.venv/Scripts/python.exe tools/match_sound.py match part.wav --start 12.3 --end 14.1 --part bass
    tools/.venv/Scripts/python.exe tools/match_sound.py effects part.wav --start 10 --end 40
    tools/.venv/Scripts/python.exe tools/match_sound.py test

A song in analysis/input/ can be named instead of a file, with the part wanted:

    tools/.venv/Scripts/python.exe tools/match_sound.py match fish-tank --stem bass --start 162.4 --end 163.1 --part bass

Results go to analysis/match/<name>/ (git ignores it): open report.html there to
listen and read. Usage notes: docs/sound-matching.md.
"""
import argparse
import json
import pathlib
import subprocess
import sys
import time
import warnings

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8", errors="replace")
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from soundmatch import clip, effects, songs  # noqa: E402  (sets the maths threads before numpy loads)
from soundmatch.engine import ROOT, SR, shared  # noqa: E402

import numpy as np  # noqa: E402

OUT = ROOT / "analysis" / "match"


def say(*a):
    print(*a, flush=True)


def around(a):
    """The stretch the effects are measured on: wider than the note, so echoes, tails and kicks show."""
    if a.fx_range:
        return a.fx_range
    s, e = a.start or 0.0, a.end
    return max(0.0, s - 12.0), (e + 12.0) if e else None


def all_effects(a, start, end):
    y = clip.load(a.wav, start, end)
    fx = {"echo": effects.echo(y, a.bpm), "reverb": effects.reverb(y), "dynamics": effects.dynamics(y)}
    kick = pathlib.Path(a.kick) if a.kick else pathlib.Path(a.wav).with_name("drums.wav")
    if kick.exists() and kick != pathlib.Path(a.wav):
        fx["pumping"] = effects.pumping(y, effects.kicks(clip.load(kick, start, end)))
    else:
        fx["pumping"] = {"found": False, "sure": "none", "why": "no drum part to find the kicks in (give one with --kick)"}
    fx["measured_on"] = f"{start:.1f} to {start + y.shape[1] / SR:.1f} s"
    return fx


def tell(fx):
    for k, v in fx.items():
        say(f"  {k}: " + (v if isinstance(v, str) else ", ".join(f"{a} {b}" for a, b in v.items() if a != "why" and b is not None) + (f"\n      {v['why']}" if "why" in v else "")))


def old_match(audio, notes, tune, part):
    """The averages-only matcher on the same clip, measured the way it was built for (tools/analyze.py)."""
    import librosa
    from analyze import part_profile
    mono = librosa.resample(audio.mean(0), orig_sr=SR, target_sr=22050)
    p = part_profile(mono, audio, "clip", None)
    b = p["bands"]
    short = {"sub": "sub_<60", "low": "low_60-250", "lowmid": "lowmid_250-1k", "mid": "mid_1-2k", "presence": "presence_2-5k"}
    t = {"role": part, "notes": [n[1] for n in notes][:8], "rate": round(len({n[0] for n in notes}) / (audio.shape[1] / SR), 3), "bright": p["brightness_hz"],
         "bands": {k: b[v] for k, v in short.items()}, "attack": p["attack_ms"], "decay": p["decay_to_-20db_ms"]}
    r = subprocess.run(["node", str(ROOT / "tools/soundmatch/old_matcher.mjs"), json.dumps(t)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        raise RuntimeError(r.stderr[-800:])
    got = json.loads(r.stdout.strip().splitlines()[-1])
    y = shared().render(got["instrument"], got["params"], notes, audio.shape[1] / SR, cents=tune)
    return {"synth": got["instrument"], "own_cost": round(got["cost"], 3), "asked_for": t, "params": got["params"], "audio": np.array(y)}


def pick(a):
    """Turns a song's name into its stem. Files are used as they are."""
    a.song, a.files, a.model = None, None, None
    if pathlib.Path(a.wav).is_file():
        if a.stem:
            raise SystemExit("--stem goes with a song's name; this is already a file.")
        return
    song = songs.find(a.wav)
    folder = songs.stems(song, say)
    a.files, a.model = songs.parts(folder)
    if a.stem not in a.files:
        raise SystemExit(f"Say which part of {song.stem} with --stem: {', '.join(a.files)} (synths are mostly in other)")
    a.song, a.wav = song, str(a.files[a.stem])
    say(f"{song.stem}, {a.stem} ({a.model} stem)")


UNLICENSED = "The splitter's model has no stated licence, so nothing made from its stems may ship."


def source(a):
    """Where to read the note itself: (file, how to describe it, remarks)."""
    if not a.song:
        return a.wav, pathlib.Path(a.wav).name, []
    share, below = songs.exposure(a.files, a.stem, a.start, a.end)
    use = a.source if a.source != "auto" else "original" if share <= songs.COVERED else "stem"
    fact = f"the other parts cover {share:.0%} of the note and are {below:.0f} dB below it"
    say(f"Note read from the {'original mix' if use == 'original' else 'stem'}: {fact}.")
    if use == "original":
        said = [f"The note was read from the original mix, not a stem: {fact}. Effects were measured on the stem, over a wider stretch. {UNLICENSED}"]
        if share > songs.COVERED:
            said.append("Those other parts are in the clip and were matched along with the note.")
        return str(a.song), f"{a.song.name} (original mix; {a.stem})", said
    return a.wav, f"{a.song.name} ({a.model} stem: {a.stem})", [f"The note was read from the {a.model} stem, whose faults are matched along with it: {fact}. {UNLICENSED}"]


def do_find(a):
    found = clip.exposed(a.wav, a.count, start=a.start or 0.0, end=a.end, fmin=a.fmin)
    say("Notes that stand alone, best first (on harmonics: share of the sound that belongs to that note):")
    for f in found:
        say(f"  --start {f['start']} --end {f['end']}   {f['note']:4}  on harmonics {f['on_harmonics']:.0%}, {f['harmonics_heard']} harmonics heard, {f['quiet_before_db']} dB above what comes before, score {f['score']}"
            + (f", other parts cover {songs.exposure(a.files, a.stem, f['start'], f['end'])[0]:.0%}" if a.song else ""))


def do_effects(a):
    s = a.start or 0.0
    tell(all_effects(a, s, a.end))


def do_match(a):
    from soundmatch import match as M, report
    t0 = time.time()
    if a.start is None:
        f = clip.exposed(a.wav, 1, fmin=a.fmin)
        if not f:
            raise SystemExit("No exposed note found. Give --start and --end.")
        a.start, a.end = f[0]["start"], f[0]["end"]
        say(f"Best exposed note: {f[0]['note']} at {a.start} to {a.end} s")
    if a.song and a.end is None:
        raise SystemExit("Give --end too: the note or short phrase to match.")
    if a.end is not None and a.end - (a.start or 0) > 6:
        raise SystemExit("Choose at most 6 seconds: one note, or a short phrase.")
    wav, described, where = source(a)
    y = clip.load(wav, a.start, a.end)
    if y.shape[1] > 6 * SR:
        raise SystemExit("Choose at most 6 seconds: one note, or a short phrase.")
    # A little silence in front, so a note that starts at once still has a start.
    lead = int(0.05 * SR)
    y = np.concatenate([np.zeros((2, lead), np.float32), y], 1)
    notes, tune, remarks = clip.segment(y, [clip.note_number(n) for n in a.note.split("+")] if a.note else None)
    remarks = where + remarks
    if a.notes:
        notes = [(on + 0.05, n, v, off + 0.05) for on, n, v, off in clip.given_notes(a.notes)]
    fx = all_effects(a, *around(a))
    if fx["echo"]["found"] and fx["echo"]["sure"] in ("good", "fair") and not (a.notes or a.dry):
        played = clip.drop_echoes(y, notes, fx["echo"]["seconds"])
        if len(played) < len(notes):
            remarks.append(f"{len(notes) - len(played)} quieter repeats were taken as echoes, not notes; if they were played, give the notes with --notes.")
            notes = played
    say("Notes: " + ", ".join(f"{clip.note_name(n)} at {on - 0.05 + a.start:.2f} s for {off - on:.2f} s" for on, n, _, off in notes) + f"; tuned {tune:+.0f} cents")
    bed = None
    first = a.start + notes[0][0] - 0.05
    if first > 0.2:
        bed = clip.load(wav, max(0.0, first - 0.35), first - 0.03)
        above = clip.envelope(y.mean(0)).max() - np.median(clip.envelope(bed.mean(0)))
        say(f"The note stands {above:.0f} dB above what comes just before it; nothing under that is judged.")
        if above < 25:
            remarks.append(f"The note is only {above:.0f} dB above the sound before it (bleed, hiss or an older tail), so its quiet parts can't be read.")
    say("Effects around it:")
    tell(fx)
    use = {} if a.dry else effects.for_synths(fx, a.bpm)
    say("Searching:")
    m = M.match(y, notes, tune, a.synth.split(",") if a.synth else None, use, a.bpm, a.effort, a.seed, ignore_width=a.ignore_width, bed=bed, log=say)
    old = None
    if a.old:
        say("Running the old matcher on the same clip:")
        old = old_match(y, notes, tune, a.part or "lead")
        d, parts, _ = m["target"].distance(old["audio"])
        old.update(distance=round(d, 3), gaps={k: round(v, 2) for k, v in parts.items()})
    name = a.name or f"{pathlib.Path(a.wav).parent.name}-{pathlib.Path(a.wav).stem}-{a.start:g}"
    rep = report.write(OUT / name, name, y, m, fx, a.part, old, f"{described}, {a.start:g} to {a.end if a.end else 'end'} s", remarks)
    say(f"\n{rep['synth']}: distance {rep['distance']} ({rep['meaning']}); nearest preset {rep['nearest_preset']['name']} {rep['nearest_preset']['distance']}" + (f"; old matcher {old['distance']}" if old else ""))
    for r in rep["remarks"]:
        say("  - " + r)
    say(f"{rep['sounds_tried']} sounds tried in {time.time() - t0:.0f} s. Listen: {OUT / name / 'report.html'}")


def do_test(a):
    from soundmatch import recovery, recovery_fx
    say("Effects, known answers:")
    fx = recovery_fx.run(say)
    for r in songs.check():
        fx.append(r)
        say(f"  {'pass' if r[1] else 'FAIL'}  {r[0]}: {r[2]}")
    say(f"{sum(ok for _, ok, _ in fx)} of {len(fx)} right")
    if a.fx_only:
        return 0 if all(ok for _, ok, _ in fx) else 1
    say("\nPatches with known settings, matched blind:")
    folder = OUT / "recovery"
    folder.mkdir(parents=True, exist_ok=True)
    rows = recovery.run(a.sounds, a.synth.split(",") if a.synth else None, a.effort, a.seed, save=folder, log=say)
    s = recovery.summary(rows)
    (folder / "results.json").write_text(json.dumps({"summary": s, "sounds": rows}, indent=1), "utf-8")
    say("\n" + json.dumps(s, indent=1))
    # A pass: on the whole much closer than any preset, and never worse than one.
    good = s["distance_median"] < 0.5 * s["nearest_preset_median"] and all(r["distance"] < r["nearest_preset"] for r in rows)
    return 0 if good and all(ok for _, ok, _ in fx) else 1


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("find", "match", "effects"):
        q = sub.add_parser(name)
        q.add_argument("wav", help="a recording, or the name (or part of it) of a song in analysis/input/")
        q.add_argument("--stem", help="with a song's name: which part, e.g. other, bass")
        q.add_argument("--start", type=float)
        q.add_argument("--end", type=float)
        q.add_argument("--fmin", type=float, default=30.0, help="lowest pitch to look for, Hz")
        if name == "find":
            q.add_argument("--count", type=int, default=8)
            continue
        q.add_argument("--bpm", type=float)
        q.add_argument("--kick", help="the song's drum part (default: drums.wav beside the clip)")
        if name == "effects":
            continue
        q.add_argument("--source", choices=["auto", "original", "stem"], default="auto", help="with a song's name: where to read the note (auto: the original mix if the part is alone there)")
        q.add_argument("--note", help="A3, or a chord: A3+C4+E4 (default: worked out)")
        q.add_argument("--notes", help="every note with its times from --start: E1@0-0.3,E2@0.3-0.62")
        q.add_argument("--part", choices=["bass", "keys", "lead", "pluck", "texture", "pad"], help="for the never-shrill limit and the old matcher")
        q.add_argument("--synth", help="only these, e.g. Undertow,Comet (default: all five)")
        q.add_argument("--effort", choices=["quick", "normal", "thorough"], default="normal")
        q.add_argument("--fx-range", type=float, nargs=2, metavar=("START", "END"), help="where to measure effects (default: 12 s each side)")
        q.add_argument("--dry", action="store_true", help="leave the synth's own echo and reverb off")
        q.add_argument("--ignore-width", action="store_true", help="for parts whose stereo the separation spoiled")
        q.add_argument("--old", action="store_true", help="also run web/tools/match_presets.mjs on the clip, to compare")
        q.add_argument("--seed", type=int, default=1)
        q.add_argument("--name")
    q = sub.add_parser("test")
    q.add_argument("--sounds", type=int, default=1, help="per synth")
    q.add_argument("--synth")
    q.add_argument("--effort", choices=["quick", "normal", "thorough"], default="quick")
    q.add_argument("--fx-only", action="store_true")
    q.add_argument("--seed", type=int, default=7)
    a = p.parse_args()
    if a.cmd != "test":
        pick(a)
    return {"find": do_find, "match": do_match, "effects": do_effects, "test": do_test}[a.cmd](a) or 0


if __name__ == "__main__":
    sys.exit(main())
