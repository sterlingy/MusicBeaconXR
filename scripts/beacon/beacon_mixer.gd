class_name BeaconMixer
extends RefCounted
## Song theory and blending (GDScript port of web/src/song.js and mixer.js).
## Songs are the "beacon-song" v1 dictionaries described in web/README.md.

const ROLES := ["drums", "bass", "keys", "lead", "pluck", "texture"]
const DRUM_VOICES := ["kick", "snare", "hat", "open", "clap"]
## The octave each part's notes count from.
const ROLE_OCTAVE := {"bass": 2, "lead": 4, "pluck": 4, "texture": 3}
## Lowest and highest MIDI note a part may play; notes outside fold in by
## octaves. A bass above G3 stops sounding like a bass, and a lead above D6
## turns piercing.
const ROLE_RANGE := {"bass": [28, 55], "lead": [52, 86], "pluck": [48, 91]}
const MODES := {
	"major": [0, 2, 4, 5, 7, 9, 11], "minor": [0, 2, 3, 5, 7, 8, 10], "dorian": [0, 2, 3, 5, 7, 9, 10],
	"mixolydian": [0, 2, 4, 5, 7, 9, 10], "lydian": [0, 2, 4, 6, 7, 9, 11], "phrygian": [0, 1, 3, 5, 7, 8, 10],
	"harmonicMinor": [0, 2, 3, 5, 7, 8, 11],
}
const NOTE_NAMES := ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
const LOG_PARAMS := ["cutoff", "tone", "tune", "rate", "amount"]


static func degree_to_midi(key: Dictionary, degree: int, octave := 4) -> int:
	var scale: Array = MODES.get(key.mode, MODES.major)
	var n := scale.size()
	var oct := floori(float(degree) / n)
	var idx := posmod(degree, n)
	return 12 * (octave + 1 + oct) + int(key.root) + int(scale[idx])


## A song's octave for a part: older songs (no realOctaves) wrote lead and pluck notes one octave high.
static func part_octave(song: Dictionary, role: String) -> int:
	return int(ROLE_OCTAVE[role]) - (1 if role in ["lead", "pluck"] and not song.get("realOctaves", false) else 0)


## Moves a note by octaves into the role's range (if it has one).
static func fold_into_range(role: String, midi: int) -> int:
	var r: Array = ROLE_RANGE.get(role, [])
	if r.is_empty():
		return midi
	while midi > r[1]:
		midi -= 12
	while midi < r[0]:
		midi += 12
	return midi


## A progression chord as [key, degree]: a plain degree is in the song's key; a
## borrowed chord {d, m} is degree d of mode m on the same root (as
## web/src/song.js chordRef), and melodies over it use that mode's scale.
static func chord_ref(key: Dictionary, c: Variant) -> Array:
	if typeof(c) == TYPE_DICTIONARY:
		var m: String = c.get("m", key.mode)
		return [{"root": key.root, "mode": m if MODES.has(m) else key.mode}, int(c.get("d", 0))]
	return [key, int(c)]


## MIDI note `deg` scale steps above a chord's root, in the chord's own scale.
static func chord_tone(key: Dictionary, c: Variant, deg: int, octave := 4) -> int:
	var ref := chord_ref(key, c)
	return degree_to_midi(ref[0], ref[1] + deg, octave)


static func chord_notes(key: Dictionary, chord: Variant, octave := 4, size := 3) -> Array:
	var ref := chord_ref(key, chord)
	var out := []
	for i in size:
		out.append(degree_to_midi(ref[0], ref[1] + 2 * i, octave))
	return out


## Chord `i` of a progression as `size` notes that move as little as possible
## from the chord before it, instead of stacking up from the root (as
## web/src/song.js voicedChord). The first chord sits in the middle of the
## register whatever the key, and a light pull keeps the rest near it.
static func voiced_chord(key: Dictionary, progression: Array, i: int, octave := 4, size := 3) -> Array:
	return voiced_chords(key, progression, posmod(i, progression.size()) + 1, octave, size)[-1]


## The first `count` chords of a progression, each as voiced_chord().
static func voiced_chords(key: Dictionary, progression: Array, count: int, octave := 4, size := 3) -> Array:
	var out := []
	var middle := 12 * (octave + 1) + 13 + 2 * (size - 3)
	var held := []
	for k in count:
		var stack := chord_notes(key, progression[k], octave, size)
		var best := []
		var least := -1
		for turn in size:
			for shift in [0, -12, 12]:
				var notes := []
				var move := 0
				var sum := 0
				for j in size:
					var from: int = turn + j
					var x: int = stack[from % size] + (12 if from >= size else 0) + shift
					if not held.is_empty():
						move += absi(x - int(held[j]))
					sum += x
					notes.append(x)
				var cost := 2 * size * move + absi(sum - size * middle)
				if least < 0 or cost < least:
					least = cost
					best = notes
		held = best
		out.append(held)
	return out


static func chord_name(key: Dictionary, degree: Variant) -> String:
	var c := chord_notes(key, degree)
	var third: int = c[1] - c[0]
	var fifth: int = c[2] - c[0]
	var root: String = NOTE_NAMES[c[0] % 12]
	if third == 3 and fifth == 6:
		return root + "dim"
	if third == 3:
		return root + "m"
	return root


static func validate(s) -> PackedStringArray:
	var errs := PackedStringArray()
	if typeof(s) != TYPE_DICTIONARY:
		return PackedStringArray(["not an object"])
	if s.get("format") != "beacon-song":
		errs.append("format must be beacon-song")
	# Version 2 adds a song form (sections); this player plays its verse material as a loop.
	if not int(s.get("version", 0)) in [1, 2]:
		errs.append("version must be 1 or 2")
	var key = s.get("key")
	if typeof(key) != TYPE_DICTIONARY or not MODES.has(key.get("mode", "")) or int(key.get("root", -1)) < 0 or int(key.get("root", -1)) > 11:
		errs.append("bad key")
	if float(s.get("bpm", 0)) < 40 or float(s.get("bpm", 0)) > 220:
		errs.append("bpm must be 40-220")
	if float(s.get("swing", 0)) < 0 or float(s.get("swing", 0)) > 0.5:
		errs.append("swing must be 0-0.5")
	if typeof(s.get("progression")) != TYPE_ARRAY or s.progression.is_empty():
		errs.append("progression missing")
	else:
		for c in s.progression:
			if typeof(c) == TYPE_DICTIONARY:
				if not MODES.has(c.get("m", "")):
					errs.append("a borrowed chord needs a known mode")
					break
			elif typeof(c) != TYPE_INT and typeof(c) != TYPE_FLOAT:
				errs.append("progression entries must be degrees or {d, m} chords")
				break
	if typeof(s.get("tracks")) != TYPE_DICTIONARY:
		errs.append("tracks missing")
	else:
		for role in s.tracks:
			var e = s.tracks[role].get("evolve") if s.tracks[role] is Dictionary else null
			if e != null and not (e is Dictionary and e.get("sets") is Array and int(e.get("bars", 0)) >= 1 and e.sets.all(func(x): return x is Array and x.all(func(c): return c is Array and c.size() == 2))):
				errs.append("%s.evolve has the wrong shape" % role)
	return errs


## Blends the active songs ([{id, w, song}]) into per-role {gain, params, sample, sources}.
static func blend(active: Array) -> Dictionary:
	var roles := {}
	for role in ROLES:
		var gain := 0.0
		var sources := []
		for a in active:
			var t = a.song.tracks.get(role)
			# Only the verse loops here, with every part: `loop` turns down one that rests in it (SoundSets.place_pads).
			var lvl: float = float(t.level) * float(t.get("loop", 1.0)) if t else 0.0
			gain += a.w * lvl * SongMix.part_gain(a.song, role)
			sources.append({"id": a.id, "share": a.w * lvl})
		var total := 0.0
		for s in sources:
			total += s.share
		for s in sources:
			s.share = s.share / total if total > 0.0 else 0.0
		roles[role] = {"gain": gain, "params": _blend_params(active, role, sources), "sample": _lead_sample(active, role, sources), "sampledTrim": _lead_sampled_trim(active, role, sources), "kits": kit_shares(active, role, sources), "sources": sources}
	return roles


## The SynthKit sounds a part's songs ask for, loudest first: [{preset, tune,
## share, inTune?}], one per preset (its tune, and whether its strings are in
## tune, from the loudest song using it); preset "" = songs without a kit. As web/src/mixer.js kitShares.
static func kit_shares(active: Array, role: String, sources: Array) -> Array:
	var by := {}
	var order := []
	for i in sources.size():
		var t = active[i].song.tracks.get(role)
		var kit = t.get("kit") if t is Dictionary else null
		var name: String = str(kit.get("preset", "")) if kit is Dictionary else ""
		if not by.has(name):
			by[name] = {"preset": name, "tune": null, "share": 0.0, "best": -1.0, "inTune": false}
			order.append(name)
		var e: Dictionary = by[name]
		e.share += float(sources[i].share)
		if float(sources[i].share) > e.best:
			e.best = float(sources[i].share)
			e.tune = kit.get("tune") if kit is Dictionary else null
			e.inTune = bool(active[i].song.get("inTune", false))
	var out := []
	for name in order:
		out.append({"preset": name, "tune": by[name].tune, "share": by[name].share})
		if by[name].inTune:
			out[-1].inTune = true
	out.sort_custom(func(a, b): return a.share > b.share or (a.share == b.share and String(a.preset) < String(b.preset)))
	return out


## The sound a part keeps: switches only when another is louder by `margin` (null when there's none).
static func choose_kit(kits: Array, current: String, margin := 0.15):
	if kits.is_empty():
		return null
	for k in kits:
		if k.preset == current and k.share >= kits[0].share - margin:
			return k
	return kits[0]


## The sampled instrument a part plays: the loudest song's choice in that role ("" = its synth).
static func _lead_sample(active: Array, role: String, sources: Array) -> String:
	var best := -1.0
	var out := ""
	for i in sources.size():
		if sources[i].share > best:
			best = sources[i].share
			var t = active[i].song.tracks.get(role)
			out = str(t.get("sample", "")) if t else ""
	return out


## What that instrument needs on top to sit in the mix (dB), from the same song.
static func _lead_sampled_trim(active: Array, role: String, sources: Array) -> float:
	var best := -1.0
	var out := 0.0
	for i in sources.size():
		if sources[i].share > best:
			best = sources[i].share
			out = SongMix.sampled_trim(active[i].song, role)
	return out


static func _blend_params(active: Array, role: String, sources: Array) -> Dictionary:
	var out := {}
	var lead = null
	var best := -1.0
	for i in sources.size():
		if sources[i].share > best:
			best = sources[i].share
			lead = active[i]
	if lead and lead.song.tracks.has(role):
		out.merge(lead.song.tracks[role].params, true)
	var use_share := false
	for s in sources:
		if s.share > 0.0:
			use_share = true
	var keys := {}
	for a in active:
		var t = a.song.tracks.get(role)
		if t:
			for k in t.params:
				if typeof(t.params[k]) in [TYPE_FLOAT, TYPE_INT]:
					keys[k] = true
	for k in keys:
		var is_log := false
		for frag in LOG_PARAMS:
			if k.contains(frag):
				is_log = true
		var vals := []
		for a in active:
			var t = a.song.tracks.get(role)
			vals.append(t.params.get(k) if t else null)
		for v in vals:
			if v != null and float(v) <= 0.0:
				is_log = false
		var acc := 0.0
		var wsum := 0.0
		for i in vals.size():
			if vals[i] == null:
				continue
			var w: float = sources[i].share if use_share else active[i].w
			if w <= 0.0:
				continue
			acc += w * (log(float(vals[i])) if is_log else float(vals[i]))
			wsum += w
		if wsum <= 0.0:
			continue
		var v := acc / wsum
		if is_log:
			v = exp(v)
		if lead and lead.song.has("morph") and lead.song.morph.has(role) and lead.song.morph[role].has(k):
			var r: Array = lead.song.morph[role][k]
			v = clampf(v, r[0], r[1])
		out[k] = v
	return out


## How late the blend's off-beat 16ths come, in steps: the weighted average of
## the songs' swing.
static func swing_of(active: Array) -> float:
	var s := 0.0
	var w := 0.0
	for a in active:
		s += a.w * float(a.song.get("swing", 0.0))
		w += a.w
	return s / w if w > 0.0 else 0.0


static func target_tempo(active: Array) -> float:
	var s := 0.0
	var w := 0.0
	for a in active:
		s += a.w * float(a.song.bpm)
		w += a.w
	return s / w if w > 0.0 else 110.0


## Deterministic number in [0, 1) for a tuple of ints.
static func hash01(a: int, b: int, c: int) -> float:
	var h := 0x9e3779b9
	for p in [a, b, c]:
		h = (h ^ (p + 0x7f4a7c15 + (h << 6) + (h >> 2))) & 0xffffffff
		h = ((h ^ (h >> 16)) * 0x85ebca6b) & 0xffffffff
	h = ((h ^ (h >> 13)) * 0xc2b2ae35) & 0xffffffff
	return float((h ^ (h >> 16)) & 0xffffffff) / 4294967296.0


## The shortest phrase, in bars: a part's next turn is drawn for each of these.
const PHRASE_BARS := 4
## A part leaves a song early only when it has almost none of it left (you've walked away).
const LET_GO := 0.1
## Parts that belong together draw together, so they come from the same song
## when its share allows: the bass with the kick it was written against, the
## pluck with the lead it answers. The hats may come from another song.
const PICK_SALT := {"drums": 1, "bass": 1, "keys": 2, "lead": 3, "pluck": 3, "texture": 5, "hat": 6, "open": 6}


## Picks the song that plays a part for this phrase, weighted by share: over
## many phrases each song gets its share of the turns.
static func pick_source(sources: Array, bar: int, salt: int):
	var r := hash01(floori(float(bar) / PHRASE_BARS), 0, salt)
	var acc := 0.0
	for s in sources:
		acc += s.share
		if r < acc:
			return s.id
	return null


## A free part's note (scale steps from the key's home note) as steps from the chord's root, moved to the nearest note of that chord (see mixer.js homeStep).
static func home_step(d: int, chord: Variant) -> int:
	var x := d - int(chord.d if typeof(chord) == TYPE_DICTIONARY else chord)
	return x + [0, -1, 0, -1, 0, -1, 1][posmod(x, 7)]


## How long a part's phrases are, in bars: a free part's is its own loop.
static func part_bars(song: Dictionary, part: String) -> int:
	var t = song.tracks.get(part)
	return t.pattern.size() if t and t.get("free", false) else phrase_bars(song)


## How long a song's phrases are, in bars: eight when any part is written longer than four.
static func phrase_bars(song: Dictionary) -> int:
	for role in ROLES:
		if role == "drums":
			continue
		var t = song.tracks.get(role)
		if t and (t.pattern.size() > PHRASE_BARS or (t.get("patternB") is Array and t.patternB.size() > PHRASE_BARS)):
			return 2 * PHRASE_BARS
	return PHRASE_BARS


## The song that plays a part now. A part stays with a song until that song's
## phrase ends, however the shares move meanwhile, so no tune is cut in half;
## then it draws again (pick_source). As web/src/mixer.js partSource, without a
## song form.
static func part_source(harmony: Harmony, part: String, sources: Array, by_id: Dictionary, bar: int, salt: int):
	var now: Dictionary = harmony.parts.get(part, {})
	if not now.is_empty():
		for s in sources:
			if s.id == now.id and s.share >= LET_GO:
				var n := part_bars(by_id[s.id], part)
				if bar >= now.from and bar < now.from + n and floori(float(bar) / n) == now.phrase:
					return now.id
	var id = pick_source(sources, bar, salt)
	harmony.parts[part] = {} if id == null else {"id": id, "phrase": floori(float(bar) / part_bars(by_id[id], part)), "from": bar}
	return id


## A sound in step_events' `sounds`: whichever the mix asks for.
const FROM_MIX := "*"
const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")


## The sound a part of the blend asks for, as in step_events' `sounds`.
static func mix_sound(m: Dictionary) -> String:
	if str(m.get("sample", "")) != "":
		return NoteRanges.sampled(m.sample)
	var kit = choose_kit(m.get("kits", []), "")
	return str(kit.preset) if kit != null else ""


## Where a part's line sits on `sound`: how many octaves it moves (up) and the level change that needs
## (trim; only the bass's, whose sounds differ most). `line` gives its notes; it's asked again only when
## something in `of` changes.
static func _placed(harmony: Harmony, part: String, of: Array, sound: String, line: Callable) -> Dictionary:
	var was: Dictionary = harmony.lines.get(part, {})
	if not was.is_empty() and was.of == of:
		return was
	var r := NoteRanges.sound_range(part, sound)
	var notes: Array = [] if r.is_empty() else line.call()
	var up: int = 0 if r.is_empty() else NoteRanges.settle(part, notes, r).up
	harmony.lines[part] = {"of": of, "range": r, "up": up, "trim": NoteRanges.line_trim(notes, up, r) if part == "bass" else 0.0}
	return harmony.lines[part]


## How many octaves the keys' or the pad's chords move on `sound`: a progression's chords all move alike,
## so each keeps its voicing and they lead into each other.
static func _chords_up(harmony: Harmony, part: String, bar: int, octave: int, size: int, sound: String) -> int:
	var song := harmony.song
	return _placed(harmony, part, [harmony.id, bar / 4, song.progression, song.key, octave, size, sound], sound, func(): return NoteRanges.chord_line(song.key, song.progression, octave, size)).up


## The chord the pad holds this bar, on the sound it's playing (as step_events' `sounds`; by default the one the harmony's song asks for).
static func pad_chord(harmony: Harmony, bar: int, sound := FROM_MIX) -> Array:
	sound = _pad_sound(harmony, sound)
	var up := _chords_up(harmony, "pad", bar, NoteRanges.PAD_VOICING[0], NoteRanges.PAD_VOICING[1], sound)
	return harmony.chord_voices(bar, NoteRanges.PAD_VOICING[0], NoteRanges.PAD_VOICING[1]).map(func(n): return n + 12 * up)


static func _pad_sound(harmony: Harmony, sound: String) -> String:
	if sound != FROM_MIX:
		return sound
	var pad: Dictionary = harmony.song.pad if harmony.song.get("pad") is Dictionary else {}
	return NoteRanges.sampled(pad.sample) if str(pad.get("sample", "")) != "" else str(pad.kit.preset) if pad.get("kit") is Dictionary else ""


## What a note of the pad does this bar (the song's pad.moves), as an event's `bends`: `notes` is the chord it's holding (pad_chord).
static func pad_bends(harmony: Harmony, bar: int, notes: Array, sound := FROM_MIX) -> Array:
	var pad: Dictionary = harmony.song.pad if harmony.song.get("pad") is Dictionary else {}
	var moves: Array = pad.moves if pad.get("moves") is Array else []
	if moves.is_empty() or moves[bar % moves.size()] == null or NoteBends.reach("pad", _pad_sound(harmony, sound)) == 0:
		return []
	return _chord_bends(harmony, bar, moves[bar % moves.size()], notes, NoteRanges.PAD_VOICING[0], 0, 16.0)


# ---- slides and bends (NoteBends plays them)

## The longest rest a slide reaches back over, in 16ths: any longer and the note starts fresh.
const SLIDE_OVER := 4
## The highest a bend may take a part whose sound has no measured range.
const BEND_TOP := 86


## What a note does besides sounding, as [[16ths after it starts, semitones from it], ...]. `steps` gives
## how many semitones some scale steps from it are, in the chord it's played over. A slide starts from the
## note this part really played before it, wherever that came from (another beacon's song, an octave away),
## and only if that was near enough. The whole move stays between `low` (for the bass, NoteRanges.bend_floor)
## and `top`, or the note plays plain. A note's `turn` waits for the song form, which the app doesn't play.
static func _note_moves(harmony: Harmony, role: String, ev: Dictionary, note: int, tick: int, reach: int, low: int, top: int, steps: Callable) -> Array:
	var was: Dictionary = harmony.last.get(role, {})
	var slide := float(ev.get("slide", 0.0))
	var pts := []
	if reach > 0 and ev.get("bend") is Array:
		pts = ev.bend.map(func(p): return [float(p[0]), steps.call(int(p[1]))])
	if note < low or pts.any(func(p): return absi(p[1]) > reach or note + p[1] > top or note + p[1] < low):
		pts = []
	if reach > 0 and note >= low and slide > 0.0 and not was.is_empty() and was.pitch >= low and was.at < tick and tick - was.end <= SLIDE_OVER and (pts.is_empty() or pts[0][0] >= slide):
		var from: int = was.pitch - note
		if from != 0 and absi(from) <= reach:
			pts = [[0.0, from], [slide, 0]] + pts
	harmony.last[role] = {"pitch": note + (0 if pts.is_empty() else int(pts[-1][1])), "at": tick, "end": tick + float(ev.g)}
	return pts


## What one note of a chord does while the others hold, as an event's `bends`. `move` is {tone, bend}: the
## chord's root, third, fifth or seventh (tone 0 to 3) moves by scale steps; or {to: 16ths}: one note glides
## into the next bar's chord at the end of this one. The chord starts on `step` and lasts `gate`.
static func _chord_bends(harmony: Harmony, bar: int, move: Dictionary, notes: Array, octave: int, step: int, gate: float) -> Array:
	var to := float(move.get("to", 0.0))
	if to > 0.0:
		if step + gate < 15.0:
			return [] # it doesn't reach the next chord
		var now := harmony.chord_voices(bar, octave, notes.size())
		var next := harmony.chord_voices(bar + 1, octave, notes.size())
		var best := -1
		var least := 3
		for k in next.size(): # the smallest step, the higher note when two are as small
			var by := absi(next[k] - now[k])
			if by > 0 and by <= least and by < 3:
				least = by
				best = k
		return [] if best < 0 else [{"note": notes[best], "pts": [[maxf(0.0, 16 - step - to), 0], [16 - step, next[best] - now[best]]]}]
	if not move.get("bend") is Array:
		return []
	var key: Dictionary = harmony.song.key
	var chord: Variant = harmony.chord_degree(bar)
	var d := 2 * int(move.get("tone", 0))
	var own := chord_tone(key, chord, d, octave)
	var k := -1
	for i in notes.size():
		if posmod(notes[i] - own, 12) == 0:
			k = i
			break
	if k < 0:
		return []
	var pts: Array = move.bend.map(func(p): return [float(p[0]), chord_tone(key, chord, d + int(p[1]), octave) - own])
	for p in pts: # never more than a whole step, and never to rub a half step against a note that holds
		if absi(p[1]) > 2:
			return []
		for j in notes.size():
			if p[1] != 0 and j != k and [1, 11].has(posmod(notes[k] + p[1] - notes[j], 12)):
				return []
	return [{"note": notes[k], "pts": pts}]


## Notes for one 16th step: [{role, id, voice?, notes, vel, gate, late?}]: gate in
## steps from the step itself, late in steps after it (swing). Every part is
## late by the same amount, so the parts stay together between a swung song and
## a straight one. `sounds` is what the parts are playing right now, {part: a
## preset name, or NoteRanges.sampled()}: a part's line moves whole, by octaves,
## into that sound's range (lift), the bass with the level change that keeps it
## as loud (trim, dB); `sounds.inTune`: whether the plucked strings are in tune
## (the songs say, unless a player can't tune them). A note that moves has
## `bends`, [{note, pts: [[16ths after it starts, semitones], ...]}], or `vib`
## (vibrato's depth in semitones).
static func step_events(active: Array, mix: Dictionary, harmony: Harmony, bar: int, step: int, sounds := {}) -> Array:
	var by_id := {}
	for a in active:
		by_id[a.id] = a.song
	var key: Dictionary = harmony.song.key
	var chord_deg: Variant = harmony.chord_degree(bar)
	var events := []
	for role: String in ROLES:
		var m: Dictionary = mix[role]
		if m.gain <= 0.001:
			continue
		if role == "drums":
			for voice: String in DRUM_VOICES:
				var id = part_source(harmony, voice, m.sources, by_id, bar, PICK_SALT.get(voice, PICK_SALT.drums))
				if id == null:
					continue
				var pat = by_id[id].tracks.get("drums", {}).get("pattern", {}).get(voice)
				if pat and float(pat[step]) > 0.0:
					events.append({"role": role, "id": id, "voice": voice, "notes": [], "vel": float(pat[step]), "gate": 1})
			continue
		var sid = part_source(harmony, role, m.sources, by_id, bar, PICK_SALT[role])
		if sid == null:
			continue
		var t: Dictionary = by_id[sid].tracks[role]
		var pat_bar: int = bar % t.pattern.size()
		var bar_pat = t.pattern[pat_bar]
		var ev = bar_pat[step] if bar_pat else null
		if ev == null:
			continue
		var sound: String = sounds.get(role, FROM_MIX)
		if sound == FROM_MIX:
			sound = mix_sound(m)
		var kit = choose_kit(m.kits, "")
		var reach := NoteBends.reach(role, sound, bool(sounds.get("inTune", kit != null and kit.get("inTune", false))))
		if role == "keys":
			var octave := int(round(m.params.get("octave", 4)))
			var size := int(round(m.params.get("voicing", 3)))
			var up := _chords_up(harmony, role, bar, octave, size, sound)
			var k := {"role": role, "id": sid, "notes": harmony.chord_voices(bar, octave, size).map(func(n): return n + 12 * up), "vel": float(ev.v), "gate": float(ev.g)}
			if up != 0:
				k.lift = up
			if (ev.has("bend") or ev.has("to")) and reach > 0:
				var bends := _chord_bends(harmony, bar, ev, k.notes, octave, step, float(ev.g))
				if not bends.is_empty():
					k.bends = bends
			events.append(k)
		else:
			var d := NoteRanges.changed_step(NoteRanges.changes_at(t, bar), pat_bar, step, int(ev.d))
			if t.get("free", false):
				d = home_step(d, chord_deg)
			var written := chord_tone(key, chord_deg, d, part_octave(by_id[sid], role) + int(ev.get("o", 0)))
			var step_sec := 15.0 / target_tempo(active)
			var progression: Array = harmony.song.progression
			var octave := part_octave(by_id[sid], role)
			# The bass asks every bar, since its tempo may be moving; the others every fourth, in case the song is being edited.
			var at := _placed(harmony, role, [sid, harmony.id, sound, bar if role == "bass" else bar / 4], sound, func(): return NoteRanges.part_line(role, t, t.pattern, progression, key, octave, step_sec, bar, bar))
			var heard := (written if role == "bass" else fold_into_range(role, written)) + 12 * int(at.up)
			var e := {"role": role, "id": sid, "notes": [NoteRanges.note_in_range(at.range, heard, float(ev.g) * 0.95 * step_sec) if role == "bass" else heard], "vel": float(ev.v), "gate": float(ev.g)}
			if at.up != 0:
				e.lift = at.up
			if at.trim != 0.0:
				e.trim = at.trim
			var o := part_octave(by_id[sid], role) + int(ev.get("o", 0))
			var low := NoteRanges.bend_floor(at.range) if role == "bass" and not at.range.is_empty() else 0
			var pts := _note_moves(harmony, role, ev, e.notes[0], bar * 16 + step, reach, low, int(at.range.get("high", BEND_TOP)), func(x): return chord_tone(key, chord_deg, d + x, o) - written)
			if not pts.is_empty():
				e.bends = [{"note": e.notes[0], "pts": pts}]
			if float(ev.get("vib", 0.0)) > 0.0 and e.notes[0] >= low and reach > 0:
				e.vib = float(ev.vib)
			events.append(e)
	var late := swing_of(active) if step % 2 else 0.0
	if late > 0.0:
		for e in events:
			e.late = late
	return events


## Which song sets key, chords and phrase position. Switches only on bar lines,
## and only when another song leads by `hysteresis`.
class Harmony:
	var hysteresis := 0.08
	var phrase_bars := 1
	var id = null
	var song: Dictionary = {}
	var lines := {} # where each part's line sits, {part: {of, range, up, trim}}: decided again when anything in `of` changes (_placed)
	var last := {} # the last note each part played, {part: {pitch, at, end}} in 16ths: where a slide starts (_note_moves)
	var parts := {} # which song each part is playing, {part: {id, phrase, from}}: kept until its phrase ends (part_source)

	func update(active: Array, bar: int) -> bool:
		if active.is_empty():
			return false
		var top = active[0]
		for a in active:
			if a.w > top.w:
				top = a
		var cur = null
		for a in active:
			if a.id == id:
				cur = a
		if id == null:
			_choose(top)
			return true
		if bar % phrase_bars != 0:
			return false
		if cur == null or (top.id != id and top.w > cur.w + hysteresis):
			_choose(top)
			return true
		song = cur.song
		return false

	func _choose(a) -> void:
		id = a.id
		song = a.song

	## This bar's chord: a degree (int) or a borrowed chord ({d, m}).
	func chord_degree(bar: int) -> Variant:
		var p: Array = song.progression
		var c = p[bar % p.size()]
		return c if typeof(c) == TYPE_DICTIONARY else int(c)

	## This bar's chord as notes, led smoothly from the chord before it. The keys and the pad play these.
	func chord_voices(bar: int, octave: int, size: int) -> Array:
		return BeaconMixer.voiced_chord(song.key, song.progression, bar, octave, size)
