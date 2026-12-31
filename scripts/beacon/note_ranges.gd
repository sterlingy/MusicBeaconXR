extends RefCounted
## Which written notes each sound can play, and how a part's line is kept
## inside them (web/src/ranges.js, line for line). A sound's range, measured by
## web/tools/preset_lab.mjs and kept in data/kit_catalog.json "ranges", is
## {short, held, high, up}: the lowest note at any length, the lowest for a note
## held long enough to be heard as a pitch, the highest, and the dB that keep a
## line as loud one and two octaves up. Those are the bass's; the other parts'
## limits don't depend on a note's length and need no level change, and a part
## playing its base sound has none. A bass line always moves into its sound's
## range, note by note if it must; another part's only whole, and only if it
## then fits (settle).

const LOW_HZ := 41.0
const FLOOR_HZ := 27.0
const LOW_WAVES := 3.5
## The average note of the riff `up` is measured on.
const LEVEL_FROM := 38.5
## The pad's chords: the octave they're voiced in and how many notes.
const PAD_VOICING := [3, 4]
## The octaves a part's line may move by, nearest first. Tunes and chords only go up: a lead an octave
## down is in among the chords, and a chord down there is mud. The bass has its own rule (place_line).
const MOVES := {"keys": [0, 1], "lead": [0, 1], "pad": [0, 1], "pluck": [0, 1, -1], "texture": [0, 1, -1]}


## A sound's tail: [seconds to rise, dB still there at the end of a two-second note, seconds to fade], or [] (ranges.js SOUND_TAILS).
static func sound_tail(role: String, sound: String) -> Array:
	return KitSounds.CATALOG.get("tails", {}).get(role, {}).get(sound, [])


## How a recorded instrument is named among a part's sounds.
static func sampled(id: String) -> String:
	return "sample:" + id


## The range of the sound a part plays ("" and unknown names = its base sound), or {} when it has none measured.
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


## Every note a line plays, as [midi, seconds]: `pattern` and `progression` from bars `at` and `chord_at` until both come round together.
static func line_notes(pattern: Array, progression: Array, key: Dictionary, octave: int, step_sec: float, at := 0, chord_at := 0, free := false) -> Array:
	var out := []
	for b in pattern.size() * progression.size():
		if b > 0 and b % pattern.size() == 0 and b % progression.size() == 0:
			break
		var chord = progression[(chord_at + b) % progression.size()]
		if typeof(chord) != TYPE_DICTIONARY:
			chord = int(chord)
		var bar_pat = pattern[(at + b) % pattern.size()]
		if not bar_pat:
			continue
		for ev in bar_pat:
			if ev:
				out.append([BeaconMixer.chord_tone(key, chord, BeaconMixer.home_step(int(ev.d), chord) if free else int(ev.d), octave + int(ev.get("o", 0))), float(ev.g) * 0.95 * step_sec])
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
static func every_stage(track: Dictionary, pattern: Array, progression: Array, key: Dictionary, octave: int, step_sec: float, at := 0, chord_at := 0) -> Array:
	var free: bool = track.get("free", false)
	var out := line_notes(pattern, progression, key, octave, step_sec, at, chord_at, free)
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
		out.append_array(line_notes(changed, progression, key, octave, step_sec, at, chord_at, free))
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


## The lowest note a bass may slide or bend through on a sound with this range: its lowest strong tone stays at about 55 Hz (A1) or above.
static func bend_floor(r: Dictionary) -> int:
	return int(r.short) + 5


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
	for f in _endings(song, "bass"):
		var s: Dictionary = song.get("sections", {}).get(f.section, {})
		var material: String = s.get("material", "B" if f.section == "chorus" else "A")
		lines.append([bass.patternB if material == "B" and bass.get("patternB") != null else bass.pattern, _chords_for(f, s.get("progression", song.progression))])
	return _once(lines).map(func(l): return every_stage(bass, l[0], l[1], song.key, 2, 15.0 / float(song.bpm)))


## The form entries a part plays in that end on a chord of their own (`last`), which its line has to fit too. The
## pad follows the chords even while it rests (another song's pad may be playing).
static func _endings(song: Dictionary, role: String) -> Array:
	return song.get("form", []).filter(func(f):
		return f.get("last") != null and f.section != "outro" and (role == "pad" or float(f.get("layers", {}).get(role, 1)) > 0.0))


## A section's chords, bar by bar, ending on its own last chord.
static func _chords_for(f: Dictionary, progression: Array) -> Array:
	var out := []
	for i in int(f.bars):
		out.append(f.last if i == int(f.bars) - 1 else progression[i % progression.size()])
	return out


## The notes a lead, pluck or texture line plays (line_notes), each where it's heard before the line is placed; the bass's as written.
static func part_line(role: String, track: Dictionary, pattern: Array, progression: Array, key: Dictionary, octave: int, step_sec: float, at := 0, chord_at := 0) -> Array:
	var line := every_stage(track, pattern, progression, key, octave, step_sec, at, chord_at)
	return line if role == "bass" else line.map(func(n): return [BeaconMixer.fold_into_range(role, n[0]), n[1]])


## Every note of a progression's chords as they're voiced (BeaconMixer.voiced_chord), as line_notes().
static func chord_line(key: Dictionary, progression: Array, octave: int, size: int) -> Array:
	var out := []
	for chord in BeaconMixer.voiced_chords(key, progression, progression.size(), octave, size):
		for m in chord:
			out.append([m, 1.0])
	return out


## The lines a song's sound has to fit, for any part: the verse loop the app plays, and each section of
## the form where the part is heard (not the outro, as bass_lines). The keys' and the pad's are the
## notes of their chords.
static func part_lines(song: Dictionary, role: String) -> Array:
	if role == "bass":
		return bass_lines(song)
	var form: Array = song.get("form", [])
	var heard := []
	for f in form:
		var on = f.get("pad") if role == "pad" else f.get("layers", {}).get(role)
		if f.section != "outro" and not heard.has(f.section) and (on == null or float(on) > 0.0):
			heard.append(f.section)
	var own := func(type: String) -> Array: return song.get("sections", {}).get(type, {}).get("progression", song.progression)
	var t: Dictionary = song.tracks.get(role, {})
	if role == "pad" or role == "keys":
		var p: Dictionary = t.get("params", {})
		var octave: int = PAD_VOICING[0] if role == "pad" else int(round(p.get("octave", 4)))
		var size: int = PAD_VOICING[1] if role == "pad" else int(round(p.get("voicing", 3)))
		return _once([song.progression] + heard.map(own) + _endings(song, role).map(func(f): return _chords_for(f, own.call(f.section)))).map(func(x): return chord_line(song.key, x, octave, size))
	var free: bool = t.get("free", false)
	var lines := [[t.pattern, song.progression, 0]]
	for type: String in heard:
		var b: bool = song.get("sections", {}).get(type, {}).get("material", "B" if type == "chorus" else "A") == "B" and t.get("patternB") != null and not free
		lines.append([t.patternB if b else t.pattern, own.call(type), 0])
		if type == "chorus" and form.filter(func(f): return f.section == type).size() > 1:
			var last: Array = t.patternLast if b and t.get("patternLast") != null else lines[-1][0]
			lines.append([last, own.call(type), 1 if role == "lead" and t.get("lift", 1) else 0])
	for f in _endings(song, role):
		var b: bool = song.get("sections", {}).get(f.section, {}).get("material", "B" if f.section == "chorus" else "A") == "B" and t.get("patternB") != null and not free
		lines.append([t.patternB if b else t.pattern, _chords_for(f, own.call(f.section)), 0])
	return _once(lines).map(func(l):
		# A free part's loop can meet the chords from any bar of either.
		var out := []
		for at in _gcd(l[0].size(), l[1].size()) if free else 1:
			out.append_array(part_line(role, t, l[0], l[1], song.key, BeaconMixer.part_octave(song, role) + l[2], 15.0 / float(song.bpm), at))
		return out)


## A list without its repeats: most sections share their notes and chords.
static func _once(list: Array) -> Array:
	var out := []
	for x in list:
		if not out.has(x):
			out.append(x)
	return out


static func _gcd(a: int, b: int) -> int:
	return a if b == 0 else _gcd(b, a % b)


## Where a part's line goes on a sound, as place_line(). One that fits nowhere whole stays as it's written, so its tune keeps its shape.
static func settle(role: String, notes: Array, r: Dictionary) -> Dictionary:
	if role == "bass":
		return place_line(notes, r)
	for up: int in MOVES[role]:
		if notes.all(func(n): return in_range(r, n[0] + 12 * up, n[1])):
			return {"up": up, "out": 0}
	return {"up": 0, "out": notes.filter(func(n): return not in_range(r, n[0], n[1])).size()}


## Whether every line of a part (part_lines) fits a sound's range whole.
static func lines_fit(role: String, lines: Array, sound: String) -> bool:
	var r := sound_range(role, sound)
	return r.is_empty() or lines.all(func(l): return settle(role, l, r).out == 0)
