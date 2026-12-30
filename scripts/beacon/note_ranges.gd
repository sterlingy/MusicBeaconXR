extends RefCounted
## Which written notes each sound can play, and how a part's line is kept
## inside them (web/src/ranges.js, line for line). A sound's range, measured by
## web/tools/preset_lab.mjs and kept in data/kit_catalog.json "ranges", is
## {short, held, high, up}: the lowest note at any length, the lowest for a note
## held long enough to be heard as a pitch, the highest, and the dB that keep a
## line as loud one and two octaves up. Only the bass has ranges so far.

const LOW_HZ := 41.0
const FLOOR_HZ := 27.0
const LOW_WAVES := 3.5
## The average note of the riff `up` is measured on.
const LEVEL_FROM := 38.5


## How a recorded instrument is named among a part's sounds.
static func sampled(id: String) -> String:
	return "sample:" + id


## The range of the sound a part plays ("" and unknown names = its base sound), or {} when the part has none measured.
static func sound_range(role: String, sound: String) -> Dictionary:
	var by: Dictionary = KitSounds.CATALOG.get("ranges", {}).get(role, {})
	return by.get(sound, by.get("", {}))


## Whether a note this long (seconds) is too low for the range.
static func too_low(r: Dictionary, midi: int, seconds: float) -> bool:
	if midi >= int(r.short):
		return false
	return midi < int(r.held) or seconds * maxf(FLOOR_HZ, LOW_HZ * pow(2.0, (midi - int(r.short)) / 12.0)) < LOW_WAVES


static func in_range(r: Dictionary, midi: int, seconds: float) -> bool:
	return midi <= int(r.high) and not too_low(r, midi, seconds)


## Every note a line plays, as [midi, seconds]: `pattern` and `progression` from bar `at` until both come round together.
static func line_notes(pattern: Array, progression: Array, key: Dictionary, octave: int, step_sec: float, at := 0) -> Array:
	var out := []
	for b in pattern.size() * progression.size():
		if b > 0 and b % pattern.size() == 0 and b % progression.size() == 0:
			break
		var chord = progression[(at + b) % progression.size()]
		if typeof(chord) != TYPE_DICTIONARY:
			chord = int(chord)
		var bar_pat = pattern[(at + b) % pattern.size()]
		if not bar_pat:
			continue
		for ev in bar_pat:
			if ev:
				out.append([BeaconMixer.chord_tone(key, chord, int(ev.d), octave + int(ev.get("o", 0))), float(ev.g) * 0.95 * step_sec])
	return out


## The changes a part has made `bar` bars into its song (its `evolve`), as [[at, d], ...]; empty while it plays as written (see ranges.js changesAt).
static func changes_at(track: Dictionary, bar: int) -> Array:
	var e = track.get("evolve")
	if e == null:
		return []
	var n := posmod(floori(bar / float(e.bars)), e.sets.size() + 1)
	return e.sets[n - 1] if n > 0 else []


## The scale step such a part plays instead of `d`, in bar `b` of its pattern.
static func changed_step(changes: Array, b: int, step: int, d: int) -> int:
	for c in changes:
		if int(c[0]) == (b % 2) * 16 + step:
			return int(c[1])
	return d


## line_notes for a pattern as written and after each set of changes, so a line keeps its octave through all of them.
static func every_stage(track: Dictionary, pattern: Array, progression: Array, key: Dictionary, octave: int, step_sec: float, at := 0) -> Array:
	var out := line_notes(pattern, progression, key, octave, step_sec, at)
	var e = track.get("evolve")
	if e == null:
		return out
	for changes in e.sets:
		var changed := []
		for b in pattern.size():
			var bar := []
			for s in pattern[b].size() if pattern[b] else 0:
				var ev = pattern[b][s]
				if ev:
					ev = ev.duplicate()
					ev.d = changed_step(changes, b, s, int(ev.d))
				bar.append(ev)
			changed.append(bar)
		out.append_array(line_notes(changed, progression, key, octave, step_sec, at))
	return out


## How many octaves to move a whole line so it sits in the range: the fewest that fit every note, up
## before down, or the one that leaves the fewest notes outside: {up, out}.
static func place_line(notes: Array, r: Dictionary) -> Dictionary:
	var best := {}
	for up in [0, 1, -1, 2, -2, 3, -3]:
		var out := 0
		for n in notes:
			if not in_range(r, n[0] + 12 * up, n[1]):
				out += 1
		if best.is_empty() or out < best.out:
			best = {"up": up, "out": out}
		if out == 0:
			break
	return best


## One note of a line that doesn't fit whole, brought into the range by octaves.
static func note_in_range(r: Dictionary, midi: int, seconds: float) -> int:
	while too_low(r, midi, seconds):
		midi += 12
	while midi > int(r.high) and not too_low(r, midi - 12, seconds):
		midi -= 12
	return midi


## dB that keep a line as loud as it would be where its part is written.
static func line_trim(notes: Array, up: int, r: Dictionary) -> float:
	if notes.is_empty():
		return 0.0
	var was := 0
	var now := 0
	for n in notes:
		was += BeaconMixer.fold_into_range("bass", n[0])
		now += note_in_range(r, n[0] + 12 * up, n[1])
	return SongGen.rnd(_level(float(now) / notes.size(), r) - _level(float(was) / notes.size(), r))


static func _level(x: float, r: Dictionary) -> float:
	var o := clampf((x - LEVEL_FROM) / 12.0, 0.0, 2.0)
	return o * float(r.up[0]) if o < 1.0 else float(r.up[0]) + (o - 1.0) * (float(r.up[1]) - float(r.up[0]))


## The bass lines a song's sound has to fit, as line_notes(): the verse loop, and each section of its
## form where the bass is heard. Not the outro: it fades out on the chorus's riff over the verse's
## chords, and a stray note there comes into range by itself (note_in_range).
static func bass_lines(song: Dictionary) -> Array:
	var bass: Dictionary = song.tracks.bass
	var lines := [[bass.pattern, song.progression]]
	var seen := {}
	for f in song.get("form", []):
		var type: String = f.section
		if seen.has(type) or type == "outro" or float(f.get("layers", {}).get("bass", 1)) <= 0.0:
			continue
		seen[type] = true
		var s: Dictionary = song.get("sections", {}).get(type, {})
		var material: String = s.get("material", "B" if type == "chorus" else "A")
		lines.append([bass.patternB if material == "B" and bass.get("patternB") != null else bass.pattern, s.get("progression", song.progression)])
	return lines.map(func(l): return every_stage(bass, l[0], l[1], song.key, 2, 15.0 / float(song.bpm)))


## Whether every line (bass_lines) fits a bass sound's range without splitting.
static func lines_fit(lines: Array, sound: String) -> bool:
	var r := sound_range("bass", sound)
	return r.is_empty() or lines.all(func(l): return place_line(l, r).out == 0)
