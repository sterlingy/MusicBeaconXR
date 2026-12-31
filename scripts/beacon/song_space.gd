extends RefCounted
## How much space a new song's parts are given: a lead that's never dry, echo and
## reverb on last notes, an ambient room that breathes. The twin of web/src/space.js,
## which explains the rules (tests/song_gen_check.gd keeps the two equal). The app plays
## the sends and the song's own moves; those in the form wait until it has sections.

const LEAD_SPACE := {
	"song": {"room": [-18.5, -14.5], "echo": [-16.0, -11.5]}, "groove": {"room": [-21.0, -16.5], "echo": [-15.5, -11.5]},
	"journey": {"room": [-20.0, -15.5], "echo": [-15.5, -11.5]}, "ambient": {"room": [-17.0, -13.0], "echo": [-17.0, -13.0]},
}
const PULL := 0.8
const CLOSE := 0.15
const CLOSER := 3.0
const BUSY := 5.0
const PER_NOTE := 0.6
const BEHIND := 3.0
const FLOOR := {"song": -25.0, "groove": -27.0, "journey": -25.0, "ambient": -17.0}
const ALSO := {"song": 0.4, "groove": 0.8, "journey": 0.8, "ambient": 0.5}
const ALSO_ECHO := [-20.0, -16.0]
const MOST := {"reverb.send": 0.7, "delay.send": 0.5}
const THROW := {"song": 0.65, "groove": 0.6, "journey": 0.55, "ambient": 0.7}
const THROWN := [-8.5, -5.5]
const LOUDEST := -5.0
const BLOOM := 0.4
const BLOOMS := [1.8, 2.8]
const OTHERS := 0.3
const BREATHES := 0.7
const BREATH := [12, 16, 20, 24]
const DEEPER := [1.15, 1.3]

var g: SongGen
var song: Dictionary
var first := -1
var last := -1


static func give_space(gen: SongGen, s: Dictionary, chosen: Dictionary) -> void:
	var c := new()
	c.g = gen
	c.song = s
	c._run(float(chosen.get("warmth", 0.0)))


static func _between(range_: Array, t: float) -> float:
	return range_[0] + (range_[1] - range_[0]) * t


static func _r3(x: float) -> float:
	return floorf(x * 1000.0 + 0.5) / 1000.0


static func _r4(x: float) -> float:
	return floorf(x * 10000.0 + 0.5) / 10000.0


static func _db(x: float) -> float:
	return 20.0 * (log(maxf(x, 1e-6)) / log(10.0))


static func _gain(x: float) -> float:
	return pow(10.0, x / 20.0)


static func _notes_in(bar: Variant) -> int:
	return (bar as Array).filter(func(e): return e != null).size()


func _layer(f: Dictionary, p: String) -> float:
	return float(f.layers.get(p, 0.0))


func _plays(p: String) -> bool:
	return float(song.tracks[p].level) > 0.0 and song.form.any(func(f): return _layer(f, p) > 0.0)


## What a part sends to the shared reverb or echo now, before its own setting.
func _share(p: String, id: String) -> float:
	var room := id == "reverb.send"
	var by: Dictionary = BeaconMixFx.REVERB_SEND if room else BeaconMixFx.ECHO_SEND
	return float(by["sampled" if str(song.tracks[p].get("sample", "")) != "" else "synth"]) * float(song.fx["reverb" if room else "echo"].amount)


func _param(p: String, id: String) -> float:
	return float(song.tracks[p].params.get(id, 0.0))


func _sent(p: String, id: String) -> float:
	return _db(_param(p, id) * _share(p, id))


func _raise(p: String, id: String, to: float, pull := 1.0) -> void:
	var now := _sent(p, id)
	var k := _share(p, id)
	if k > 0.0 and to > now:
		var at := maxf(now, -40.0)
		song.tracks[p].params[id] = _r3(maxf(_param(p, id), minf(MOST[id], _gain(at + pull * (to - at)) / k)))


func _add_own(m: Dictionary) -> void:
	if not song.fx.has("moves"):
		song.fx.moves = []
	song.fx.moves.append(m)


## The move for a last note from bar `from` to bar `to`: into the echo, or up in the reverb; empty when there's nothing to raise.
func _thrown(p: String, from: float, to: float, x: float, y: float) -> Dictionary:
	var echoes := float(song.fx.echo.amount) > 0.0
	if to - from >= 0.5 and (y < BLOOM or not echoes):
		var most := _r3(_between(BLOOMS, x))
		return {"what": "reverb", "part": p, "points": [[_r4(from), 1], [_r4((from + to) / 2.0), most], [_r4(to), most]]}
	if not echoes or not _param(p, "delay.send") >= 0.05:
		return {}
	var times := minf(4.0, _gain(_between(THROWN, x) - _sent(p, "delay.send")))
	if times < 1.4:
		return {}
	return {"what": "echo", "part": p, "points": [[_r4(maxf(0.0, from - 0.0625)), 1], [_r4(from), _r3(times)], [_r4(to), _r3(times)]]}


## The last note of bars `a` to `b` of a pattern that goes round: [start, end] in bars, or empty when the next one follows too soon.
static func _last_note(pattern: Array, a: int, b: int) -> Array:
	var at := func(n: int) -> Variant: return pattern[(n >> 4) % pattern.size()][n % 16]
	for n in range(16 * b - 1, 16 * a - 1, -1):
		var e = at.call(n)
		if e == null:
			continue
		var next := 1
		while next < 32 and at.call(n + next) == null:
			next += 1
		return [] if next < 5 else [n / 16.0, (n + minf(next, float(e.g))) / 16.0]
	return []


## What a part plays in section `i`.
func _notes(i: int, p: String) -> Array:
	var t: Dictionary = song.tracks[p]
	var type: String = song.form[i].section
	if song.get("sections", {}).get(type, {}).get("material", "B" if type in ["chorus", "outro"] else "A") == "B" and t.get("patternB") != null:
		return t.patternLast if i == last and first < last and t.get("patternLast") != null else t.patternB
	return t.pattern


static func _from(f: Dictionary, p: String) -> float:
	return floorf(float(f.get("enter", {}).get(p, 0.0)) * f.bars + 0.5) + float(f.get("fadeIn", {}).get(p, 0.0))


static func _to(f: Dictionary, p: String) -> float:
	return floorf(float(f.get("leave", {}).get(p, 1.0)) * f.bars + 0.5) - float(f.get("fadeOut", {}).get(p, 0.0))


## Adds a move to a section, if nothing else moves this then and the bass isn't about to slide alone.
func _add(f: Dictionary, m: Dictionary) -> bool:
	if m.is_empty():
		return false
	var a: float = m.points[0][0]
	var b: float = m.points[-1][0]
	if f.get("solo") != null and b > float(f.solo.bar) - 1.0 and a < float(f.solo.bar) + 1.0:
		return false
	for x in f.get("moves", []):
		if x.what == m.what and (not x.has("part") or x.part == m.part) and float(x.points[0][0]) < b + 0.5 and float(x.points[-1][0]) > a - 0.5:
			return false
	if not f.has("moves"):
		f.moves = []
	f.moves.append(m)
	return true


func _run(warm: float) -> void:
	var calm: bool = song.family == "ambient"
	var rules: Dictionary = LEAD_SPACE.get(song.family, LEAD_SPACE.song)
	var lead: Dictionary = song.tracks.lead
	var rolls := []
	for i in 10:
		rolls.append(g.r())
	var lean := func(x: float) -> float: return clampf(0.5 + 0.35 * warm + (x - 0.5) * 0.7, 0.0, 1.0)
	var was_room := float(song.fx.reverb.amount)
	var given := {}
	for p in ["lead", "pluck", "keys", "texture"]:
		given[p] = song.tracks[p].params.duplicate()
	if calm:
		song.fx.reverb.amount = _r3(maxf(float(song.fx.reverb.amount), 0.95 + 0.15 * rolls[0]))

	var front := str(song.fx.front)
	if _plays("lead"):
		var bars: Array = lead.pattern + (lead.patternB if lead.get("patternB") != null else [])
		var busy: float = float(bars.reduce(func(n, b): return n + _notes_in(b), 0)) / bars.size()
		var less := (CLOSER if rolls[1] < CLOSE else 0.0) + clampf((busy - BUSY) * PER_NOTE, 0.0, 3.0)
		_raise("lead", "reverb.send", _between(rules.room, lean.call(rolls[2])) - less, PULL)
		_raise("lead", "delay.send", _between(rules.echo, lean.call(rolls[3])) - less, PULL)
	elif song.tracks.has(front) and _plays(front):
		_raise(front, "reverb.send", _between(rules.room, lean.call(rolls[2])) - BEHIND, PULL)
	var others := ["pluck", "keys", "texture"].filter(_plays)
	for p in others:
		_raise(p, "reverb.send", FLOOR.get(song.family, FLOOR.song))
	if rolls[4] < ALSO.get(song.family, ALSO.song) and not others.is_empty():
		_raise(others[mini(others.size() - 1, int(floorf(rolls[5] * rolls[5] * others.size())))], "delay.send", _between(ALSO_ECHO, rolls[6]))
	# The moves that were there: no louder than they were, or LOUDEST.
	for f in song.form:
		for m in f.get("moves", []):
			var p := str(m.get("part", ""))
			if not m.what in ["reverb", "echo"] or not given.has(p):
				continue
			var id := "reverb.send" if m.what == "reverb" else "delay.send"
			var now := _param(p, id) * _share(p, id)
			if not now > 0.0:
				continue
			var room := float(song.fx.reverb.amount)
			var before := float(given[p].get(id, 0.0)) * _share(p, id) * (was_room / room if m.what == "reverb" and room > 0.0 else 1.0)
			var most := 0.0
			for q in m.points:
				most = maxf(most, float(q[1]))
			if not most > 1.0:
				continue
			var less := minf(1.0, maxf(before * most, _gain(LOUDEST)) / (now * most))
			if less < 1.0:
				for q in m.points:
					if float(q[1]) > 1.0:
						q[1] = _r3(maxf(1.0, float(q[1]) * less))

	if calm and rolls[7] < BREATHES:
		var n: int = BREATH[int(floorf(rolls[8] * BREATH.size()))]
		_add_own({"what": "reverb", "points": [[0, 1], [n >> 1, _r3(_between(DEEPER, rolls[9]))], [n, 1]], "every": n})

	# A tune on a loop of its own: the last note before each silence, every time it comes round.
	if lead.get("free", false):
		if not _plays("lead"):
			return
		var n: int = lead.pattern.size()
		for b in n:
			if _notes_in(lead.pattern[b]) == 0 or _notes_in(lead.pattern[(b + 1) % n]) > 0:
				continue
			var roll := g.r()
			var x := g.r()
			var y := g.r()
			var note := _last_note(lead.pattern, b, b + 1)
			if roll < THROW.ambient and not note.is_empty():
				var m := _thrown("lead", note[0], minf(note[1], n), x, y)
				if not m.is_empty():
					m.every = n
					_add_own(m)
		return

	for i in song.form.size():
		if song.form[i].section == "chorus":
			if first < 0:
				first = i
			last = i
	var was := false
	for i in song.form.size():
		var f: Dictionary = song.form[i]
		var bars := int(f.bars)
		if _plays("lead") and _layer(f, "lead") > 0.0:
			var pattern := _notes(i, "lead")
			for b in range(0, bars - 3, 4):
				var roll := g.r()
				var x := g.r()
				var y := g.r()
				var odds: float = THROW.get(song.family, THROW.song) * (0.5 if pattern.size() > 4 and (b + 4) % 8 != 0 else 1.0)
				var note := _last_note(pattern, b, b + 4)
				was = not was and roll < odds and not note.is_empty() and note[0] >= _from(f, "lead") and note[1] <= _to(f, "lead") and _add(f, _thrown("lead", note[0], minf(note[1], bars), x, y))
		else:
			var roll := g.r()
			var x := g.r()
			var y := g.r()
			var p := ""
			for q in ["pluck", "keys"]:
				if p == "" and _plays(q) and _layer(f, q) > 0.0 and not song.tracks[q].get("free", false) and _param(q, "delay.send") >= 0.05 and _to(f, q) == bars:
					p = q
			var note := _last_note(_notes(i, p), bars - 1, bars) if p != "" else []
			was = roll < OTHERS and not note.is_empty() and note[0] >= _from(f, p) and _add(f, _thrown(p, note[0], minf(note[1], bars), x, y))
