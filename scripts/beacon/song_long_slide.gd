extends RefCounted
## A long bass slide that punctuates a phrase: the parts that are playing hit once
## and stop, the bass slides alone for two beats to a bar, and everything comes back
## on the next downbeat. The twin of web/src/longslide.js, which explains the rules
## and the form's `solo` (tests/song_gen_check.gd keeps them equal). The app loops
## the verse, where it would come round every few bars, so it carries this without
## playing it.

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
const ODDS := {"song": 0.85, "groove": 0.8, "journey": 0.4}
const AGAIN := 0.25
const PLACES := {"edge": 1.0, "half": 0.6, "surprise": 0.2}
const LENGTHS := [[0, 0.6], [4, 0.35], [8, 0.3]]
const UP := 0.55
const RUN_ON := 0.4
const FAR := [7, 12]
const JOIN := 0.4
const BED := 0.25
const PICKUP := 0.35
const TALK_OVER := 0.1
const SHORT := ["Riptide Pluck", "Ashen Pluck", "Reef Pluck", "Lantern Pluck", "sample:tuba", "sample:contrabass_pizz"]
const TUNES := ["lead", "pluck", "texture"]
const OTHERS := ["drums", "keys", "lead", "pluck", "texture"]
const STEPS := [-3, 0, 2, 4, 7, 9, 11]

var song: Dictionary
var form: Array
var bass: Dictionary
var basses: Array
var sec: float
var first_chorus := -1
var last_chorus := -1


static func long_slides(g: SongGen, s: Dictionary) -> void:
	var c := new()
	c.song = s
	c._run(g)


static func _r4(x: float) -> float:
	return floorf(x * 10000.0 + 0.5) / 10000.0


## The item of `list` ([item, weight] each) that `x` (0 to 1) lands on.
static func _choose(x: float, list: Array) -> Variant:
	var sum := 0.0
	for e in list:
		sum += e[1]
	var left := x * sum
	var i := 0
	while i < list.size() - 1 and left >= list[i][1]:
		left -= list[i][1]
		i += 1
	return list[i][0]


static func _sounds_of(t: Dictionary) -> Array:
	var out := [str(t.kit.preset) if t.get("kit") is Dictionary else ""]
	if str(t.get("sample", "")) != "":
		out.append(NoteRanges.sampled(t.sample))
	return out


func _level(f: Dictionary, p: String) -> float:
	return float(f.get("pad", 1.0)) if p == "pad" else float(f.layers.get(p, 0.0))


func _from(f: Dictionary, p: String) -> int:
	return int(floorf(float(f.get("enter", {}).get(p, 0.0)) * f.bars + 0.5))


func _to(f: Dictionary, p: String) -> int:
	return int(floorf(float(f.get("leave", {}).get(p, 1.0)) * f.bars + 0.5))


func _in_bar(f: Dictionary, p: String, b: int) -> bool:
	return (p == "pad" or float(song.tracks[p].level) > 0.0) and _level(f, p) > 0.0 and b >= _from(f, p) and b < _to(f, p)


## A section's chords as it's played, so lines sit where they will.
func _chords(f: Dictionary) -> Array:
	var own: Array = song.get("sections", {}).get(f.section, {}).get("progression", song.progression)
	return NoteRanges.chords_for(f, own) if f.get("last") != null else own


func _is_last(i: int) -> bool:
	return i == last_chorus and first_chorus < i


func _notes(i: int, p: String) -> Array:
	var t: Dictionary = song.tracks[p]
	var type: String = form[i].section
	if song.get("sections", {}).get(type, {}).get("material", "B" if type == "chorus" else "A") == "B" and t.get("patternB") != null:
		return t.patternLast if _is_last(i) and t.get("patternLast") != null else t.patternB
	return t.pattern


func _bar_of(i: int, p: String, b: int) -> Array:
	var pat := _notes(i, p)
	return pat[b % pat.size()]


## The slides the bass can play there: [{d, x: scale steps it goes, run, semis, home}].
func _slides(i: int, b: int, start: int) -> Array:
	var f: Dictionary = form[i]
	var prog := _chords(f)
	var chord = prog[b % prog.size()]
	var at := func(x: int) -> int: return BeaconMixer.chord_tone(song.key, chord, x, 2)
	var ni := i if b + 1 < int(f.bars) else i + 1
	var nb := b + 1 if ni == i else 0
	var then_prog := _chords(form[ni])
	var then_chord = then_prog[nb % then_prog.size()]
	var note = _bar_of(ni, "bass", nb)[0] if _in_bar(form[ni], "bass", nb) else null
	var ends := STEPS.map(func(e): return [e, false])
	if note and not then_chord is Dictionary:
		ends.append([int(then_chord) + int(note.d) + 7 * int(note.get("o", 0)) - int(chord), true])
	var ways := basses.map(func(sound):
		var r := NoteRanges.sound_range("bass", sound)
		return {"range": r, "reach": NoteBends.reach("bass", sound), "low": NoteRanges.bend_floor(r), "up": NoteRanges.place_line(NoteRanges.part_line("bass", bass, _notes(i, "bass"), prog, song.key, 2, sec), r).up})
	var out := []
	for d: int in STEPS:
		for e in ends:
			var semis: int = at.call(e[0]) - at.call(d)
			if absi(semis) < FAR[0] or absi(semis) > FAR[1]:
				continue
			if ways.all(func(w):
				var n: int = at.call(d) + 12 * int(w.up)
				return absi(semis) <= w.reach and NoteRanges.note_in_range(w.range, n, (16 - start) * 0.95 * sec) == n and mini(n, n + semis) >= w.low and maxi(n, n + semis) <= w.range.high):
				out.append({"d": d, "x": e[0] - d, "run": e[1], "semis": semis, "home": d in [0, 7] or e[0] in [0, 7]})
	return out


## Where a part's note is heard, or -1 if it doesn't fit its sounds where its line sits.
func _place_of(i: int, b: int, p: String, e: Dictionary) -> int:
	var t: Dictionary = song.tracks[p]
	var prog := _chords(form[i])
	var octave: int = BeaconMixer.part_octave(song, p) + (1 if p == "lead" and t.get("lift", 1) and _is_last(i) else 0)
	var line := NoteRanges.part_line(p, t, _notes(i, p), prog, song.key, octave, sec)
	var heard: int = BeaconMixer.fold_into_range(p, BeaconMixer.chord_tone(song.key, prog[b % prog.size()], int(e.d), octave + int(e.get("o", 0))))
	var place := -1
	for sound in _sounds_of(t):
		var r := NoteRanges.sound_range(p, sound)
		var up: int = 0 if r.is_empty() else NoteRanges.settle(p, line, r).up
		if not r.is_empty() and not NoteRanges.in_range(r, heard + 12 * up, 2.0 * sec):
			return -1
		place = heard + 12 * up
	return place


func _hit(i: int, b: int, at: int, p: String, taken: Array) -> Dictionary:
	if p == "drums":
		return {"kick": 0.95, "snare": 0.8}
	if p == "keys":
		return {"v": 0.85}
	var here := _bar_of(i, p, b)
	var all := [here[at]] + here
	for bar in _notes(i, p):
		all.append_array(bar)
	for e in all:
		if not e or not posmod(int(e.d), 7) in [0, 2, 4]:
			continue
		var heard := _place_of(i, b, p, e)
		if heard >= 0 and not taken.has(heard):
			taken.append(heard)
			return {"d": int(e.d), "o": int(e.get("o", 0)), "v": 0.85}
	return {} # it just stops


func _spots() -> Array:
	var spots := []
	for i in form.size() - 1:
		var f: Dictionary = form[i]
		if f.section in ["intro", "break", "outro"]:
			continue
		var prog := _chords(f)
		for b in range(3, int(f.bars), 4):
			var place := "edge" if b == int(f.bars) - 1 else "half" if int(f.bars) >= 16 and b == 7 else "surprise"
			if place == "edge" and form[i + 1].section in ["break", "outro"]:
				continue
			if place != "edge" and (int(f.bars) < 16 or (f.section == "chorus" and not _is_last(i) and first_chorus == i)):
				continue
			var others := OTHERS.filter(func(p): return _in_bar(f, p, b))
			if not _in_bar(f, "bass", b) or others.is_empty() or prog[b % prog.size()] is Dictionary or (f.get("last") != null and b == int(f.bars) - 1):
				continue
			var still := (["bass"] + others + ["pad"]).all(func(p): return not _in_bar(f, p, b) or (_from(f, p) < b - 1 and not b < _from(f, p) + int(f.get("fadeIn", {}).get(p, 0)) and (p != "bass" or b + 1 <= _to(f, p) - int(f.get("fadeOut", {}).get(p, 0)))))
			if not still:
				continue
			for l in LENGTHS:
				var at: int = l[0]
				var after := 0
				for p in ["lead", "pluck"]:
					if others.has(p) and (p == "lead" or not others.has("lead")):
						var bar := _bar_of(i, p, b)
						for s in range(at + 2, bar.size()):
							after += 1 if bar[s] else 0
				spots.append({"i": i, "b": b, "at": at, "start": at + ((2 if at < 8 else 1) if others.has("drums") else 0), "after": after, "others": others, "w": l[1] * PLACES[place]})
	return spots


func _narrow(list: Array, test: Callable) -> Array:
	return list.filter(test) if list.any(test) else list


func _run(g: SongGen) -> void:
	var first := g.r()
	var second := g.r()
	var rolls := []
	for k in 2:
		var row := []
		for n in 9:
			row.append(g.r())
		rolls.append(row)
	bass = song.tracks.bass
	form = song.form
	basses = _sounds_of(bass)
	sec = 15.0 / float(song.bpm)
	if first >= ODDS.get(song.family, 0.0) or float(bass.level) <= 0.0 or basses.any(func(s): return SHORT.has(s) or NoteBends.reach("bass", s) < FAR[0]):
		return
	for i in form.size():
		if form[i].section == "chorus":
			last_chorus = i
			if first_chorus < 0:
				first_chorus = i
	var spots := _spots()
	var used := []
	for k in 2 if second < AGAIN and song.family != "journey" else 1:
		var roll: Array = rolls[k] # where, which, way, run, joins, who, bed, pick, talk
		var free := []
		for s in spots:
			if used.has(s.i) or s.after > (1 if roll[8] < TALK_OVER else 0):
				continue
			var can := _slides(s.i, s.b, s.start)
			if not can.is_empty():
				free.append([s.merged({"slides": can}), s.w])
		if free.is_empty():
			return
		var s: Dictionary = _choose(roll[0], free)
		var i: int = s.i
		var b: int = s.b
		var f: Dictionary = form[i]
		used.append(i)
		var list := _narrow(s.slides, func(x): return (x.semis > 0) == (roll[2] < UP))
		list = _narrow(list, func(x): return x.run == (roll[3] < RUN_ON))
		var slide: Dictionary = _choose(roll[1], list.map(func(x): return [x, 2.0 if x.home else 1.0]))
		var long: int = 16 - int(s.start)
		var solo := {"bar": b, "at": s.at, "start": s.start, "d": slide.d, "o": 0, "v": 0.95, "bend": [[0, 0], [_r4(long * (0.15 + 0.3 * roll[8])), 0], [_r4(long * 0.95) if slide.run else _r4(long * 0.8), slide.x]], "hits": {}}
		var taken := []
		for p in s.others:
			var h := _hit(i, b, s.at, p, taken)
			if not h.is_empty():
				solo.hits[p] = h
		var resting := ["lead", "pluck", "keys"].filter(func(p): return float(song.tracks[p].level) > 0.0 and _level(f, p) <= 0.0 and not _sounds_of(song.tracks[p]).has(""))
		if roll[4] < JOIN and not resting.is_empty():
			var part: String = resting[int(floorf(roll[5] * resting.size()))]
			var h := _hit(i, b, s.at, part, taken)
			if not h.is_empty() and (part == "keys" or _place_of(i, b, part, h) >= 60):
				h.v = 0.7
				solo.hits[part] = h
				solo.join = {"part": part, "level": 0.8}
		if _in_bar(f, "pad", b) and roll[6] < BED:
			solo.pad = 0.3
		if s.others.has("drums") and roll[7] < PICKUP:
			solo.pickup = true
		f.solo = solo
		# It's the lead-in there: nothing else builds over the whole mix, and no echo is thrown.
		if f.has("moves"):
			f.moves = f.moves.filter(func(m): return not (m.points[-1][0] > b and m.points[0][0] <= b + 1 and (not m.has("part") or m.what == "echo" or m.part == "bass")))
		if str(bass.get("sample", "")) == "" and KitSounds.kit_instrument("bass", basses[0]) in ["Undertow", "Prism"]:
			if not f.has("moves"):
				f.moves = []
			f.moves.append({"what": "filter", "part": "bass", "points": [[_r4(b + s.start / 16.0), 0], [b + 1, 0.6]]})
		if f.has("moves") and f.moves.is_empty():
			f.erase("moves")
