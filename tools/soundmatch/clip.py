"""Reads clips and finds the notes in them."""
import numpy as np
import soundfile as sf

from .engine import SR
from .features import db

NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]


def note_name(m):
    m = int(round(m))
    return f"{NAMES[m % 12]}{m // 12 - 1}"


def note_number(s):
    """'A3', 'F#2', 'Bb1' or a MIDI number."""
    try:
        return float(s)
    except ValueError:
        pass
    s = s.strip()
    base = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[s[0].upper()]
    i = 1
    while i < len(s) and s[i] in "#b♯♭":
        base += 1 if s[i] in "#♯" else -1
        i += 1
    return base + 12 * (int(s[i:]) + 1)


def load(path, start=None, end=None):
    """Any WAV (or FLAC, MP3, OGG) as float32 [2, frames] at 48 kHz."""
    info = sf.info(str(path))
    a = int((start or 0) * info.samplerate)
    b = int(end * info.samplerate) if end is not None else None
    y, sr = sf.read(str(path), start=max(0, a), stop=b, dtype="float32", always_2d=True)
    y = y.T
    y = np.vstack([y, y]) if len(y) == 1 else y[:2]
    if sr != SR:
        import soxr
        y = soxr.resample(y.T, sr, SR).T
    return np.ascontiguousarray(y, np.float32)


def save(path, y):
    sf.write(str(path), np.clip(y, -1, 1).T, SR, subtype="PCM_24")


def pitch(mono, fmin=30.0, fmax=1600.0):
    """(times, midi, sureness), every 10.7 ms at 24 kHz."""
    import librosa
    y = librosa.resample(mono, orig_sr=SR, target_sr=24000)
    f0, _, p = librosa.pyin(y, fmin=fmin, fmax=fmax, sr=24000, frame_length=2048 if fmin > 60 else 4096, hop_length=256, fill_na=np.nan)
    m = librosa.hz_to_midi(f0)
    # pYIN is unsure of detuned layers even when it is right, so judge by steadiness as well.
    med = np.array([np.nanmedian(w) if np.isfinite(w).sum() > 2 else np.nan for w in np.lib.stride_tricks.sliding_window_view(np.pad(m, 3, constant_values=np.nan), 7)])
    steady = np.abs(m - med) < 0.45
    return np.arange(len(f0)) * 256 / 24000, m, np.where(steady, np.maximum(p, 0.4), np.minimum(p, 0.2))


def envelope(mono, hop=240, k=960):
    """Loudness in dB every 5 ms over 20 ms."""
    p = np.concatenate([[0.0], np.cumsum(np.pad(mono.astype(np.float64) ** 2, (k // 2, k)))])
    i = np.arange(0, len(mono), hop)
    return db((p[i + k] - p[i]) / k)


def onset(mono, near, back=0.12, ahead=0.12):
    """The moment a note starts, to about 3 ms: the last point before the rise where it is still quiet."""
    a, b = max(0, int((near - back) * SR)), min(len(mono), int((near + ahead) * SR))
    seg = mono[a:b].astype(np.float64)
    if len(seg) < 960:
        return near
    k, hop = 144, 48
    c = np.concatenate([[0.0], np.cumsum(np.pad(seg ** 2, (k, 0)))])
    e = np.sqrt((c[np.arange(k, len(c), hop)] - c[np.arange(0, len(c) - k, hop)]) / k)
    pk = int(e.argmax())
    # Start from the quietest moment before the peak, judged over 12 ms: a low
    # note's own cycle dips to nothing every few milliseconds.
    smooth = np.convolve(e[: pk + 1], np.ones(12) / 12, "same") if pk > 12 else e[: pk + 1]
    q = int(smooth.argmin())
    lo = e[q]
    over = np.where(e[q: pk + 1] > lo + 0.08 * (e[pk] - lo))[0]
    return (a + (q + max(0, over[0] - 1) if len(over) else 0) * hop) / SR


def segment(audio, midi=None):
    """The notes in a clip: ([(on, midi, velocity, off)], cents off concert pitch, remarks).
    midi: the pitch if it is known (one note, or a chord as a list)."""
    mono = audio.mean(0)
    secs = len(mono) / SR
    env = envelope(mono)
    top = env.max()
    t_env = np.arange(len(env)) * 240 / SR
    remarks = []
    loud = np.where(env > top - 35)[0]
    begin = onset(mono, t_env[loud[0]])
    chord = None
    if midi is not None:
        chord = [float(m) for m in np.atleast_1d(midi)]
        fmin, fmax = 440 * 2 ** ((min(chord) - 74) / 12), 440 * 2 ** ((min(chord) - 64) / 12)
        t, m, p = pitch(mono, max(25, fmin), fmax)
    else:
        t, m, p = pitch(mono)
    lev = np.interp(t, t_env, env)
    ok = ~np.isnan(m) & (p > 0.3) & (lev > top - 35)
    if midi is not None:
        dev = m[ok] - min(chord)
        tune = 100 * float(np.median(dev)) if ok.sum() > 5 and abs(np.median(dev)) < 0.7 else 0.0
        if ok.sum() <= 5:
            remarks.append("The given note could not be confirmed in the clip; its tuning is a guess.")
        spans = [(begin, None)]
    else:
        if ok.sum() < 5:
            raise SystemExit("No clear pitch in this clip. Give the note with --note, or choose another moment.")
        tune = 100 * float(np.angle(np.exp(2j * np.pi * m[ok]).mean()) / (2 * np.pi))
        q = np.round(m - tune / 100)
        # Runs of one pitch, at least 60 ms long, bridging short gaps.
        spans, cur, last = [], None, 0.0
        for ti, qi, good in zip(t, q, ok):
            if not good:
                continue
            if cur is not None and qi == cur[1] and ti - last < 0.12:
                last = cur[2] = ti
            else:
                cur = [ti, qi, ti]
                spans.append(cur)
                last = ti
        spans = [s for s in spans if s[2] - s[0] >= 0.06]
        if not spans:
            raise SystemExit("No steady pitch in this clip. Give the note with --note, or choose another moment.")
        # A decaying note's last breath often reads an octave away: fold it into the note before.
        merged = [spans[0]]
        for s in spans[1:]:
            last = merged[-1]
            i, j = int(s[0] / 0.005), int(last[0] / 0.005)
            rise = env[i: i + 16].max() - env[max(0, i - 12): i + 1].min()
            step, brief = abs(s[1] - last[1]), min(s[2] - s[0], last[2] - last[0]) < 0.11
            # Not a new note: no fresh start, and the same pitch, an octave slip or a moment's wobble.
            if rise < 6 and (step % 12 == 0 or brief and step <= 2) or env[i: i + 20].max() < env[j: j + 40].max() - 24:
                if s[2] - s[0] > last[2] - last[0] and step % 12:
                    last[1] = s[1]
                last[2] = s[2]
            else:
                merged.append(s)
        spans = []
        for n, s in enumerate(merged):
            on = onset(mono, s[0]) if n else begin
            stop = onset(mono, merged[n + 1][0]) if n + 1 < len(merged) else min(secs, s[2] + 0.05)
            spans += octaves(mono, on, stop, s[1], tune)
    notes = []
    for i, (on, n) in enumerate(spans):
        nxt = spans[i + 1][0] if i + 1 < len(spans) else secs
        off = note_off(env, on, nxt)
        for c in chord or [n]:
            notes.append((float(on), int(round(c)), 0.8, float(off)))
    return notes, tune, remarks


def octaves(mono, on, stop, midi, tune):
    """Pitch trackers mix up octaves, and a jump of one without a new attack is easy
    to miss. The odd harmonics settle it: they vanish when the note is an octave higher."""
    step, half = 0.02, 0.06
    t = np.arange(on + half, stop - half, step)
    if len(t) < 6:
        return [(on, midi)]
    high = np.array([octave_up(mono, x - half, x + half, midi + tune / 100) for x in t])
    # Only runs of at least 100 ms count.
    runs, i = [], 0
    while i < len(t):
        j = i
        while j + 1 < len(t) and high[j + 1] == high[i]:
            j += 1
        if (j - i + 1) * step >= 0.1 or not runs:
            if runs and runs[-1][1] == high[i]:
                pass
            else:
                runs.append((t[i] - step / 2, high[i]))
        i = j + 1
    return [(on if k == 0 else float(a), midi + 12 * bool(h)) for k, (a, h) in enumerate(runs)]


def drop_echoes(audio, notes, seconds):
    """The notes without those that are only the echo of an earlier one: the same
    pitch (or an octave slip of it), `seconds` or a multiple later, and quieter."""
    env = envelope(audio.mean(0))
    peak = lambda on: env[int(on / 0.005): int(on / 0.005) + 16].max()
    keep = []
    for n in notes:
        late = [(n[0] - k[0]) / seconds for k in keep if (n[1] - k[1]) % 12 == 0 and peak(n[0]) < peak(k[0]) - 1]
        if not any(r > 0.5 and abs(r - round(r)) * seconds < 0.03 for r in late):
            keep.append(n)
    return keep


def given_notes(text):
    """'E1@0-0.3,E2@0.3-0.62' (seconds from the clip's start) as notes."""
    out = []
    for item in text.split(","):
        n, span = item.split("@")
        a, b = span.split("-")
        out.append((float(a), int(round(note_number(n))), 0.8, float(b)))
    return sorted(out)


def other_notes(audio, notes, count=4):
    """Transpositions worth trying besides octaves: a patch whose oscillators are
    an interval apart is often heard at a pitch neither of them plays."""
    mono = audio.mean(0)
    S = np.abs(np.fft.rfft(mono * np.hanning(len(mono)), 1 << 17)) ** 2
    hz = np.fft.rfftfreq(1 << 17, 1 / SR)
    root = min(n[1] for n in notes)
    out = []
    top = S.max()
    wide = 4 * SR / len(mono)  # how blurred a peak is in a clip this short, Hz
    known = 440 * 2 ** ((root - 69) / 12)
    for k in (0.5, 1, 2):
        S[np.abs(hz - known * k) < max(wide, 0.05 * known * k)] = 0
    S[(hz < 28) | (hz > 1200)] = 0
    while len(out) < count and S.max() > 1e-3 * top:
        f = hz[S.argmax()]
        S[np.abs(hz - f) < max(wide, 0.05 * f)] = 0
        st = int(round(69 + 12 * np.log2(f / 440) - root))
        if st not in (0, -12, 12) and st not in out and 24 <= root + st <= 96:
            out.append(st)
    return out


def octave_up(mono, a, b, midi):
    """Between a and b seconds, is the sound really an octave above `midi`? Then
    harmonics 3, 5 and 7 are gone, and the first is only a leftover."""
    seg = mono[max(0, int(a * SR)): int(b * SR)]
    S = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 1 << 16)) ** 2
    hz = np.fft.rfftfreq(1 << 16, 1 / SR)
    f = 440 * 2 ** ((midi - 69) / 12)
    at = [db(S[np.abs(hz - f * h) < max(2.0, 0.03 * f * h)].max()) for h in range(1, 8)]
    return max(at[2], at[4], at[6]) < max(at[1], at[3], at[5]) - 18 and at[0] < at[1] - 5


def note_off(env, on, nxt):
    """Where the note is let go: the sharpest bend downwards after its peak
    (only a first guess; the search moves it)."""
    a, b = int(on / 0.005), min(len(env), int(nxt / 0.005))
    e = np.maximum(env[a:b], env[a:b].max() - 50)
    if len(e) < 30:
        return nxt
    pk = int(e[: max(10, len(e) // 2)].argmax())
    k = 10
    best, at = 6.0, None
    for i in range(max(pk, k) + 2, len(e) - k):
        bend = (e[i - k] - e[i]) * -1 + (e[i] - e[i + k])
        if bend > best:
            best, at = bend, i
    return on + (at if at is not None else len(e)) * 0.005


def exposed(path, count=8, length=2.0, start=0.0, end=None, fmin=30.0):
    """Moments in a part where one note stands alone: long, clear pitch, quiet
    before it, little else going on. Best first: [{start, end, note, score}]"""
    y = load(path, start, end)
    mono = y.mean(0)
    env = envelope(mono)
    top = np.percentile(env, 99)
    t, m, p = pitch(mono, fmin=fmin)
    lev = np.interp(t, np.arange(len(env)) * 0.005, env)
    q = np.round(m)
    out, i = [], 0
    while i < len(t):
        if np.isnan(q[i]) or p[i] < 0.3 or lev[i] < top - 25:
            i += 1
            continue
        j = i
        while j + 1 < len(t) and (q[j + 1] == q[i] or p[j + 1] < 0.3) and lev[j + 1] > lev[i: j + 2].max() - 30:
            j += 1
        dur = t[j] - t[i]
        if dur >= 0.18:
            a = int(t[i] * SR)
            seg = mono[a: a + int(min(dur, length) * SR)]
            # Share of the sound that sits on the note's harmonics.
            S = np.abs(np.fft.rfft(seg * np.hanning(len(seg)), 1 << 17)) ** 2
            hz = np.fft.rfftfreq(1 << 17, 1 / SR)
            f = 440 * 2 ** ((np.nanmedian(m[i: j + 1]) - 69) / 12)
            h = hz / f
            on_h = (np.abs(h - np.round(h)) * f < np.maximum(6, 0.012 * hz)) & (h > 0.5)
            use = (hz > 30) & (hz < 8000)
            pure = float(S[use & on_h].sum() / (S[use].sum() + 1e-12))
            k = int(t[i] / 0.005)
            before = env[max(0, k - 40): max(1, k - 6)].mean() if k > 8 else -90
            peak = env[k: k + 60].max()
            quiet = float(np.clip((peak - before) / 30, 0, 1))
            # Harmonics that stand clear of the gaps between them: a near-sine says little about a synth.
            top_h = S[(h > 0.8) & (h < 1.2)].max()
            heard = 0
            for n in range(1, 21):
                hit, gap = S[np.abs(h - n) < 0.06], S[(np.abs(h - n) > 0.3) & (np.abs(h - n) < 0.5)]
                heard += len(hit) > 0 and hit.max() > 1e-5 * max(top_h, 1e-20) and hit.max() > 10 * np.median(gap)
            score = pure * 2 + quiet * 2 + min(heard, 12) / 12 + min(dur, length) / length + float(np.nanmean(p[i: j + 1])) * 0.5 + np.clip((peak - top) / 30, -1, 0)
            stop = min(t[j] + 0.35, t[i] + length)
            out.append({"start": round(start + max(0, t[i] - 0.06), 3), "end": round(start + stop, 3), "note": note_name(np.nanmedian(m[i: j + 1])),
                        "on_harmonics": round(pure, 2), "harmonics_heard": int(heard), "quiet_before_db": round(float(peak - before), 1), "score": round(float(score), 2)})
        i = j + 1
    out.sort(key=lambda o: -o["score"])
    return out[:count]
