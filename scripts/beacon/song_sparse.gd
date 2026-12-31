extends RefCounted
## The thin places of a new song: the kick, a lone bass, an ambient opening and its
## silences. The twin of web/src/sparse.js, which explains the rules
## (tests/song_gen_check.gd keeps the two equal). The app has no sections, so only the
## ambient tune's quiet answer is heard here.

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
const FEW := 3
const OVER := 0.0
const EASE := 0.6
const EASE_MOST := 4.0
const ODDS := 0.7
const ALONE := 2.5
const LONG := 4
const DOWN := 3.0
const UP := 4.0
const BALANCED := 0.9
const BY_BASS := 0.5
const EARLY := 0.75
const EARLY_AT := [0, 1, 2]
const EARLY_LEVEL := 0.8
const ANSWERS := 0.75
const SILENT := 4
const SOFTER := 0.7
const PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]


static func _level(f: Dictionary, p: String) -> float:
	return float(f.get("pad", 1.0)) if p == "pad" else float(f.layers.get(p, 0.0))


static func _start(f: Dictionary, p: String) -> int:
	return int(floorf(float(f.get("enter", {}).get(p, 0.0)) * f.bars + 0.5))


static func _stop(f: Dictionary, p: String) -> int:
	return int(floorf(float(f.get("leave", {}).get(p, 1.0)) * f.bars + 0.5))


static func _there(f: Dictionary, p: String) -> float:
	return float(_stop(f, p) - _start(f, p)) / f.bars


static func _log10(x: float) -> float:
	return log(x) / log(10.0)


static func _sum(list: Array) -> float:
	var n := 1e-9
	for v in list:
		n += pow(10.0, v / 10.0)
	return 10.0 * _log10(n)


static func fill_thin(g: SongGen, song: Dictionary) -> void:
	var full := {} # how loud each part is at a layer of 1
	for p in PARTS:
		var loud = SongMix.loudness_of(song, p)
		if loud == null:
			continue
		var e := 0.0
		var bars := 0.0
		for f in song.form:
			if _level(f, p) > 0.0:
				e += f.bars * _level(f, p) * _level(f, p)
				bars += f.bars
		if bars > 0.0:
			full[p] = float(loud) - 10.0 * _log10(e / bars)
	if song.family == "ambient":
		_ambient(g, song, full)
		return
	for f: Dictionary in song.form:
		var roll := g.r()
		var balance := g.r() < BALANCED
		var on := full.keys().filter(func(p): return _level(f, p) > 0.0)
		var loud := func(p: String) -> float: return full[p] + 20.0 * _log10(_level(f, p))
		var tuned := on.filter(func(p): return p != "drums" and p != "bass")
		var held := tuned.filter(func(p): return _there(f, p) >= 0.5)
		var eased := false
		if balance and on.has("bass") and _there(f, "bass") * f.bars >= LONG and held.size() <= 2 and not tuned.is_empty():
			var partners: Array = tuned if held.is_empty() else held
			var over: float = loud.call("bass") - _sum(partners.map(loud)) - ALONE
			if over > 0.0:
				var part := BY_BASS if song.family == "groove" else 1.0
				var down := part * minf(DOWN, over / 2.0)
				eased = true
				f.layers.bass = SongGen.rnd(float(f.layers.bass) * pow(10.0, -down / 20.0), 2)
				for p in partners:
					var v := minf(1.0, SongGen.rnd(_level(f, p) * pow(10.0, part * minf(UP, over - down) / 20.0), 2))
					if p == "pad":
						f.pad = minf(0.49, v) if _level(f, p) < 0.5 else v # a quiet pad stays one: a bass alone with it can be the song's one drop
					else:
						f.layers[p] = v
		if on.has("drums") and held.size() <= FEW:
			var rest := on.filter(func(p): return p != "drums" and _there(f, p) >= 0.5)
			var over: float = (loud.call("drums") - _sum(rest.map(loud)) if not rest.is_empty() else 6.0) - OVER
			if over > 0.5 and roll < ((1.0 + ODDS) / 2.0 if eased else ODDS) and f.section != "chorus":
				f.kick = SongGen.rnd(pow(10.0, -clampf(EASE * over, 0.0, EASE_MOST) / 16.0), 2)


static func _ambient(g: SongGen, song: Dictionary, full: Dictionary) -> void:
	var roll := g.r()
	var at: int = EARLY_AT[int(floorf(g.r() * EARLY_AT.size()))]
	var answer := g.r()
	var a: Dictionary = song.form[0]
	var b: Dictionary = song.form[1] if song.form.size() > 1 else {}
	var tunes := ["lead", "pluck"].filter(func(p): return full.has(p) and song.tracks[p].get("free", false))
	if roll < EARLY and a.section == "intro" and not b.is_empty() and not tunes.is_empty() and not tunes.any(func(p): return _level(a, p) > 0.0 and _start(a, p) <= 2):
		var p := ""
		for f in [a, b]:
			for q in tunes:
				if p == "" and _level(f, q) > 0.0:
					p = q
		# Never a second held sound beside the one that's there.
		var held := func(q: String) -> bool: return q == "pad" or (q in ["keys", "pluck", "texture"] and SoundSets.holds(q, str(song.tracks[q].kit.preset)))
		var twice: bool = p != "" and held.call(p) and [a, b].any(func(f): return PARTS.any(func(q): return q != p and held.call(q) and full.has(q) and _level(f, q) > 0.0))
		if p != "" and not twice:
			var was: float = _level(a, p)
			var had: bool = a.layers.has(p)
			a.layers[p] = maxf(was, SongGen.rnd(EARLY_LEVEL * float(a.layers.values().max()), 2))
			var t: Dictionary = song.tracks[p]
			var lines := NoteRanges.part_lines(song, p)
			var sample := str(t.get("sample", ""))
			if not was > 0.0 and not (NoteRanges.lines_fit(p, lines, str(t.kit.preset)) and (sample == "" or NoteRanges.lines_fit(p, lines, NoteRanges.sampled(sample)))):
				if had:
					a.layers[p] = was
				else:
					a.layers.erase(p)
			else:
				# A full opening starts all together.
				var together := PARTS.filter(func(q): return q != p and q != "pad" and _level(a, q) > 0.0 and _start(a, q) == 0).size()
				var wait := 0 if together >= 3 else at
				if wait > 0:
					if not a.has("enter"):
						a.enter = {}
					a.enter[p] = floorf(float(wait) / a.bars * 10000.0 + 0.5) / 10000.0
				elif a.has("enter"):
					a.enter.erase(p)
				if a.has("fadeIn"):
					a.fadeIn.erase(p)
				for k in ["enter", "fadeIn"]:
					if b.has(k) and _level(b, p) > 0.0:
						b[k].erase(p) # it's already there
	var lead: Dictionary = song.tracks.lead
	if not (full.has("lead") and lead.get("free", false) and not full.has("pluck") and answer < ANSWERS):
		return
	var n: int = lead.pattern.size()
	var sings := func(k: int) -> bool: return lead.pattern[k % n].any(func(e): return e != null)
	# The longest silence as the loop goes round, and the bar after it, where the tune starts again.
	var most := 0
	var from := 0
	for k in n:
		if not sings.call(k):
			continue
		var gap := 0
		while gap < n and not sings.call(k + 1 + gap):
			gap += 1
		if gap > most:
			most = gap
			from = k
	if most < SILENT:
		return
	var bar: Array = lead.pattern[(from + 1 + most) % n].duplicate(true)
	var opens := true
	for e in bar:
		if e == null:
			continue
		e.v = SongGen.rnd(float(e.v) * SOFTER, 2)
		if opens:
			e.erase("slide") # it comes out of silence
		opens = false
	lead.pattern[(from + 1 + (most >> 1)) % n] = bar
