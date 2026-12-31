class_name KitSounds
extends RefCounted
## SynthKit-native song sounds (web/src/kitsounds.js, line for line): the
## presets a song's parts choose from, and how a song's small "tune" offsets
## move the loaded preset. Songs store
## track.kit = {preset, tune: {bright, space, grit, width}} (and song.pad.kit);
## BeaconPlayer loads that SynthKit preset and applies kit_params() on top.
## Songs without a kit (planted or shared before kits) play the part's base
## preset through ParamMap as before. What there is to choose from is
## data/kit_catalog.json (web/tools/design_presets.mjs writes it and the
## website's copy): SynthKit factory presets, and presets designed from the
## reference songs (data/beacon_presets.json), in families of one kind of
## sound. tests/kit_sound_check.gd keeps this identical to the website.

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
const KIT_INSTRUMENT := {"drums": "Pulsar", "bass": "Undertow", "keys": "Prism", "lead": "Prism", "pluck": "Driftwood", "texture": "Tangle", "pad": "Prism"}
const KIT_PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]
const TUNES := ["bright", "space", "grit", "width"]
const TUNE_MAX := 0.4
## Families a part leans towards, against 1 for the others (kitsounds.js FAMILY_LEAN).
const FAMILY_LEAN := {"pad": {"Warm Pad": 9.0}}
## Sounds new songs no longer choose (kitsounds.js RETIRED); songs that already name one play as they did.
const RETIRED := {"pad": ["Glimmer Choir", "Quay Choir", "Lilac Veil", "Sway Bloom", "Silver Veil", "Rain Strings", "Scale Bloom"]}
## Sounds a new song plays another of the same family instead of (kitsounds.js STAND_INS says why).
const STAND_INS := {"Amber Hum": "Slate Hum"}
const CATALOG_PATH := "res://data/kit_catalog.json"
const PRESETS_PATH := "res://data/beacon_presets.json"
## part -> [[name, family, energy, trim dB, "factory" | "beacon"]], and for sounds
## added later the synth that plays it and the date it was added
static var CATALOG: Dictionary = _load_json(CATALOG_PATH)
## part -> [[name, energy]]
static var KIT_SOUNDS: Dictionary = _sounds()
## part -> [{family, sounds: [[name, energy]]}], in catalog order
static var KIT_FAMILIES: Dictionary = _families()
## preset name -> level trim (dB) to its part's base preset's loudness
static var KIT_TRIM: Dictionary = _trims()
## preset name -> its synth, for the presets that don't play on their part's usual one
static var OTHER_SYNTH: Dictionary = _other_synths()
## Families added after the first set, per part: Remix lists them last, so saved Swap choices keep their places.
static var LATER_FAMILIES: Dictionary = _later_families()
static var _beacon: Dictionary = {}


static func _load_json(path: String) -> Dictionary:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("KitSounds: %s is missing" % path)
		return {}
	var d = JSON.parse_string(f.get_as_text())
	return d if d is Dictionary else {}


static func _sounds() -> Dictionary:
	var out := {}
	for part in KIT_PARTS:
		var list := []
		for e in CATALOG.get(part, []):
			list.append([e[0], e[2]])
		out[part] = list
	return out


static func _families() -> Dictionary:
	var out := {}
	for part in KIT_PARTS:
		var fams := []
		for e in CATALOG.get(part, []):
			var f = null
			for x in fams:
				if x.family == e[1]:
					f = x
			if f == null:
				f = {"family": e[1], "sounds": []}
				fams.append(f)
			f.sounds.append([e[0], e[2]])
		out[part] = fams
	return out


static func _trims() -> Dictionary:
	var out := {}
	for part in KIT_PARTS:
		for e in CATALOG.get(part, []):
			if float(e[3]) != 0.0:
				out[e[0]] = float(e[3])
	return out


static func _other_synths() -> Dictionary:
	var out := {}
	for part in KIT_PARTS:
		for e in CATALOG.get(part, []):
			if e.size() > 5 and e[5] != KIT_INSTRUMENT[part]:
				out[e[0]] = e[5]
	return out


static func _later_families() -> Dictionary:
	var out := {}
	for part in KIT_PARTS:
		out[part] = []
		for e in CATALOG.get(part, []):
			if e.size() > 6 and not out[part].has(e[1]):
				out[part].append(e[1])
	return out


## The synth a part plays `preset` on ("" = its base preset).
static func kit_instrument(role: String, preset: String) -> String:
	return OTHER_SYNTH.get(preset, KIT_INSTRUMENT[role])


## The presets designed for beacon music for one instrument (data/beacon_presets.json), loaded once.
static func beacon_presets(instrument: String) -> Array:
	if _beacon.is_empty():
		_beacon = _load_json(PRESETS_PATH).get("presets", {})
	return _beacon.get(instrument, [])


## The parameters kit_params reads from the loaded preset.
const KIT_READS := {
	"Prism": ["f1.cutoff", "f1.resonance", "send.space", "send.echo", "fx1.amount"],
	"Undertow": ["filter.cutoff", "filter.emphasis"],
	"Pulsar": ["chat.tone", "ohat.tone", "master.drive", "kick.tune", "kick.decay"],
	"Driftwood": ["model.brightness", "reverb.mix"],
	"Lumen": ["filter.cutoff", "filter.resonance", "reverb.mix", "chorus.mix"],
	"Tangle": [],
}


static func trim(preset: String) -> float:
	return float(KIT_TRIM.get(preset, 0.0))


static func _r4(v: float) -> float:
	return floorf(v * 10000.0 + 0.5) / 10000.0


## Octaves to move a cutoff: up to half an octave brighter, a whole octave darker.
static func _oct(t: float) -> float:
	return t * 0.5 if t > 0.0 else t


## The SynthKit settings a tune puts on a preset. `base` holds the loaded
## preset's values (synth.get_param after loading); `bright` multiplies the
## cutoffs (a section's brightness: 1 in the app).
static func kit_params(instrument: String, base: Dictionary, tune: Dictionary, bright := 1.0) -> Dictionary:
	var t := func(k: String) -> float: return clampf(float(tune.get(k, 0.0)) if tune.get(k) != null else 0.0, -1.0, 1.0)
	var b := func(id: String) -> float: return float(base.get(id, 0.0))
	var out := {}
	var add := func(id: String, v: float, lo: float, hi: float) -> void: out[id] = _r4(clampf(v, lo, hi))
	match instrument:
		"Prism":
			# Brighter stops at 3 kHz (or the preset's own cutoff, if higher): Prism's filter envelope opens it further.
			add.call("f1.cutoff", b.call("f1.cutoff") * pow(2.0, _oct(t.call("bright"))) * bright, 60.0, maxf(3000.0, b.call("f1.cutoff")))
			add.call("f1.resonance", b.call("f1.resonance") + t.call("grit") * 1.5, 0.0, maxf(3.0, b.call("f1.resonance")))
			add.call("send.space", b.call("send.space") + t.call("space") * 2.0, 0.0, 9.0)
			if b.call("send.echo") > 0.0:
				add.call("send.echo", b.call("send.echo") + t.call("space") * 1.5, 0.0, 8.0)
			add.call("fx1.amount", b.call("fx1.amount") + t.call("width") * 2.0, 0.0, 10.0)
		"Undertow":
			add.call("filter.cutoff", b.call("filter.cutoff") * pow(2.0, _oct(t.call("bright"))) * bright, 40.0, 6000.0)
			add.call("filter.emphasis", b.call("filter.emphasis") + t.call("grit") * 2.0, 0.0, maxf(8.0, b.call("filter.emphasis")))
		"Pulsar":
			add.call("chat.tone", b.call("chat.tone") + t.call("bright") * 1.5, 0.0, 9.0)
			add.call("ohat.tone", b.call("ohat.tone") + t.call("bright") * 1.5, 0.0, 9.0)
			add.call("master.drive", b.call("master.drive") + t.call("grit") * 2.0, 0.0, maxf(6.0, b.call("master.drive")))
			# The song's own kick (song_low_end.gd): the pitch it settles on (Hz), and how long it rings against
			# the preset's. Always sent, so a kick that another song tuned goes back to the preset's own.
			var kick = tune.get("kick")
			var ring = tune.get("ring")
			add.call("kick.tune", 12.0 * log(clampf(float(kick), 24.0, 96.0) / 48.0) / log(2.0) if kick is float or kick is int else b.call("kick.tune"), -12.0, 12.0)
			add.call("kick.decay", b.call("kick.decay") + (2.5 * log(clampf(float(ring), 0.25, 1.0)) / log(2.0) if ring is float or ring is int else 0.0), 0.0, 10.0)
		"Driftwood":
			add.call("model.brightness", (b.call("model.brightness") + t.call("bright") * 1.5) * sqrt(bright), 0.0, 9.0)
			add.call("reverb.mix", b.call("reverb.mix") + t.call("space") * 2.0, 0.0, 9.0)
		"Lumen":
			add.call("filter.cutoff", b.call("filter.cutoff") * pow(2.0, _oct(t.call("bright"))) * bright, 60.0, maxf(3000.0, b.call("filter.cutoff")))
			add.call("filter.resonance", b.call("filter.resonance") + t.call("grit") * 1.5, 0.0, maxf(4.0, b.call("filter.resonance")))
			add.call("reverb.mix", b.call("reverb.mix") + t.call("space") * 2.0, 0.0, 9.0)
			add.call("chorus.mix", b.call("chorus.mix") + t.call("width") * 2.0, 0.0, 10.0)
	return out


## How busy a line each bass family suits, from 0 (a held note a bar) to 1 (six
## notes a bar or more); SynthKit's own six each have their own place (as
## kitsounds.js BASS_PACE).
const BASS_PACE := {
	"Pluck": 0.9, "Rubber": 0.9, "Octave": 0.9, "Engine": 0.9, "Reed": 0.9, "Sub": 0.5, "Felt": 0.5, "Warmth": 0.5, "Tar": 0.5, "Dub": 0.2, "Breath": 0.2, "Swell": 0.2,
	"Riptide Pluck": 0.9, "Acid Tide": 0.9, "Deep Current": 0.6, "Sub Floor": 0.5, "Hollow Reed": 0.4, "Wobble Deep": 0.2,
}


## The same for the recorded basses: a plucked string takes quick lines, a bowed one held notes.
const SAMPLED_PACE := {"contrabass_pizz": 0.9, "tuba": 0.7, "bassoon": 0.5, "contrabass": 0.2}


static func _bass_suits(song: Dictionary, family: String, preset: String) -> float:
	return _suits_line(song, float(BASS_PACE.get(preset, BASS_PACE.get(family, 0.5))))


## The recorded instrument a roll of 0..1 lands on for a part, a bass leaning towards those that suit the
## song's line; one whose range the part's lines don't fit gives way to one they do, or to the synth ("").
static func pick_sampled(role: String, roll: float, song: Dictionary, ids: Array) -> String:
	var suits: Array = ids.map(func(id): return _suits_line(song, float(SAMPLED_PACE.get(id, 0.5))) if role == "bass" else 1.0)
	var lines := [] if role == "drums" else NoteRanges.part_lines(song, role)
	var fits: Array = ids.map(func(id): return NoteRanges.lines_fit(role, lines, NoteRanges.sampled(id)))
	var i := _weighted(roll, suits)
	if fits[i]:
		return ids[i]
	if not fits.has(true):
		return ""
	return ids[_weighted(roll, range(ids.size()).map(func(k): return suits[k] if fits[k] else 0.0))]


## How well a sound that suits lines as busy as `centre` suits a song's bass line: 3 at best, never less than 0.5.
static func _suits_line(song: Dictionary, centre: float) -> float:
	var bass: Dictionary = song.tracks.bass
	var bars: Array = bass.pattern + (bass.patternB if bass.get("patternB") != null else [])
	var n := 0
	for b in bars:
		n += b.filter(func(x): return x != null).size()
	var pace := minf(1.0, float(n) / bars.size() / 6.0)
	return 0.5 + 2.5 * maxf(0.0, 1.0 - absf(pace - centre) / 0.5)


## Which of `weights` a roll of 0..1 lands on.
static func _weighted(roll: float, weights: Array) -> int:
	var total := 0.0
	for w in weights:
		total += w
	var x := roll * total
	var i := 0
	while i < weights.size() - 1 and x >= weights[i]:
		x -= weights[i]
		i += 1
	return i


## Chooses a SynthKit sound for each part (as kitsounds.js chooseKits), from
## the generator `g` seeded with seed + "|kit", so the notes don't change, and
## from the song's sound set (SoundSets) if it has one: first a family that suits
## the song's energy (weighted by the square root of its size), then one of its
## presets that suits it. The bass leans towards sounds that suit its line, and a
## sound whose range the part's lines don't fit (note_ranges.gd) gives way to one
## they do: from the set at that energy, else at any, else from outside the set
## (never one that holds like a pad).
static func choose_kits(g: SongGen, song: Dictionary, chosen := {}) -> void:
	var e := float(song.get("energy", 0.5))
	for role in KIT_PARTS:
		var retired: Array = RETIRED.get(role, [])
		var any := []
		for f in KIT_FAMILIES[role]:
			var whole: bool = chosen.is_empty() or chosen[role].has(f.family)
			var sounds: Array = f.sounds.filter(func(s): return (whole or chosen[role].has(s[0])) and not retired.has(s[0]))
			if not sounds.is_empty():
				any.append({"family": f.family, "sounds": sounds})
		var fams := _near(any, e)
		if fams.is_empty():
			fams = any
		var rolls := [g.r(), g.r()]
		var preset := _draw(fams, _suit(song, role, fams), rolls)
		if role != "drums":
			var lines := NoteRanges.part_lines(song, role)
			if not NoteRanges.lines_fit(role, lines, preset):
				for turn in (2 if chosen.is_empty() else 3):
					var list: Array = [fams, any][turn] if turn < 2 else _near(KIT_FAMILIES[role], e)
					var suits := _suit(song, role, list)
					var found := false
					for i in list.size():
						for j in list[i].sounds.size():
							var n: String = list[i].sounds[j][0]
							if NoteRanges.lines_fit(role, lines, n) and not retired.has(n) and not (turn == 2 and SoundSets.holds(role, n)):
								found = true
							else:
								suits[i][j] = 0.0
					if found:
						preset = _draw(list, suits, rolls)
						break
		var tune := {}
		for k in TUNES:
			tune[k] = SongGen.rnd(g.rng_range(-TUNE_MAX, TUNE_MAX), 2)
		var kit := {"preset": STAND_INS.get(preset, preset), "tune": tune}
		if role == "drums" and song.get("family", "") == "ambient":
			tune.bright = minf(tune.bright, -0.3)
		if role == "pad":
			var pad: Dictionary = song.get("pad", {}) if typeof(song.get("pad")) == TYPE_DICTIONARY else {}
			pad["kit"] = kit
			song["pad"] = pad
		elif song.tracks.has(role):
			song.tracks[role]["kit"] = kit


## The families with sounds that suit an energy, and only those sounds.
static func _near(list: Array, e: float) -> Array:
	var out := []
	for f in list:
		var sounds: Array = f.sounds.filter(func(s): return absf(float(s[1]) - e) <= 0.3)
		if not sounds.is_empty():
			out.append({"family": f.family, "sounds": sounds})
	return out


## How much a part leans towards each sound of each family.
static func _suit(song: Dictionary, role: String, list: Array) -> Array:
	return list.map(func(f): return f.sounds.map(func(x): return _bass_suits(song, f.family, x[0]) if role == "bass" else float(FAMILY_LEAN.get(role, {}).get(f.family, 1.0))))


## The sound two rolls of 0..1 land on: a family, then one of its sounds, by `suits` (a weight per sound).
static func _draw(fams: Array, suits: Array, rolls: Array) -> String:
	var weights := []
	for i in fams.size():
		var sum := 0.0
		for w in suits[i]:
			sum += w
		weights.append(sqrt(float(fams[i].sounds.size())) * sum / fams[i].sounds.size())
	var fi := _weighted(rolls[0], weights)
	return fams[fi].sounds[_weighted(rolls[1], suits[fi])][0]


## True when `preset` is one of the part's SynthKit sounds.
static func has_sound(role: String, preset: String) -> bool:
	for s in KIT_SOUNDS.get(role, []):
		if s[0] == preset:
			return true
	return false
