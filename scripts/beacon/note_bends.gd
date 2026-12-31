class_name NoteBends
extends RefCounted
## Expression on single notes: slides, scoops, bends, falls and slow vibrato.
## The twin of web/src/bends.js (tests/mixer_check.gd keeps them equal).
##
## A song writes them on a note in scale steps (`slide`, `bend`, `turn`, `vib`,
## and `tone` and `to` for one note of a chord; the format is in
## web/src/song.js). BeaconMixer turns those into semitones for the chord, key
## and octave the note is heard in, so a move always starts and ends on notes of
## the scale. This plays them: as the music runs it gives the bend of every
## moving note, every 5 ms, for JamSynth.note_bend.

## Sounds whose notes stay where they're struck: by family or by name. Bars,
## bells and the felt piano don't bend.
const STILL := {
	"bass": ["River Tar"], # a second tone ten semitones under its note, too low to bend
	"keys": ["Felt Keys"],
	"pluck": ["Mallet", "Bell", "Thumb", "Shimmer", "Drops", "Marimba", "Temple Bell", "Glass Drops"],
	"texture": ["Echo Bell", "FM Bell"],
}
## Driftwood's strings that sound up to half a semitone flat, which a bend would
## show up. They stay still too, except in a song whose strings are in tune (its
## `inTune`) on a SynthKit that can tune them.
const FLAT := {"pluck": ["Palm", "Muted Pluck", "Hush Koto", "Scale Koto"]}
## How far a recorded instrument's note may move, in semitones. The ones not listed never do: piano, harp, mallets, drums.
const SAMPLED_REACH := {
	"contrabass": 7, "contrabass_pizz": 7, "tuba": 4, "bassoon": 5, "horn": 4, "flute": 3, "clarinet": 5, "oboe": 3, "trumpet": 4, "trombone": 5, "strings": 3, "strings_pizz": 4,
}
const SYNTH_REACH := 12
static var _still := {} # role -> {preset: true}, read from the catalog the first time (the scripts load each other, so not before)
static var _flat := {}

## Seconds between a moving note's bends; and how long before the same note is struck again they stop, so none lands on the new note.
const BEND_EVERY := 0.005
const BEND_CLEAR := 0.006
## Slow vibrato: waves a second, how long a note is held before it starts, and how long it takes to grow.
const VIB_RATE := 4.6
const VIB_WAIT := 0.35
const VIB_GROW := 0.6
## How long a pad note that is still held takes to come back to its own pitch.
const SETTLE := 0.4

var live: Array = [] # the notes that are moving


static func _named(lists: Dictionary) -> Dictionary:
	var out := {}
	for role in lists:
		out[role] = {}
		for e in KitSounds.CATALOG.get(role, []):
			if lists[role].has(e[0]) or lists[role].has(e[1]):
				out[role][e[0]] = true
	return out


## The furthest a part's note may move on `sound` (as BeaconMixer.step_events' `sounds`), in semitones; 0 = its notes don't bend. `in_tune`: its strings are tuned.
static func reach(role: String, sound: String, in_tune := false) -> int:
	if role == "drums":
		return 0
	if sound.begins_with("sample:"):
		return SAMPLED_REACH.get(sound.substr(7), 0)
	if _still.is_empty():
		_still = _named(STILL)
		_flat = _named(FLAT)
	return 0 if _still.get(role, {}).has(sound) or (not in_tune and _flat.get(role, {}).has(sound)) else SYNTH_REACH


## The bend `t` seconds into a line of [seconds, semitones]: eased from each point to the next.
static func bend_at(pts: Array, t: float) -> float:
	if pts.is_empty():
		return 0.0
	if t <= pts[0][0]:
		return pts[0][1]
	for i in range(1, pts.size()):
		if t >= pts[i][0]:
			continue
		var a: float = pts[i - 1][0]
		var from: float = pts[i - 1][1]
		var x := (t - a) / (float(pts[i][0]) - a)
		return from + (float(pts[i][1]) - from) * x * x * (3.0 - 2.0 * x)
	return pts[-1][1]


static func _moving(role: String, note: int, at: float, pts: Array, until: float) -> Dictionary:
	return {"role": role, "note": note, "at": at, "pts": pts, "k": 0, "sent": 0.0, "until": until, "vib": 0.0, "wait": 0.0, "over": false, "done": false}


## A part strikes `notes` at `at` seconds, held for `dur`. `bends` is the event's [{note, pts: [[16ths,
## semitones], ...]}] and `vib` its vibrato's depth. A note struck again drops what its last one was doing.
func strike(role: String, notes: Array, at: float, dur: float, step_dur: float, bends: Array = [], vib := 0.0) -> void:
	for b in live:
		if b.role == role and (role == "pad" or notes.has(b.note)): # (the pad lets go of its whole chord)
			b.until = minf(b.until, at - BEND_CLEAR)
			b.over = true
	move(role, at, step_dur, bends)
	if vib == 0.0:
		return
	var b := {}
	for x in live:
		if x.role == role and x.note == notes[0] and x.at == at:
			b = x
			break
	var wait := maxf(VIB_WAIT, float(b.pts[-1][0]) + 0.1 if not b.is_empty() else 0.0)
	if dur < wait + 0.3:
		return
	if b.is_empty():
		b = _moving(role, notes[0], at, [], 0.0)
		live.append(b)
	b.vib = vib
	b.wait = wait
	b.until = at + dur


## Moves notes that are already sounding (the pad's): `bends` as for strike(), from `at`.
func move(role: String, at: float, step_dur: float, bends: Array) -> void:
	for m in bends:
		var p: Array = m.pts.map(func(x): return [float(x[0]) * step_dur, float(x[1])])
		live.append(_moving(role, m.note, at, p, at + p[-1][0]))


## Brings a part's held notes back to their own pitch, for a chord that goes on longer than its move expected.
func settle(role: String, at: float) -> void:
	var keep := []
	var back := []
	for b in live:
		if b.role != role or b.until > at + 1e-6:
			keep.append(b)
		elif b.sent != 0.0 and not b.over:
			var n := _moving(role, b.note, at, [[0.0, b.sent], [SETTLE, 0.0]], at + SETTLE)
			n.sent = b.sent
			back.append(n)
	live = keep + back


## The bends to send before `to` seconds, as [[role, note, semitones, seconds], ...].
func take(to: float) -> Array:
	var out := []
	var until := to - BEND_CLEAR
	for b in live:
		while not b.done:
			var last: bool = b.at + b.k * BEND_EVERY >= b.until - 1e-6
			var t: float = b.until if last else b.at + b.k * BEND_EVERY
			if t > until or t < b.at:
				b.done = t < b.at # (struck again before it began)
				break
			var x := bend_at(b.pts, t - b.at)
			var v: float = t - b.at - b.wait if b.vib != 0.0 else 0.0
			if v > 0.0:
				x += b.vib * minf(1.0, v / VIB_GROW) * sin(TAU * VIB_RATE * v)
			if absf(x - b.sent) > 0.002 or (last and x != b.sent):
				out.append([b.role, b.note, x, t])
				b.sent = x
			b.k += 1
			b.done = last
	# The pad's stay on the list: settle() may have to bring them back.
	live = live.filter(func(b): return not b.done or (b.role == "pad" and b.sent != 0.0 and not b.over))
	return out


func clear() -> void:
	live = []
