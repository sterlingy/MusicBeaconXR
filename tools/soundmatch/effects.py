"""Estimates the effects around a sound, apart from the patch: echo, reverb,
sidechain pumping and dynamics. Every answer says how sure it is and what else
could explain it, since a finished recording never shows the effect alone.
"""
import numpy as np
from scipy.signal import butter, sosfiltfilt

from .engine import SR
from .features import bank, db, spectra

HOP = 240  # 5 ms


def _bands(mono, n=1024, bands=20):
    X = spectra(mono, n, HOP, 7)
    P = X.real ** 2 + X.imag ** 2
    return P @ bank(n, bands, 80.0, 12000.0)[:, : P.shape[1]].T


def _level(x, ms=20):
    """dB every 5 ms."""
    k = int(SR * ms / 1000)
    p = np.concatenate([[0.0], np.cumsum(np.pad(np.asarray(x, np.float64) ** 2, (k // 2, k)))])
    i = np.arange(0, len(x), HOP)
    return db((p[i + k] - p[i]) / k)


def _rises(E, gap=8):
    """Onsets from band energies: (frame, size, band pattern)."""
    a = np.sqrt(E)
    a = (a + np.roll(a, 1, 0)) / 2
    d = np.maximum(0, a - np.roll(a, 4, 0))
    d[:5] = 0
    s = d.sum(1)
    out = []
    for i in range(2, len(s) - 2):
        w = s[max(0, i - gap): i + gap + 1]
        if s[i] == w.max() and s[i] > 0:
            out.append((i, float(s[i]), d[i]))
    return out, s, d


def echo(audio, bpm=None):
    """Looks for a delay at which onsets come back quieter, with the same tone,
    again and again. {found, seconds, first_repeat_db, feedback, sure, why}"""
    E = _bands(audio.mean(0))
    ons, s, d = _rises(E)
    if not ons:
        return {"found": False, "sure": "none", "why": "nothing starts in this stretch"}
    top = np.percentile([o[1] for o in ons], 95)
    strong = [o for o in ons if o[1] > 0.35 * top]
    floor = np.percentile(s, 30) + 1e-9
    lags = np.arange(12, 241)  # 60 ms to 1.2 s
    best = None
    peak = np.zeros(len(s), bool)
    peak[[o[0] for o in ons]] = True
    near = lambda i, w=2: max(range(max(0, i - w), min(len(s), i + w + 1)), key=lambda j: s[j])
    for T in lags:
        hits, clear, louder, l1, l2, sim, off = 0, 0, 0, [], [], [], []
        for i, a, pat in strong:
            if i + 2 * T + 3 >= len(s):
                continue
            j = near(i + T)
            r = s[j] / a
            if r > 1.05:
                louder += 1
                continue  # a new note covers the place where the echo would be
            clear += 1
            c = float(pat @ d[j] / (np.linalg.norm(pat) * np.linalg.norm(d[j]) + 1e-12))
            if peak[max(0, j - 1): j + 2].any() and s[j] > 3 * floor and r > 0.04 and c > 0.6:
                hits += 1
                l1.append(20 * np.log10(r))
                sim.append(c)
                off.append(j - i)
                k = near(i + 2 * T)
                if s[k] < s[j] * 1.05 and peak[max(0, k - 1): k + 2].any():
                    l2.append(20 * np.log10(max(s[k] / s[j], 1e-3)))
        if not hits or np.median(l1) > -1.0:
            continue  # an echo as loud as the note is a repeat someone played
        share = hits / clear
        spread = float(np.std(l1)) if len(l1) > 1 else 3.0
        second = len(l2) / hits
        score = share * np.mean(sim) * np.exp(-spread / 8) * (0.4 + 0.6 * second) * min(1, 0.6 + 0.1 * hits)
        if best is None or score > best[0] * 1.02:
            best = (score, float(np.mean(off)), share, spread, second, l1, l2, hits, clear, louder)
    if best is None or best[0] < 0.3:
        return {"found": False, "sure": "fair" if len(strong) >= 3 else "low", "score": round(float(best[0]), 2) if best else 0.0,
                "why": f"no delay repeats the {len(strong)} strong onsets quieter each time"}
    score, T, share, spread, second, l1, l2, hits, clear, louder = best
    first, step = float(np.median(l1)), float(np.median(l2)) if l2 else None
    # Could a player have done this? Then notes this far apart are sometimes louder than the one before.
    played = louder / (louder + hits) > 0.2
    sure = "good" if score > 0.6 and hits >= 3 and not played else "fair" if score > 0.42 and not played else "low"
    why = f"{hits} of {clear} onsets come back after this delay, {-first:.0f} dB quieter, level varying by {spread:.1f} dB"
    if played:
        why += f"; but {louder} onsets have a louder one at the same distance, so this may be the rhythm, not an echo"
    out = {"found": True, "seconds": round(float(T) * HOP / SR, 3), "first_repeat_db": round(first, 1),
           "feedback": round(10 ** (min(step, 0) / 20), 2) if step is not None else None, "score": round(float(score), 2), "sure": sure, "why": why}
    if bpm:
        beats = out["seconds"] * bpm / 60
        names = {0.25: "1/16", 1 / 3: "1/8 T", 0.5: "1/8", 0.75: "1/8 .", 1.0: "1/4", 1.5: "1/4 .", 2.0: "1/2"}
        b = min(names, key=lambda v: abs(np.log(v / beats)))
        if abs(np.log2(b / beats)) < 0.06:
            out["note_length"] = names[b]
    return out


def _falls(lev, low=15.0):
    """Stretches where the level falls at least `low` dB without coming back up: (start, end) frames."""
    out, i, n = [], 1, len(lev)
    floor, top = np.percentile(lev, 2), np.percentile(lev, 98)
    while i < n - 10:
        if lev[i] < top - 12:
            i += 1
            continue
        j, bottom, low_at = i, lev[i], i
        while j + 1 < n and lev[j + 1] < bottom + 3.5 and lev[j + 1] > max(floor + 3, top - 60):
            j += 1
            if lev[j] < bottom:
                bottom, low_at = lev[j], j
        if lev[i] - bottom >= low and low_at - i > 12:
            out.append((i, max(low_at, j - 10)))  # ending on the lowest dip would read too steep
            i = j
        i += 1
    return out


def _slope(t, y):
    """Straight-line fit: (dB per second, level at t[0], how well it fits 0..1)."""
    A = np.column_stack([t - t[0], np.ones(len(t))])
    c, *_ = np.linalg.lstsq(A, y, rcond=None)
    r = y - A @ c
    return c[0], c[1], 1 - r.var() / (y.var() + 1e-9)


def reverb(audio):
    """Decay time per band from the tails after notes end. A tail that bends (a
    quick drop, then a slower one) or that is wider than the note is reverb; a
    single straight fall may just be the synth's own release."""
    mono, side = audio.mean(0), (audio[0] - audio[1]) / 2
    lev = _level(mono)
    tails = _falls(_level(mono, 150))  # smooth: a reverb tail ripples by several dB
    if not tails:
        return {"found": False, "sure": "none", "why": "no exposed tail: nothing here falls 15 dB undisturbed"}
    bands = {}
    for name, lo, hi in (("low", 60, 300), ("mid", 300, 2000), ("high", 2000, 8000)):
        sos = butter(4, [lo, hi], "bandpass", fs=SR, output="sos")
        bands[name] = _level(sosfiltfilt(sos, mono), 30)
    wide = _level(side) - lev
    rows = []
    for a, b in tails:
        t = np.arange(a, b) * HOP / SR
        y = lev[a:b]
        n = len(y)
        if n < 24:
            continue
        # The release: the steepest 40 ms. Reverb is what falls more slowly after it.
        drop = y[:-8] - y[8:]
        p = int(drop[: max(1, n - 24)].argmax())
        s1 = _slope(t, y)
        r = {"at": a, "bend": False, "k": 0, "slope": s1[0]}
        k = p + 8
        while k < n - 16 and y[k] - y[k + 8] > drop[p] * 0.5:
            k += 1
        k = min(k + 10, n - 16)  # let the note itself die away first
        late = _slope(t[k:], y[k:])
        if drop[p] > 4 and late[0] < -3 and drop[p] / 0.04 > -2.5 * late[0] and y[k] - y[k:].min() > 6:
            # The slow line drawn back to the release: the reverb's level under the note.
            r.update(bend=True, k=k, slope=late[0], wet=late[1] - late[0] * (t[k] - t[p]) - y[p])
        elif p > n // 3:
            r["slope"] = _slope(t[p:], y[p:])[0]
        if r["slope"] >= -3:
            continue
        r["rt60"] = -60 / r["slope"]
        r["span"] = (a + r["k"], b)
        late, note = wide[a + max(r["k"], n // 2): b], wide[max(0, a - 20): a + 5]
        r["wider"] = float(np.median(late) - np.median(note))
        rows.append(r)
    if not rows:
        return {"found": False, "sure": "none", "why": "the tails found don't fall steadily"}
    med = lambda k, rs=rows: float(np.median([r[k] for r in rs if k in r])) if any(k in r for r in rs) else None
    bent = [r for r in rows if r["bend"]]
    use = bent if len(bent) * 2 >= len(rows) else rows
    # Each band's decay, from all the tails laid over each other: one tail alone is too bumpy.
    decay = {}
    for name, L in bands.items():
        quiet = np.percentile(L, 1) + 4
        cur = np.full((len(use), max(r["span"][1] - r["span"][0] for r in use)), np.nan)
        for i, r in enumerate(use):
            z = L[r["span"][0]: r["span"][1]]
            cur[i, : len(z)] = np.where(z > quiet, z - z[:6].mean(), np.nan)
        step = np.diff(cur, axis=1)
        ok = np.isfinite(step).sum(0) >= max(1, len(use) / 2)
        if ok[:12].all():
            end = int(np.argmin(ok)) if not ok.all() else len(ok)
            y = np.concatenate([[0.0], np.cumsum(np.nanmean(step[:, :end], 0))])
            q = _slope(np.arange(len(y)) * HOP / SR, y)
            if q[0] < -3 and q[2] > 0.7 and y.min() < -6:
                decay[name] = -60 / q[0]
    rt = [r["rt60"] for r in use]
    signs = (len(bent) * 2 >= len(rows)) + (med("wider") > 3)
    three = [decay[k] for k in ("low", "mid") if k in decay] + [med("rt60", use)]
    out = {"found": bool(signs), "rt60": round(float(np.median(three)), 2), "rt60_range": [round(float(np.percentile(rt, 20)), 2), round(float(np.percentile(rt, 80)), 2)],
           "rt60_low": decay.get("low"), "rt60_mid": decay.get("mid"), "rt60_high": decay.get("high"), "level_db": med("wet", use), "tails": len(rows)}
    for k in ("rt60_low", "rt60_mid", "rt60_high", "level_db"):
        out[k] = None if out[k] is None else round(float(out[k]), 2)
    out["dark"] = None if not out["rt60_high"] else round(float(out["rt60_high"] / out["rt60"]), 2)  # under 1: the highs die first
    steady = len(rt) >= 3 and np.std(np.log2(rt)) < 0.35 and max(three) < 1.5 * min(three)
    out["sure"] = "low" if not signs else "good" if signs == 2 and steady else "fair"
    out["why"] = (f"{len(rows)} tail{'s' * (len(rows) != 1)}; {len(bent)} drop fast and then slowly" + (f"; tails are {med('wider'):.0f} dB wider than the notes" if med("wider") > 3 else "")
                  + ("" if signs else "; a single straight fall can be the synth's own release, so this may not be reverb"))
    return out


def kicks(audio):
    """Kick times in a drum part, in seconds."""
    sos = butter(4, [35, 110], "bandpass", fs=SR, output="sos")
    x = sosfiltfilt(sos, audio.mean(0))
    e = np.sqrt(10 ** (_level(x, 15) / 10))
    d = np.maximum(0, e - np.roll(e, 4))
    d[:4] = 0
    thr = max(np.percentile(d, 98) * 0.4, 1e-4)
    out = []
    for i in range(2, len(d) - 2):
        if d[i] > thr and d[i] == d[max(0, i - 20): i + 21].max():
            out.append(max(0.0, (i - 3) * HOP / SR))
    return np.array(out)


def pumping(audio, kick_times, seed=0):
    """Does the part duck after each kick? Compared with the same measurement at
    shifted times, so a busy part isn't mistaken for a ducked one."""
    if len(kick_times) < 4:
        return {"found": False, "sure": "none", "why": f"only {len(kick_times)} kicks in this stretch (4 needed)"}
    lev = _level(audio.mean(0), 12)
    top = np.percentile(lev, 95)
    lev = np.maximum(lev, top - 50)
    k = np.round(np.asarray(kick_times) * SR / HOP).astype(int)
    gap = int(np.median(np.diff(k)))
    span = int(np.clip(gap, 30, 160))

    def curve(at):
        rows = [lev[i - 10: i + span] for i in at if i >= 10 and i + span <= len(lev)]
        rows = [r for r in rows if np.percentile(r, 80) > top - 25]
        return (np.median(rows, 0), len(rows)) if len(rows) >= 4 else (None, 0)

    def depth(c):
        return float(np.percentile(c[10 + span // 3:], 75) - c[8: 10 + min(30, span // 2)].min())

    c, n = curve(k)
    if c is None:
        return {"found": False, "sure": "none", "why": "the part is mostly silent around the kicks"}
    got = depth(c)
    rng = np.random.default_rng(seed)
    other = []
    for _ in range(60):
        q, m = curve(k + rng.integers(int(gap * 0.2), max(int(gap * 0.2) + 1, int(gap * 0.8)), len(k)))
        if q is not None:
            other.append(depth(q))
    usual = float(np.percentile(other, 95)) if other else 0.0
    low = 8 + int(c[8: 10 + min(30, span // 2)].argmin())
    plateau = np.percentile(c[10 + span // 3:], 75)
    # Recovery: the exponential return that fits the curve best, given as the time to come 90% of the way back.
    y, tt = c[low:], np.arange(len(c) - low) * HOP / SR
    fits = []
    for tau in np.geomspace(0.01, 0.6, 50):
        A = np.column_stack([np.ones(len(y)), -np.exp(-tt / tau)])
        q, *_ = np.linalg.lstsq(A, y, rcond=None)
        fits.append((((y - A @ q) ** 2).mean(), tau, q[1]))
    err, tau, fitted = min(fits)
    back = 2.3 * tau if fitted > 0.3 * got else None
    out = {"depth_db": round(got, 1), "usual_db": round(usual, 1), "lowest_after_ms": round((low - 10) * 5), "recovery_ms": round(1000 * float(back)) if back else None, "recovery_fit_db": round(float(np.sqrt(err)), 1), "kicks": n}
    out["found"] = bool(got > max(2.0, usual * 1.5))
    out["sure"] = "low" if not out["found"] else "good" if got > usual * 2.5 and n >= 8 and got < 25 else "fair"
    out["why"] = f"the median level around {n} kicks dips {got:.1f} dB; at other moments it dips up to {usual:.1f} dB"
    if out["found"] and got >= 25:
        out["why"] += "; a dip this deep is more likely the part resting on the kick than a compressor"
    return out


def dynamics(audio):
    """How squashed it is. The ratio and threshold of a compressor can't be read from its output, so these are targets only."""
    mono = audio.mean(0)
    peak = db(np.max(np.abs(audio)) ** 2 + 1e-14)
    lev = _level(mono, 400)
    on = lev > np.percentile(lev, 95) - 30
    rms = db((10 ** (lev[on] / 10)).mean())
    fast = _level(mono, 10)
    # Punch: how far the first 40 ms of each strong onset stands above the next 150 ms.
    ons, s, _ = _rises(_bands(mono))
    big = [o for o in ons if o[1] > 0.4 * max(q[1] for q in ons)] if ons else []
    punch = [fast[i: i + 8].max() - np.median(fast[i + 10: i + 40]) for i, *_ in big if i + 40 < len(fast)]
    return {"crest_db": round(float(peak - rms), 1), "loudness_range_db": round(float(np.percentile(lev[on], 95) - np.percentile(lev[on], 10)), 1),
            "punch_db": round(float(np.median(punch)), 1) if punch else None, "peak_db": round(float(peak), 1), "rms_db": round(float(rms), 1),
            "why": "targets for a mix effect; a compressor's own settings can't be recovered from its output"}


def for_synths(fx, bpm=None):
    """Turns the estimates into starting settings for each synth's own echo and reverb."""
    e, r = fx.get("echo", {}), fx.get("reverb", {})
    e = e if e.get("found") and e.get("sure") in ("good", "fair") else None
    r = r if r.get("found") and r.get("sure") in ("good", "fair") else None
    out = {}
    for s, div, idx in (("Comet", "delay.division", {2.0: 0, 1.0: 1, 1.5: 2, 0.5: 4, 0.75: 5, 0.25: 7}), ("Prism", "echo.time", {0.25: 0, 0.5: 1, 0.75: 2, 1.0: 3, 1.5: 4, 2.0: 5})):
        o = {"use": [], "fixed": {}}
        if e:
            # The synths' echoes follow the tempo: use the song's if a note length fits, else a tempo that makes one fit.
            beats = min(idx, key=lambda b: abs(np.log(e["seconds"] * (bpm or 110) / 60 / b)))
            o["use"].append("echo")
            o["fixed"][div] = idx[beats]
            o["tempo"] = float(np.clip(60 * beats / e["seconds"], 30, 300))
        out[s] = o
    for s in ("Lumen", "Driftwood", "Prism"):
        out.setdefault(s, {"use": [], "fixed": {}})
        if r:
            out[s]["use"].append("reverb")
    out["Undertow"] = {"use": [], "fixed": {}}
    return out
