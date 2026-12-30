"""Finds a song's parts for the matcher: the stems tools/separate.py writes, and
the original mix where the wanted part is alone enough in it.

Only reads what the splitter leaves (analysis/stems-scnet/<song>/parts.json and
the part files), so the splitter can change without this changing.
"""
import json
import subprocess
import sys

import numpy as np

from . import clip
from .engine import ROOT, SR
from .features import WINDOWS, bank, db, spectra

INPUT = ROOT / "analysis" / "input"
STEMS = ROOT / "analysis" / "stems-scnet"
WEIGHTS = ROOT / "analysis" / "models" / "scnet"
# The original is used when the other parts cover at most this much of the note.
COVERED = 0.02


def slug(name):
    """As tools/separate.py names a song's folder."""
    keep = "".join(c if c.isalnum() else "-" for c in name.lower())
    return "-".join(p for p in keep.split("-") if p)[:60] or "song"


def find(name):
    """The song file in analysis/input/ whose name is, or uniquely contains, `name`."""
    files = [p for p in sorted(INPUT.glob("*")) if p.is_file() and not p.name.startswith(".")]
    want = slug(name)
    hits = [p for p in files if want in (slug(p.stem), slug(p.name))] or [p for p in files if want in slug(p.stem)]
    if len(hits) == 1:
        return hits[0]
    what = "matches several songs" if hits else "is neither a file nor a song in analysis/input/"
    raise SystemExit(f"'{name}' {what}. Songs: " + ", ".join(p.stem for p in hits or files))


def stems(song, say=print):
    """The folder of the song's stems, splitting it first if that hasn't been done."""
    folder = STEMS / slug(song.stem)
    # parts.json is written last: without it the splitter hasn't finished.
    if not (folder / "parts.json").exists():
        if folder.exists() and any(folder.glob("*.wav")):
            raise SystemExit(f"{folder.name} is half split: another run may be writing it. Wait for its parts.json, or run tools/separate.py again.")
        if not any(WEIGHTS.glob("*.ckpt")):
            raise SystemExit("This song isn't split yet, and the splitter's model isn't on this PC (a 214 MB download). To get both, run: "
                             f'tools/.venv/Scripts/python.exe tools/separate.py "{song}"')
        say(f"Splitting {song.name} first (tools/separate.py):")
        if subprocess.run([sys.executable, str(ROOT / "tools" / "separate.py"), str(song)]).returncode or not (folder / "parts.json").exists():
            raise SystemExit("The splitter failed: see its message above.")
    return folder


def parts(folder):
    """{part: file}, and the model that made them."""
    info = json.loads((folder / "parts.json").read_text("utf-8"))
    return {k: folder / v["file"] for k, v in info["parts"].items()}, info.get("model", "unknown")


def covered(part, others):
    """How much of a part the rest of the song hides, 0..1, and how far below it the
    rest is in dB. Judged in each band every 5 ms, since a quiet hi-hat covers the
    highs of a loud bass: a spot counts when the rest comes within 12 dB of it."""
    n, hop, bands = WINDOWS["fast"]

    def tone(y):
        X = spectra(y.mean(0), n, hop)
        return db((X.real ** 2 + X.imag ** 2) @ bank(n, bands)[:, : X.shape[1]].T)

    a, b = tone(part), tone(others)
    a, b = a[: len(b)], b[: len(a)]
    top = a.max()
    # What can be heard of the part, louder spots counting for more; and anything
    # the rest plays where the part is silent.
    w = np.clip((np.maximum(a, b) - top + 50) / 50, 0, None)
    share = float((w * (b > a - 12)).sum() / (w.sum() + 1e-9))
    return share, float(10 * np.log10((part ** 2).mean() + 1e-14) - 10 * np.log10((others ** 2).mean() + 1e-14))


def exposure(files, part, start, end):
    """covered() for one part of a song over a stretch of time."""
    a = clip.load(files[part], start, end)
    rest = [clip.load(f, start, end) for k, f in files.items() if k != part]
    n = min(y.shape[1] for y in [a, *rest])
    return covered(a[:, :n], sum(y[:, :n] for y in rest))


def check():
    """Known answers for the choice between original and stem: [(test, passed, what it said)]."""
    t = np.arange(SR) / SR
    rng = np.random.default_rng(1)
    bass = np.tile(sum(np.sin(2 * np.pi * 55 * k * t) / k for k in range(1, 30)) * 0.2 * np.exp(-2 * t), (2, 1)).astype(np.float32)
    hiss = np.diff(rng.standard_normal(SR + 1))
    hat = np.tile(hiss * np.exp(-((t % 0.25) * 40)) * 0.02, (2, 1)).astype(np.float32)
    out = []
    for name, rest, alone in (("alone", bass * 0, True), ("faint bleed 50 dB down", bass[:, ::-1] * 0.003, True), ("quiet hi-hats over it", hat, False), ("another part as loud", np.roll(bass, 9000, 1), False)):
        c, d = covered(bass, rest)
        out.append((f"original or stem: {name}", (c <= COVERED) == alone, f"{c:.1%} covered, the rest {min(d, 99):.0f} dB below"))
    return out
