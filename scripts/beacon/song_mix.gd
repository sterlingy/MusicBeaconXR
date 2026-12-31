class_name SongMix
extends RefCounted
## Each song's own mix, chosen when the song is made and stored in it (song.fx):
## levels, compression, room, echo, pumping and tone. web/src/songmix.js, line for
## line; the rules are explained there and come from songs/gen_tables.json
## (web/tools/export_songs.mjs writes it). BeaconMixFx plays it.
## tests/song_gen_check.gd keeps the songs identical to the website's.

const PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]
const TUNED := ["lead", "pluck", "keys", "texture", "pad"]
const PAD_MOODS := ["Drift", "Glow", "Tide"]
## The pad's share of the mix.
const PAD_MIX := 0.379


## How much pad a song wants: calm, low-energy songs lean on it.
static func pad_level(song: Dictionary) -> float:
	var energy := float(song.get("energy", 0.5))
	var mood_k := 1.0 if song.get("mood", "") in PAD_MOODS else 0.6
	# A remixed song may carry its own pad level (Remix's pad slider).
	return clampf(0.75 - energy * 0.6, 0.12, 0.7) * mood_k * PAD_MIX * float(song.get("padLevel", 1.0))


static func _part_db(song: Dictionary, role: String, key: String) -> float:
	var fx = song.get("fx")
	var parts = fx.get("parts") if fx is Dictionary else null
	var p = parts.get(role) if parts is Dictionary else null
	var v = p.get(key) if p is Dictionary else null
	return clampf(float(v), -24.0, 24.0) if (v is float or v is int) and is_finite(float(v)) else 0.0


## The gain a song's mix gives a part (1 without one).
static func part_gain(song: Dictionary, role: String) -> float:
	return pow(10.0, _part_db(song, role, "trim") / 20.0)


## What a part's recorded instrument needs on top, in dB, to be as loud as the synth it stands in for.
static func sampled_trim(song: Dictionary, role: String) -> float:
	return _part_db(song, role, "sampled")


static func _db(x: float) -> float:
	return 10.0 * (log(maxf(x, 1e-9)) / log(10.0))


static func _sq(p) -> float:
	var s := 0.0
	for v in (p if p is Array else []):
		s += float(v) * float(v)
	return s


## A pattern's note energy per second.
static func _energy(role: String, p: Variant, bpm: float) -> float:
	var step := 15.0 / bpm
	if role == "drums":
		return (_sq(p.get("kick")) + _sq(p.get("snare")) + _sq(p.get("clap"))) / (16.0 * step)
	var tail := 1.0 if role == "lead" else 0.3
	var e := 0.0
	for bar in p:
		for s in (bar if bar is Array else []):
			if s != null:
				e += float(s.v) * float(s.v) * minf(float(s.g) * step, tail)
	return e / (p.size() * 16.0 * step)


## A part's note energy over the sections it plays in, in dB (null when it never plays).
static func density(song: Dictionary, role: String) -> Variant:
	var e := 0.0
	var bars := 0.0
	var a := 1.0
	var b := 1.0
	if role != "pad":
		var t: Dictionary = song.tracks[role]
		a = _energy(role, t.pattern, float(song.bpm))
		b = _energy(role, t.patternB, float(song.bpm)) if t.get("patternB") != null else a
	for f in song.form:
		var on := float(f.get("pad", 1.0)) if role == "pad" else float(f.get("layers", {}).get(role, 0.0))
		if not on > 0.0:
			continue
		e += float(f.bars) * on * on * (b if f.section == "chorus" else a)
		bars += float(f.bars)
	return _db(e / bars) if bars > 0.0 else null


static func _sound_of(role: String, id: String) -> Array:
	var of: Dictionary = SongGen.tables().mix.levels[role]
	return of.get(id, of[""])


## About how loud a part plays in a song with a mix (LUFS, before the master), over the sections it's in; null when it never plays.
static func loudness_of(song: Dictionary, role: String) -> Variant:
	var level := pad_level(song) if role == "pad" else float(song.tracks[role].level)
	var d = density(song, role) if level > 0.0 else null
	if d == null:
		return null
	return 2.0 * _db(level) + float(_sound_of(role, _preset(_track(song, role)))[0]) + float(SongGen.tables().mix.density[role]) * float(d) + _part_db(song, role, "trim")


static func _track(song: Dictionary, role: String) -> Dictionary:
	if role == "pad":
		return song.pad if song.get("pad") is Dictionary else {}
	return song.tracks[role]


static func _preset(t: Dictionary) -> String:
	return str(t.kit.get("preset", "")) if t.get("kit") is Dictionary else ""


static func _lean(x: float, warm: float, by := 0.35) -> float:
	return clampf(0.5 + by * warm + (x - 0.5) * 0.7, 0.0, 1.0)


## The song's mix (song.fx). `g` is the song's "|mix" stream and `chosen` its sound set.
static func choose_mix(g: SongGen, song: Dictionary, chosen: Dictionary) -> Dictionary:
	var m: Dictionary = SongGen.tables().mix
	var rules: Dictionary = m.rules.get(song.family, m.rules.song)
	var want: Dictionary = m.targets.get(song.family, m.targets.song)
	var warm := float(chosen.get("warmth", 0.0))
	# Every roll is drawn whether it's used or not, so changing one rule leaves the rest of each song's mix alone.
	var roll := []
	for i in 9:
		roll.append(g.r())
	var heavy: bool = roll[0] < float(rules.heavy)
	var pumps: bool = roll[1] < float(rules.pump) * (1.0 - 0.3 * warm)

	# Where each part is now, as the synth plays it.
	var now := {}
	var peak := {}
	for role in PARTS:
		var level := pad_level(song) if role == "pad" else float(song.tracks[role].level)
		var d = density(song, role) if level > 0.0 else null
		if d == null:
			continue
		var s := _sound_of(role, _preset(_track(song, role)))
		now[role] = 2.0 * _db(level) + float(s[0]) + float(m.density[role]) * float(d)
		peak[role] = 2.0 * _db(level) + float(s[1])
	var aim := func(role: String, to: float) -> float:
		return now[role] + minf(clampf((1.0 - float(m.keep)) * (to - now[role]), -float(m.maxTrim), float(m.maxTrim)), float(m.peaks[role]) - peak[role])
	var front := ""
	for role in ["lead", "pluck", "keys", "texture", "pad"]:
		if front == "" and now.has(role):
			front = role
	if front == "pluck" and now.has("keys") and aim.call("pluck", float(want.front)) < float(want["keys"]):
		front = "keys"
	var goal := {}
	for role in PARTS:
		if now.has(role):
			goal[role] = aim.call(role, float(want.front if role == front else want[role]))
	for role in TUNED:
		if goal.has(role) and role != front:
			goal[role] = minf(goal[role], goal[front] - float(m.clear))
	if heavy and goal.has("bass"):
		goal.bass += float(m.heavy)

	var parts := {}
	var total := 0.0
	for role in PARTS:
		if not goal.has(role):
			continue
		var t := _track(song, role)
		var synth := _sound_of(role, _preset(t))
		var p := {"trim": SongGen.rnd(goal[role] - now[role], 1)}
		var rec := _sound_of(role, "sample:" + str(t.sample)) if t.get("sample") else []
		if not rec.is_empty():
			p["sampled"] = SongGen.rnd(float(synth[0]) - float(rec[0]), 1) # the recorded sound, brought to the synth's loudness
		if role == "drums" or role == "bass":
			p["peak"] = float(synth[1])
			if not rec.is_empty():
				p["sampledPeak"] = float(rec[1])
		parts[role] = p
		total += pow(10.0, goal[role] / 10.0)

	var room_lo := log(float(rules.room[0]))
	var room_hi := log(float(rules.room[1]))
	var fx := {
		"front": front, "bass": "heavy" if heavy and goal.has("bass") else "normal",
		"out": SongGen.rnd(clampf(float(want.total) - _db(total), -float(m.maxOut), float(m.maxOut)), 1),
		"duck": SongGen.rnd(float(rules.duck[0]) + (float(rules.duck[1]) - float(rules.duck[0])) * roll[2], 1) if pumps else 0.0,
		"reverb": {"time": SongGen.rnd(exp(room_lo + (room_hi - room_lo) * _lean(roll[3], warm)), 2), "amount": SongGen.rnd(0.8 + 0.4 * _lean(roll[4], warm), 2)},
		"echo": {"amount": 0.0 if roll[5] < float(rules.dry) else SongGen.rnd(0.8 + 0.4 * _lean(roll[6], warm, 0.2), 2)},
		"tone": {"low": SongGen.rnd(float(m.tone.low) * (2.0 * _lean(roll[7], warm, 0.2) - 1.0), 1), "high": SongGen.rnd(-float(m.tone.high) * _lean(roll[8], warm), 1)},
		"parts": parts,
	}
	# Tight, dry sets get denser drums; warm, dark ones a warmer bass.
	if goal.has("drums") and rules.drums != "":
		fx["drums"] = {"style": rules.drums, "amount": SongGen.rnd(clampf(0.85 - 0.15 * warm, 0.0, 1.0), 2)}
	if goal.has("bass") and rules.bass != "":
		fx["bassComp"] = {"style": rules.bass, "amount": SongGen.rnd(clampf(0.85 + 0.15 * warm, 0.0, 1.0), 2)}
	return fx
