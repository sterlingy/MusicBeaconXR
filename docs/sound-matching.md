# Sound matching

`tools/match_sound.py` works out a SynthKit patch, and the effects around it, from a synth sound in a recording. It follows how the sound moves over time (filter sweeps, wobble, fast attacks), where `tools/analyze.py` and `web/tools/match_presets.mjs` compare averages. It is an analysis tool: it changes nothing in the app, the website or the presets.

It needs the Python environment in `tools/.venv` (set up as `tools/separate.py` describes) and Node. It takes any WAV, FLAC, MP3 or OGG: a stem from any splitter, or a sound on its own. Everything it writes goes to `analysis/match/`, which git ignores. Keep recordings, and anything made from them, out of the repository: it is public.

## Use

```
tools/.venv/Scripts/python.exe tools/match_sound.py find part.wav --start 60 --end 180
```

lists the notes that stand alone, best first, with the `--start` and `--end` to use. Look for many harmonics heard and a big gap to what comes before. A near-sine or a note buried in others says little about a synth.

```
tools/.venv/Scripts/python.exe tools/match_sound.py match part.wav --start 12.3 --end 14.1 --part bass
```

matches it. Then open `analysis/match/<name>/report.html`: the original and the copy at the same loudness, what was found and how sure each setting is. Beside it are `original.wav`, `copy.wav`, `side_by_side.wav`, `patch.json` (SynthKit's preset format) and `report.json`.

### From a song

A song in `analysis/input/` can be named instead of a file. Any part of its name that fits only one song will do:

```
tools/.venv/Scripts/python.exe tools/match_sound.py find fish-tank --stem other --start 40 --end 70
tools/.venv/Scripts/python.exe tools/match_sound.py match fish-tank --stem other --start 51.7 --end 52.77
```

- The part comes from the stems of `tools/separate.py`, in `analysis/stems-scnet/<song>/`. If the song isn't split yet, the splitter is run first. If its model isn't on the PC (a 214 MB download), the tool stops and gives the command to run instead.
- `--stem` is `other`, `bass`, `vocals` or `drums`. Synths are mostly in `other`, all together: no splitter separates one synth from another, so choose a moment where only one plays.
- The note is read from the original song when the other stems cover at most 2% of it, and from the stem otherwise. `find` shows how much is covered. `--source original` or `--source stem` overrides the choice. Echo, reverb, pumping and dynamics are always measured on the stem.
- The report says which was used and why. Two things can mislead the choice: another synth in the same stem isn't counted, and a synth that leaked into another stem counts as covering itself.
- The model's licence isn't stated, so nothing made from its stems may ship.

### Options

| Option | For |
| --- | --- |
| `--note E1` or `--note A3+C4+E4` | giving the note or chord instead of having it worked out; needed for chords |
| `--notes E1@0-0.3,E2@0.3-0.62` | giving every note of a phrase with its times, counted from `--start` |
| `--synth Undertow,Comet` | searching fewer synths (all five by default: Undertow, Comet, Lumen, Driftwood, Prism) |
| `--effort quick / normal / thorough` | about 1, 2 or 8 minutes on the studio PC |
| `--part bass` | the never-shrill limit to check, and the part the old matcher should copy |
| `--old` | also running the old matcher on the same clip, to compare |
| `--kick drums.wav`, `--bpm 123` | finding sidechain pumping, and naming echo times; `drums.wav` beside the clip is used if it is there |
| `--dry` | leaving the synth's own echo and reverb off |
| `--ignore-width` | parts whose stereo the splitter spoiled |

```
tools/.venv/Scripts/python.exe tools/match_sound.py effects part.wav --start 10 --end 40
```

estimates only the echo, reverb, pumping and dynamics.

## How it works

1. The clip's pitch, start and release are measured. What the recording holds just before the note (hiss, bleed) sets a floor, and nothing under it is judged.
2. The sound is measured over time: tone at three window sizes, loudness every 3 ms, brightness, harmonics 1 to 16, pitch, stereo width, and the speed and depth of any wobble.
3. SynthKit's own engine (the WebAssembly build, in Node) plays candidate patches, each compared with the clip moment by moment. The search starts from every preset and many random patches, follows several branches at once, and tries every option of every wave, filter and effect setting on the leaders.
4. Echo, reverb, pumping and dynamics are estimated from the wider stretch around the note. A found echo or reverb becomes part of the patch where the synth has one. The compressor, limiter and pumping belong to the whole mix (SynthKit's mix effects, `web/src/mixfx.js`), so those numbers are targets for them, not part of the patch.

**Distance** is the average gap over all the measures: 0 is identical. It is a measurement, not a judgement by ear. For scale, measured on 40 SynthKit presets (medians):

| Change to a preset | Distance |
| --- | --- |
| filter cutoff up 10% | 0.03 |
| filter cutoff up 25% | 0.07 |
| 10 cents sharp | 0.10 |
| filter cutoff doubled | 0.18 |
| the same patch an octave up | 1.2 |
| another preset of the same synth | 1.4 |

## What it can't tell

- Different settings can make the same sound. Each setting is marked sure, fair, unsure, or without audible effect here.
- One note can't show how a patch reacts to velocity, or how its filter follows the keyboard.
- A single smooth fade can be reverb or the synth's own release; the report says when it can't tell them apart.
- A compressor's ratio and threshold can't be read from its output, only how squashed the result is.
- Drums (Pulsar), Tangle's patch cables and the Sampler aren't searched. Prism's modulation is limited to three slots (LFO 1, envelope 2, envelope 3).
- A splitter's faults are part of its stem, and get matched along with the sound.

A matched patch is a starting point. Before one is proposed for shipping it needs a listen, and it must pass `tools/tone_check.gd`: the report's shrillness figure covers this one note only.

## Checks

```
tools/.venv/Scripts/python.exe tools/match_sound.py test --fx-only
tools/.venv/Scripts/python.exe tools/match_sound.py test --sounds 1
```

The first adds echoes, reverbs and pumping of known size to dry SynthKit phrases, plus traps that have none, and checks the estimates and the choice between song and stem (seconds). The second makes random SynthKit patches and matches them blind, without telling the matcher the synth, the note or the timing (about a minute each). It reports both how close the sound came and how many settings were recovered.

### Results, 2026-12-30

Effects: 16 of 16 known answers right, and the choice between song and stem right on all 4 of its made-up cases. Echo times came within a few milliseconds; reverb times within about a fifth on most tries, and further off for a long reverb between close notes.

Patches: 15 random patches, three per synth, at quick effort.

| | |
| --- | --- |
| Distance of the copy, median (worst) | 0.32 (0.59) |
| Distance of the nearest existing preset, median | 0.84 |
| The same two patches a fifth higher, a note never compared | 0.41 |
| Right synth picked | 9 of 15 |
| Audible choice settings right, when the synth was | 26 of 57 |
| Number settings within 10% of their range, when the synth was | 34 of 84 |

So it finds the sound far better than the settings: another synth or other waves often come as close. How fast a sound moves and how its loudness rises and falls are recovered best; oscillator mix, filter depth and Prism's settings worst. The worst case was a note heard at the wrong pitch, which `--note` avoids. Four of these sounds matched again at normal effort went from 0.32, 0.43, 0.44 and 0.46 to 0.17, 0.29, 0.32 and 0.37, so quick is only for a first look. Random patches are odder than most real ones.
