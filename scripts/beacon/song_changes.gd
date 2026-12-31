extends RefCounted
## How one section of a song turns into the next: fades, staggered starts, parts
## that play on, and what leads into it. Only the form changes. The twin of
## web/src/changes.js, which explains the rules (tests/song_gen_check.gd keeps
## them equal). The app has no sections yet, so it carries this without playing it.

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
const PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]
const WAYS := {
	"song": {"fades": [2, 3, 4], "ring": 1, "hits": 2}, "groove": {"fades": [2, 4, 4], "ring": 1, "hits": 2},
	"journey": {"fades": [4, 4, 6, 8], "ring": 1, "hits": 2}, "ambient": {"fades": [6, 8, 8], "ring": 2, "hits": 0},
}
const UP := ["swell", "thin", "open", "breath", "throw", "chord"]
const DOWN := ["wash", "dull", "throw", "veil"]
const HITS_IN := ["drums", "lead", "bass", "keys", "pluck", "pad", "texture"]
const HOME := {"major": 4, "lydian": 4, "mixolydian": {"d": 4, "m": "major"}, "minor": {"d": 4, "m": "harmonicMinor"}, "dorian": {"d": 4, "m": "harmonicMinor"}, "phrygian": {"d": 4, "m": "harmonicMinor"}, "harmonicMinor": 4}

var g: SongGen
var song: Dictionary
var ways: Dictionary
var sounding: Array


static func smooth_changes(gen: SongGen, s: Dictionary) -> void:
	var c := new()
	c.g = gen
	c.song = s
	c._run()


static func _r4(x: float) -> float:
	return floorf(x * 10000.0 + 0.5) / 10000.0


func _track(p: String) -> Dictionary:
	if p == "pad":
		return song.pad if song.get("pad") is Dictionary else {}
	return song.tracks[p]


func _preset(p: String) -> String:
	var kit = _track(p).get("kit")
	return str(kit.preset) if kit is Dictionary else ""


func _level(f: Dictionary, p: String) -> float:
	return float(f.get("pad", 1.0)) if p == "pad" else float(f.layers.get(p, 0.0))


func _pad_like(p: String) -> bool:
	return p == "pad" or (p in ["keys", "pluck", "texture"] and SoundSets.holds(p, _preset(p)))


func _from(f: Dictionary, p: String) -> int:
	return int(floorf(float(f.get("enter", {}).get(p, 0.0)) * f.bars + 0.5))


func _to(f: Dictionary, p: String) -> int:
	return int(floorf(float(f.get("leave", {}).get(p, 1.0)) * f.bars + 0.5))


func _starts(f: Dictionary, p: String) -> bool:
	return _level(f, p) > 0.0 and _from(f, p) == 0


func _ends(f: Dictionary, p: String) -> bool:
	return _level(f, p) > 0.0 and _to(f, p) == int(f.bars)


func _put(f: Dictionary, key: String, p: String, v: Variant) -> void:
	if not f.has(key):
		f[key] = {}
	f[key][p] = v


func _move(f: Dictionary, what: String, points: Array, part := "") -> void:
	if not f.has("moves"):
		f.moves = []
	var m := {"what": what, "points": points}
	if part != "":
		m.part = part
	f.moves.append(m)


func _set_level(f: Dictionary, p: String, v: float) -> void:
	if p == "pad":
		f.pad = v
	else:
		f.layers[p] = v


## Whether a part's lines still fit its sounds with one more kind of section to play in.
func _fits(p: String) -> bool:
	if p == "drums":
		return true
	var lines := NoteRanges.part_lines(song, p)
	var sample := str(_track(p).get("sample", ""))
	return NoteRanges.lines_fit(p, lines, _preset(p)) and (sample == "" or NoteRanges.lines_fit(p, lines, NoteRanges.sampled(sample)))


## How many bars of a section have one part alone, with no more than a quiet pad: a song's one real drop needs two.
func _alone(f: Dictionary, more := "", a := 0, b := 0) -> int:
	var n := 0
	for k in int(f.bars):
		var on := sounding.filter(func(p): return (k >= a and k < b) if p == more else (_level(f, p) > 0.0 and k >= _from(f, p) and k < _to(f, p)))
		if on.filter(func(p): return p != "pad").size() == 1 and not (on.has("pad") and (more == "pad" or _level(f, "pad") >= 0.5)):
			n += 1
	return n


## Ends a section on the chord that leads home, if every part can play it.
func _lead(f: Dictionary) -> void:
	f.last = HOME[song.key.mode]
	if not sounding.all(_fits):
		f.erase("last")


## Has a part play for part of a section it rests in, unless it's one pad too many there or doesn't fit.
func _lend(f: Dictionary, p: String, v: float, a: int, b: int) -> bool:
	if _level(f, p) > 0.0:
		return false
	if _pad_like(p) and sounding.any(func(x): return x != p and _pad_like(x) and _level(f, x) > 0.0 and _from(f, x) < b and _to(f, x) > a):
		return false
	if f.section in ["break", "bridge"] and _alone(f) >= 2 and _alone(f, p, a, b) < 2:
		return false
	_set_level(f, p, v)
	if _fits(p):
		return true
	_set_level(f, p, 0.0)
	return false


func _fade_of(f: Dictionary, most := 64) -> int:
	return maxi(1, mini(mini(int(g.pick(ways.fades)), most), int(f.bars) >> 1))


## Whether a part has a filter to open; the others get a treble move of the same feel.
func _colour(f: Dictionary, p: String, points: Array) -> void:
	if str(_track(p).get("sample", "")) == "" and KitSounds.kit_instrument(p, _preset(p)) in ["Prism", "Undertow", "Lumen", "Driftwood"]:
		_move(f, "filter", points, p)
	else:
		_move(f, "high", points.map(func(x): return [x[0], clampf(_r4(x[1] * 6.0), -12.0, 0.0)]), p)


func _size(f: Dictionary) -> float:
	var n := 0.0
	for p in sounding:
		n += _level(f, p) if _starts(f, p) else 0.0
	return n


func _run() -> void:
	var form: Array = song.form
	ways = WAYS.get(song.family, WAYS.song)
	var calm: bool = song.family == "ambient"
	sounding = PARTS.filter(func(p): return p == "pad" or float(song.tracks[p].level) > 0.0)
	# The bass may already swoop into the change (song_express.gd): one lead-in is enough for it.
	var swoops := false
	for bars in [song.tracks.bass.pattern, song.tracks.bass.get("patternB")]:
		if bars is Array:
			swoops = swoops or bars.any(func(bar): return bar.any(func(e): return e is Dictionary and e.has("turn")))
	song.ring = ways.ring
	var never: String = g.pick(UP)
	var never_down: String = g.pick(DOWN)
	var last := ""
	var last_but_one := ""

	# A beat that was playing goes on into a build, and through one that had none.
	for i in range(1, form.size()):
		var f: Dictionary = form[i]
		if f.section != "pre" or calm or not _ends(form[i - 1], "drums"):
			continue
		if _level(f, "drums") > 0.0:
			if f.has("enter"):
				f.enter.erase("drums")
		elif i + 1 < form.size() and _starts(form[i + 1], "drums"):
			f.layers.drums = _r4(0.9 * _level(form[i + 1], "drums"))

	# Parts that come in inside a section come up instead of starting, one at a time.
	for f: Dictionary in form:
		var taken := []
		for p: String in sounding.filter(func(p): return _level(f, p) > 0.0 and _from(f, p) > 0):
			var at := _from(f, p)
			while taken.has(at) and at + 2 < int(f.bars):
				at += 2 if int(f.bars) >= 16 else 1
			taken.append(at)
			f.enter[p] = _r4(float(at) / f.bars)
			var room := int(f.bars) - at
			if calm:
				_put(f, "fadeIn", p, mini(int(g.pick(ways.fades)), room))
			elif p == "drums":
				_put(f, "fadeIn", p, mini(2 if song.family == "journey" else 1, room))
			elif p == "bass":
				_put(f, "fadeIn", p, mini(4 if int(f.bars) >= 8 else 1, room))
			elif p != "lead" or g.r() < 0.4 or sounding.filter(func(x): return _starts(f, x)).size() < 3:
				_put(f, "fadeIn", p, mini(int(g.pick(ways.fades)), room))

	for i in range(1, form.size()):
		var a: Dictionary = form[i - 1]
		var b: Dictionary = form[i]
		var n_a := int(a.bars)
		var n_b := int(b.bars)
		var ins := HITS_IN.filter(func(p): return sounding.has(p) and _starts(b, p) and not _ends(a, p))
		var outs := PARTS.filter(func(p): return sounding.has(p) and _ends(a, p) and not _starts(b, p))
		var stays := sounding.filter(func(p): return _ends(a, p) and _starts(b, p))
		var up: bool = b.section == "chorus" or (b.section == "pre" and a.section != "chorus") or _size(b) > _size(a)
		var thin := stays.filter(func(p): return _from(a, p) < n_a / 2.0).size() < 2 # with little that plays on, something has to reach across
		var hits: int = ways.hits
		var lent := 0

		# What starts.
		var hard := []
		for p: String in ins:
			var early := g.r() < 0.5
			var n := _fade_of(a if early else b, 3 if calm and _pad_like(p) and outs.any(_pad_like) else 64)
			if hits > 0 and (p in ["drums", "lead"] or (p == "bass" and b.section == "chorus") or stays.size() + hard.size() == 0):
				hits -= 1
				hard.append(p)
				continue
			var length := (n if calm else mini(n, 2)) if p in ["drums", "bass"] else n
			if (early or thin or p in ["bass", "drums"]) and lent < (1 if a.section == "intro" else 2) and _lend(a, p, _r4(0.9 * _level(b, p)), n_a - mini(length, n_a >> 1), n_a):
				var over := mini(length, n_a >> 1)
				lent += 1
				_put(a, "enter", p, _r4(float(n_a - over) / n_a))
				_put(a, "fadeIn", p, over)
			else:
				_put(b, "fadeIn", p, length)

		# What stops.
		var gone := [] # [part, bars it plays on for]
		var stopped := 0
		var carried := 0
		var cut := 0 if calm else mini(hits, 1 if up else 2)
		var order := ["drums", "bass", str(song.get("fx", {}).get("front", "lead"))]
		for p in ["lead", "keys", "pluck", "texture", "pad"]:
			if not order.has(p):
				order.append(p)
		for p: String in order.filter(func(p): return outs.has(p)):
			var on := g.r() < (0.6 if calm else 0.4)
			var n := _fade_of(b if on else a, 4 if not on and not calm and a.section == "chorus" else 64)
			var length := (n if calm else mini(n, 2)) if p in ["drums", "bass"] else n
			if stopped < cut and p in ["drums", "bass"]:
				gone.append([p, 0])
				stopped += 1
				continue
			if (calm or on or (thin and carried == 0 and not p in ["drums", "bass"])) and carried < (3 if calm else 2) and length < n_b and _lend(b, p, _r4(0.9 * _level(a, p)), 0, length):
				carried += 1
				_put(b, "leave", p, _r4(float(length) / n_b))
				_put(b, "fadeOut", p, length)
				gone.append([p, length])
			elif calm:
				gone.append([p, 0]) # it rings on under what comes up
			else:
				_put(a, "fadeOut", p, mini(length, _to(a, p) - _from(a, p)))
				gone.append([p, 0])

		# What leads into it.
		var tune := ""
		for p: String in ["lead", "pluck"]:
			if tune == "" and _ends(a, p) and _from(a, p) < n_a - 2 and float(_track(p).get("params", {}).get("delay.send", 1.0)) >= 0.05:
				tune = p
		var echoes := float(song.get("fx", {}).get("echo", {}).get("amount", 1.0)) != 0.0
		var colours := ["keys", "pluck", "texture", "bass"].filter(func(p): return not (p == "bass" and swoops) and _ends(a, p) and _from(a, p) <= n_a >> 1 and not float(a.get("fadeOut", {}).get(p, 0.0)) > 0.0 and not float(a.get("fadeIn", {}).get(p, 0.0)) > 0.0)
		var roll := g.r()
		var deep := g.r()
		var choice := g.r()
		if calm:
			var span := mini(4, mini(n_a >> 1, n_b >> 1))
			if roll < 0.5:
				var x := _r4(1.6 + deep)
				_move(a, "reverb", [[n_a - span, 1], [n_a, x]])
				_move(b, "reverb", [[0, x], [span, 1]])
			else:
				for p in colours.filter(func(x): return _starts(b, x)).slice(0, 2):
					var x := _r4(-0.6 - 0.6 * deep)
					_colour(a, p, [[n_a - span, 0], [n_a, x]])
					_colour(b, p, [[0, x], [span, 0]])
			continue
		# A beat that starts here gets a bar to itself first, now and then.
		if hard.has("drums") and n_a >= 4 and deep < 0.6 and _lend(a, "drums", _r4(0.85 * float(b.layers.drums)), n_a - 1, n_a):
			_put(a, "enter", "drums", _r4(float(n_a - 1) / n_a))
		# Enough left to take something away from.
		var full: bool = not a.section in ["intro", "break"] and _ends(a, "drums") and sounding.filter(func(p): return _ends(a, p) and not float(a.get("fadeOut", {}).get(p, 0.0)) > 0.0).size() > 3
		var can := {
			"swell": true, "thin": full, "open": colours.size() > 0 and n_a >= 4,
			"breath": full and not swoops and song.family != "journey" and stays.has("bass") and _from(a, "bass") < n_a - 1 and hard.size() < 2,
			"throw": tune != "" and echoes, "wash": gone.any(func(x): return not x[0] in ["drums", "bass"]), "dull": gone.any(func(x): return not x[0] in ["drums", "bass", "pad"]),
			"veil": colours.any(func(p): return p != "bass" and _starts(b, p)),
			"chord": song.family in ["song", "groove"] and not _ends(a, "lead") and not _ends(a, "bass") and b.section != "outro",
		}
		var offered := (UP if up else DOWN).filter(func(x): return can[x] and x != last and x != last_but_one and x != (never if up else never_down))
		var way: String = offered[int(floorf(choice * offered.size()))] if not offered.is_empty() else "swell" if up else ""
		last_but_one = last
		if way == "" or (roll > 0.8 and b.section != "chorus" and hard.size() + stopped < 2):
			last = ""
			continue # some changes need no more
		last = way
		var n := maxi(1, mini(n_a >> 1, 2 if deep < 0.5 else 4))
		match way:
			"swell":
				_move(a, "reverb", [[n_a - n, 1], [n_a, _r4(3.0 + 2.0 * deep)]])
			"thin":
				_move(a, "low", [[n_a - n, 0], [n_a, _r4(-4.0 - 3.0 * deep)]])
			"open":
				var at := n_a - mini(n_a, 2 * n)
				for p in colours.slice(0, 2):
					_colour(a, p, [[at, 0], [at + 1, _r4(-0.8 - 0.6 * deep)], [n_a, 0.2]])
			"breath":
				_put(a, "leave", "bass", _r4(float(n_a - 1) / n_a))
				if deep < 0.5 and not _ends(a, "lead") and song.family in ["song", "groove"]:
					_lead(a)
			"throw":
				_move(a, "echo", [[n_a - 1.5, 1], [n_a - 1, _r4(3.0 + 2.0 * deep)], [n_a, _r4(3.0 + 2.0 * deep)]], tune)
			"chord":
				_lead(a)
			"wash":
				for x in gone:
					if x[0] in ["drums", "bass"]:
						continue
					if x[1] > 0:
						_move(b, "reverb", [[0, 1], [x[1], _r4(4.0 + 2.0 * deep)]], x[0])
					else:
						_move(a, "reverb", [[n_a - n, 1], [n_a, _r4(4.0 + 2.0 * deep)]], x[0])
			"dull":
				for x in gone:
					if x[0] in ["drums", "bass", "pad"]:
						continue
					if x[1] > 0:
						_colour(b, x[0], [[0, 0], [x[1], _r4(-1.2 - 0.8 * deep)]])
					else:
						_colour(a, x[0], [[n_a - n, 0], [n_a, _r4(-1.2 - 0.8 * deep)]])
			"veil":
				for p in colours.filter(func(x): return x != "bass" and _starts(b, x)).slice(0, 2):
					_colour(a, p, [[n_a - n, 0], [n_a, _r4(-0.8 - 0.6 * deep)]])
					_colour(b, p, [[0, _r4(-0.8 - 0.6 * deep)], [mini(4, n_b), 0]])
