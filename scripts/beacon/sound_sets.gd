class_name SoundSets
extends RefCounted
## Sound sets: sounds that go together, one pad-like part at a time, and less pad
## (web/src/soundsets.js, line for line; the sets are explained there). The table
## is in songs/gen_tables.json (web/tools/export_songs.mjs writes it), and
## tests/song_gen_check.gd keeps the songs identical to the website's.

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
const CHORDS := ["keys", "pluck", "texture"]
const LIFTS := ["pre", "chorus"]
const ASIDE := ["intro", "break", "bridge", "outro"]
## Sections the bass can carry alone: the thin ones, and a bridge that is the song's drop. Anywhere else a part with chord notes plays too.
const THIN := ["intro", "break", "outro"]
const PLANS := ["full", "lifts", "none"]


## The set a new song plays and how much pad it has, from its own stream: {set, plan}.
static func choose_set(g: SongGen, song: Dictionary) -> Dictionary:
	var tables := SongGen.tables()
	var all: Array = tables.sets.get(song.family, tables.sets.song)
	var e := float(song.energy)
	var offered := all.filter(func(s): return e >= float(s.energy[0]) and e <= float(s.energy[1]) and (s.get("pads", true) != false or float(song.tracks.keys.level) > 0.0))
	var chosen: Dictionary = offered[int(floorf(g.r() * offered.size()))]
	var odds: Dictionary = tables.padPlans.get(song.family, tables.padPlans.song)
	var roll := g.r()
	var plan := "full"
	if chosen.get("pads", true) == false or roll < float(odds.none):
		plan = "none"
	elif roll < float(odds.none) + float(odds.lifts):
		plan = "lifts"
	return {"set": chosen, "plan": plan}


## Sounds that sound like a pad: still within 9 dB of their start at the end of a
## two-second note (NoteRanges.sound_tail), 6 dB for keys. Organs, drones and
## washes, and the long-ringing bells. A recorded pluck or piano never does.
static func holds(role: String, sound: String) -> bool:
	var t := NoteRanges.sound_tail(role, sound)
	return not t.is_empty() and float(t[1]) >= (-6.0 if role == "keys" else -9.0)


## One pad-like part at a time, and less pad. In every section at most one of the
## pad, held keys, long-ringing plucks and a held texture plays: keys and plucks
## have a part to play, so they win; a held texture and the pad take turns. A
## section left without harmony gets the keys, a pluck, a texture or the bass.
## Only `layers`, `enter` and `pad` in the form change, never a note. `loop: 0`
## on the pad or the texture says the same to a player that only loops the verse
## with every part (this app's).
static func place_pads(song: Dictionary, plan: String) -> void:
	var tracks: Dictionary = song.tracks
	var has := func(role: String) -> bool: return float(tracks[role].level) > 0.0
	var held := {}
	for role in CHORDS:
		held[role] = has.call(role) and holds(role, tracks[role].kit.preset)
	var form: Array = song.form
	var last_verse := -1
	var drop := -1
	for i in form.size():
		if form[i].section == "verse":
			last_verse = i
		if form[i].section == "bridge":
			drop = i
	if form.any(func(f): return f.section == "break"):
		drop = -1
	var on := func(f: Dictionary, role: String) -> bool: return float(f.layers.get(role, 0.0)) > 0.0
	var lifts := func(f: Dictionary, i: int) -> bool: return i == last_verse if song.family == "ambient" else LIFTS.has(f.section)
	var front := func(f: Dictionary) -> bool: return (held.keys and on.call(f, "keys")) or (held.pluck and on.call(f, "pluck"))
	# It stays: a section is never only a pad.
	var alone := func(f: Dictionary) -> bool: return held.texture and on.call(f, "texture") and f.layers.values().filter(func(x): return float(x) > 0.0).size() == 1
	var pad_in := func(f: Dictionary, i: int, by: String) -> bool:
		if front.call(f) or alone.call(f):
			return false
		if by == "full":
			return not (held.texture and on.call(f, "texture") and ASIDE.has(f.section))
		return by == "lifts" and lifts.call(f, i)
	# A held texture must still be heard somewhere: with less pad if it has to be.
	var heard := func(by: String) -> bool:
		if not held.texture:
			return true
		for i in form.size():
			if on.call(form[i], "texture") and not front.call(form[i]) and not pad_in.call(form[i], i, by):
				return true
		return false
	if not (CHORDS + ["bass"]).any(has):
		plan = "full"
	else:
		for k in range(PLANS.find(plan), PLANS.size()):
			plan = PLANS[k]
			if heard.call(plan):
				break
	for i in form.size():
		var f: Dictionary = form[i]
		var pad: bool = pad_in.call(f, i, plan)
		if held.texture and (pad or front.call(f)):
			f.layers["texture"] = 0
			if f.has("enter"):
				f.enter.erase("texture")
				# If it was the one playing from the start, the next to enter does instead.
				var first := ""
				for role in f.layers:
					if on.call(f, role) and (first == "" or float(f.enter.get(role, 0.0)) < float(f.enter.get(first, 0.0))):
						first = role
				f.enter.erase(first)
		if pad:
			continue
		f["pad"] = 0
		var thin: bool = THIN.has(f.section) or i == drop
		if CHORDS.any(func(role): return on.call(f, role)) or (thin and on.call(f, "bass")):
			continue
		for role in CHORDS + ["bass"]:
			if has.call(role) and not on.call(f, role):
				f.layers[role] = f.layers.values().max()
				if f.has("enter") and thin:
					f.enter[role] = 0.5
				break
	var fronts: bool = held.keys or held.pluck
	var pad_loops: bool = not fronts and form.all(func(f): return f.section != "verse" or float(f.pad) > 0.0)
	if not pad_loops:
		song.pad["loop"] = 0
	if held.texture and (fronts or pad_loops):
		tracks.texture["loop"] = 0
