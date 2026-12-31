extends RefCounted
## Room between a new song's parts: small EQ cuts, how wide each sound is, and when its
## reverb starts. The twin of web/src/clarity.js, which explains the rules
## (tests/song_gen_check.gd keeps the two equal). Where each sound is strong comes from
## songs/gen_tables.json (mix.bands).

const CUT := {"keys": [90.0, 130.0], "pluck": [80.0, 120.0], "texture": [90.0, 140.0], "pad": [70.0, 100.0]}
const NEAR := 10.0
const TAKE := 0.5
const LEAST := 0.8
const MOST := {"keys": 3.5, "pluck": 3.0, "texture": 3.5, "pad": 2.5}
const MUD_AT := {"keys": 320.0, "pluck": 420.0, "texture": 380.0, "pad": 270.0}
const UNDER := 7.0
const ROOM_TAKE := 0.4
const ROOM_MOST := 3.0
const ROOM_AT := [1500.0, 2100.0]
const LIGHT := 0.5
const PREDELAY := {"song": [20.0, 36.0], "groove": [15.0, 27.0], "journey": [22.0, 38.0], "ambient": [24.0, 44.0]}
const LATER := 8.0
const PARTS := ["bass", "keys", "lead", "pluck", "texture", "pad"]
const BEHIND := ["keys", "pluck", "texture", "pad"]


static func _between(range_: Array, t: float) -> float:
	return range_[0] + (range_[1] - range_[0]) * t


static func _tens(x: float) -> float:
	return SongGen.js_round(x / 10.0) * 10.0


static func _track(song: Dictionary, p: String) -> Dictionary:
	if p == "pad":
		return song.pad if song.get("pad") is Dictionary else {}
	return song.tracks[p]


static func _bands_of(song: Dictionary, p: String) -> Array:
	var t := _track(song, p)
	var of: Dictionary = SongGen.tables().mix.bands[p]
	var sample := str(t.get("sample", ""))
	if sample != "" and of.has("sample:" + sample):
		return of["sample:" + sample]
	return of.get(str(t.kit.preset) if t.get("kit") is Dictionary else "", of[""])


static func _width(song: Dictionary, p: String, side: float) -> void:
	var t := _track(song, p)
	if t.get("kit") is Dictionary and t.kit.get("tune") is Dictionary:
		t.kit.tune.width = SongGen.rnd(side * absf(float(t.kit.tune.width)), 2)


static func clear_mix(g: SongGen, song: Dictionary) -> void:
	var rolls := []
	for i in 6:
		rolls.append(g.r())
	var light := LIGHT if song.family == "ambient" else 1.0
	var fx: Dictionary = song.fx
	var mud := {}
	var bite := {}
	var total := 1e-9
	var top := ""
	for p in PARTS:
		var loud = SongMix.loudness_of(song, p)
		if loud == null:
			continue
		var bands := _bands_of(song, p)
		mud[p] = float(loud) + float(bands[0])
		bite[p] = float(loud) + float(bands[1])
		total += pow(10.0, mud[p] / 10.0)
		if top == "" or mud[p] > mud[top]:
			top = p
	var all := 10.0 * log(total) / log(10.0)
	for i in BEHIND.size():
		var p: String = BEHIND[i]
		if not mud.has(p) or not fx.parts.has(p):
			continue
		var eq := {}
		var roll: float = rolls[i]
		if mud.has("bass"):
			eq.cut = SongGen.js_round(_between(CUT[p], roll))
		var dip := 0.0 if p == fx.front else light * (0.5 if p == top else 1.0) * clampf(TAKE * (mud[p] - (all - NEAR)), 0.0, MOST[p])
		var room := light * clampf(ROOM_TAKE * (bite[p] - (bite.lead - UNDER)), 0.0, ROOM_MOST) if bite.has("lead") and p != fx.front else 0.0
		if dip < LEAST * light:
			dip = 0.0
		if room < LEAST * light:
			room = 0.0
		if dip > 0.0 and room > 0.0:
			eq.lowFreq = minf(400.0, _tens(MUD_AT[p] * (0.9 + 0.2 * roll)))
			eq.low = SongGen.rnd(-dip, 1)
			dip = 0.0
		if dip > 0.0:
			eq.freq = _tens(MUD_AT[p] * (0.9 + 0.2 * roll))
			eq.mid = SongGen.rnd(-dip, 1)
		elif room > 0.0:
			eq.freq = _tens(_between(ROOM_AT, roll))
			eq.room = SongGen.rnd(-room, 1)
		if not eq.is_empty():
			fx.parts[p].eq = eq

	# The lead near the middle, the held sounds to the sides.
	_width(song, "lead", -1.0)
	_width(song, "texture", 1.0)
	_width(song, "pad", 1.0)

	var lead: Dictionary = song.tracks.lead
	var bars: Array = lead.pattern + (lead.patternB if lead.get("patternB") != null else [])
	var notes: int = bars.reduce(func(n, b): return n + b.filter(func(e): return e != null).size(), 0)
	var busy := float(lead.level) > 0.0 and float(notes) / bars.size() >= 4.0
	fx.reverb.predelay = SongGen.js_round(_between(PREDELAY.get(song.family, PREDELAY.song), rolls[4]) + (LATER if busy and float(lead.params["reverb.send"]) >= 0.3 else 0.0))
