class_name BeaconMixFx
extends RefCounted
## Mix effects: the whole beacon mix through SynthKit's JamMixFx. Parts duck
## after each kick, one reverb and one tempo-synced echo are shared by every
## part, then a gentle bus compressor and a limiter. The rules and numbers are
## the website's (web/src/mixfx.js, which explains them); tests/mix_fx_check
## compares the two.
##
## An instance owns the audio buses: a mix bus that plays into Master, and one
## bus per part after it (Godot mixes buses from the last to the first). Live
## instruments (MidiKeys, SynthBridge) play on LIVE_BUS, so they go through the
## same limiter; with no beacon music playing there's no such bus and Godot
## sends them to Master.

const FX_PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]
const LIVE_INPUT := 7
const MIX_BUS := &"BeaconMix"
const LIVE_BUS := &"BeaconLive"

const MASTER := {
	"mix.bypass": 0, "out.gain": 8, "limit.on": 1, "limit.ceiling": -1.7, "limit.release": 120,
}
const GLUE := {"comp.on": 1, "comp.threshold": -18, "comp.ratio": 2, "comp.attack": 30, "comp.release": 250, "comp.makeup": 0}

const FAMILY_FX := {
	"song": {"reverb": 2.0, "echo": 0.75, "feedback": 0.3, "duck": 0.0},
	"groove": {"reverb": 1.0, "echo": 0.75, "feedback": 0.3, "duck": 3.0},
	"journey": {"reverb": 2.5, "echo": 0.75, "feedback": 0.35, "duck": 2.5},
	"ambient": {"reverb": 5.0, "echo": 1.5, "feedback": 0.35, "duck": 0.0},
}
const REVERB_SEND := {"synth": 0.25, "sampled": 0.6, "drums": 0.35, "bass": 0.0}
const ECHO_SEND := {"synth": 0.5, "sampled": 0.6, "drums": 0.0, "bass": 0.0}
const PAD_SEND := {"reverb.send": 0.4, "delay.send": 0.0}
const DUCKED := ["keys", "lead", "pluck", "texture", "pad"]
const DUCK_DRUMS := 0.04
## The parts with a compressor and warmth of their own, and the song.fx field that sets them.
const PART_COMP := {"drums": "drums", "bass": "bassComp"}
const COMP_IDS := ["threshold", "ratio", "attack", "release", "makeup", "mix"]
const ECHO_BEATS := [0.25, 0.5, 0.75, 1.0, 1.5, 2.0]


static func _num(v, d: float, lo: float, hi: float) -> float:
	return clampf(float(v), lo, hi) if (v is float or v is int) and is_finite(float(v)) else d


static func _dict(v) -> Dictionary:
	return v if v is Dictionary else {}


## One song's effects: its family's, with the song's own settings (song.fx) over them.
static func song_fx(song: Dictionary) -> Dictionary:
	var f: Dictionary = FAMILY_FX.get(str(song.get("family", "song")), FAMILY_FX.song)
	var x := _dict(song.get("fx"))
	var r := _dict(x.get("reverb"))
	var e := _dict(x.get("echo"))
	var tone := _dict(x.get("tone"))
	var beats := _num(e.get("time"), f.echo, 0.25, 2.0)
	var time := 0
	for i in ECHO_BEATS.size():
		if absf(ECHO_BEATS[i] - beats) < absf(ECHO_BEATS[time] - beats):
			time = i
	return {
		"duck": _num(x.get("duck"), f.duck, 0.0, 12.0),
		"reverb_time": _num(r.get("time"), f.reverb, 0.3, 10.0), "reverb_amount": _num(r.get("amount"), 1.0, 0.0, 2.0), "predelay": _num(r.get("predelay"), 18.0, 0.0, 100.0),
		"echo_time": time, "feedback": _num(e.get("feedback"), f.feedback, 0.0, 0.7), "echo_amount": _num(e.get("amount"), 1.0, 0.0, 2.0),
		"low": _num(tone.get("low"), 0.0, -6.0, 3.0), "high": _num(tone.get("high"), 0.0, -6.0, 3.0), "out": _num(x.get("out"), 0.0, -12.0, 6.0),
	}


## A part's own EQ for a blend, each song's by its share of the part (partEq in web/src/mixfx.js).
static func _part_eq(active: Array, by: Array, role: String, lead: float) -> Dictionary:
	var w := 0.0
	var cut := 0.0
	var mid := 0.0
	var low := 0.0
	var q := 0.0
	var at := 0.0
	var at_w := 0.0
	var low_at := 0.0
	var low_w := 0.0
	for i in active.size():
		var eq := _dict(_dict(_dict(_dict(active[i].song.get("fx")).get("parts")).get(role)).get("eq"))
		var k: float = by[i]
		var m := _num(eq.get("mid"), 0.0, -12.0, 3.0)
		var room := _num(eq.get("room"), 0.0, -12.0, 0.0)
		var l := _num(eq.get("low"), 0.0, -12.0, 3.0)
		w += k
		cut += k * log(_num(eq.get("cut"), 20.0, 20.0, 1000.0))
		mid += k * (m + lead * room)
		low += k * l
		at += k * (absf(m) + absf(room)) * log(_num(eq.get("freq"), 1000.0, 40.0, 8000.0))
		at_w += k * (absf(m) + absf(room))
		q += k * (absf(m) + absf(room)) * log(_num(eq.get("q"), 0.7, 0.3, 4.0))
		low_at += k * absf(l) * log(_num(eq.get("lowFreq"), 110.0, 40.0, 400.0))
		low_w += k * absf(l)
	if not w > 0.0:
		return {"cut": 20.0, "mid": 0.0, "low": 0.0, "freq": 1000.0, "q": 0.7, "low_freq": 110.0}
	return {"cut": exp(cut / w), "mid": mid / w, "low": low / w, "freq": exp(at / at_w) if at_w > 0.0 else 1000.0, "q": exp(q / at_w) if at_w > 0.0 else 0.7, "low_freq": exp(low_at / low_w) if low_w > 0.0 else 110.0}


## The bass's lows making way under each kick, each song's by its share of the bass
## (lowDip in web/src/mixfx.js): {amount (dB), freq (Hz), release (ms)}.
static func _low_dip(active: Array, by: Array, mix: Dictionary) -> Dictionary:
	var w := 0.0
	var amount := 0.0
	var freq := 0.0
	var release := 0.0
	for i in active.size():
		var d := _dict(_dict(active[i].song.get("fx")).get("dip"))
		var k: float = by[i] * _num(d.get("amount"), 0.0, 0.0, 12.0)
		w += by[i]
		amount += k
		freq += k * log(_num(d.get("freq"), 120.0, 60.0, 300.0))
		release += k * log(_num(d.get("release"), 100.0, 20.0, 1000.0))
	if not amount > 0.0:
		return {"amount": 0.0, "freq": 120.0, "release": 100.0}
	return {"amount": amount / w * minf(1.0, float(_dict(mix.get("drums")).get("gain", 0.0)) / DUCK_DRUMS), "freq": exp(freq / amount), "release": exp(release / amount)}


## How much of the songs' leads plays now, against what they'd have in full (1 by about half).
static func _lead_playing(active: Array, mix: Dictionary) -> float:
	var full := 0.0
	for a in active:
		full += a.w * _num(_dict(_dict(a.song.get("tracks")).get("lead")).get("level"), 0.0, 0.0, 1.0) * SongMix.part_gain(a.song, "lead")
	var m := _dict(mix.get("lead"))
	return minf(1.0, 2.0 * float(m.get("gain", 0.0)) / full) if full > 0.0 and not m.is_empty() and not m.get("rest", false) else 0.0


## A part's own compressor and warmth for a blend: each song's style (SongMix, tables
## mix.styles) by how much of the part it plays (partComp in web/src/mixfx.js).
static func _part_comp(active: Array, mix: Dictionary, role: String, sampled: bool) -> Dictionary:
	var m := _dict(mix.get(role))
	var styles: Dictionary = SongGen.tables().mix.styles[role]
	var sum := {"under": 0.0, "ratio": 0.0, "attack": 0.0, "release": 0.0, "makeup": 0.0}
	var all := 0.0
	var styled := 0.0
	var wet := 0.0
	var drive := 0.0
	var peaks := 0.0
	for a in active:
		var level: float = a.w * _num(_dict(_dict(a.song.get("tracks")).get(role)).get("level"), 0.0, 0.0, 1.0)
		all += level
		var fx := _dict(a.song.get("fx"))
		var c := _dict(fx.get(PART_COMP[role]))
		if not styles.has(c.get("style", "")):
			continue
		var style: Dictionary = styles[c.style]
		var p := _dict(_dict(fx.get("parts")).get(role))
		var amount := level * _num(c.get("amount"), 1.0, 0.0, 1.0)
		var k := amount * float(style.mix)
		# What it would peak at with the synth or the recorded instrument that's playing.
		var peak := _num(p.get("peak"), 0.0, -40.0, 40.0)
		if sampled:
			peak = _num(p.get("sampledPeak"), peak, -40.0, 40.0) + _num(m.get("sampledTrim"), 0.0, -24.0, 24.0)
		wet += k
		drive += amount * float(style.drive)
		peaks += amount * peak
		for id in sum:
			sum[id] += k * float(style[id])
		styled += amount
	var out := {"on": 0, "threshold": -24.0, "ratio": 3.0, "attack": 20.0, "release": 120.0, "makeup": 0.0, "mix": 1.0, "drive": 0.0}
	if not styled > 0.0:
		return out
	var now := peaks / styled + 20.0 * log(maxf(float(m.get("gain", 0.0)), 1e-4)) / log(10.0)
	if wet > 0.001 * all:
		out.on = 1
		out.threshold = clampf(now - sum.under / wet, -60.0, 0.0)
		for id in ["ratio", "attack", "release", "makeup"]:
			out[id] = sum[id] / wet
		out.mix = wet / all
	out.drive = minf(1.0, drive / all / 8.0 / pow(10.0, now / 20.0))
	return out


## SynthKit's mix settings for a blend (see mixFx in web/src/mixfx.js). A song's moves
## (SongMoves) are taken at its entry's `bar`.
static func settings(active: Array, mix: Dictionary, sampled := {}, effects := true, pumping := true, quality := 0) -> Dictionary:
	var out: Dictionary = MASTER.duplicate()
	out.merge(GLUE)
	out["mix.quality"] = quality
	if not effects:
		out["comp.on"] = 0
	var w := 0.0
	var duck := 0.0
	var time := 0.0
	var room := 0.0
	var echo := 0.0
	var fb := 0.0
	var low := 0.0
	var high := 0.0
	var level := 0.0
	var top := {}
	var best := -1.0
	var moves := active.map(func(a): return SongMoves.at(a.song, float(a.get("bar", 0.0))))
	var any_moves := moves.any(func(m): return not m.is_empty())
	for i in active.size():
		var a: Dictionary = active[i]
		var all: Dictionary = moves[i].get("all", {})
		var f := song_fx(a.song)
		w += a.w
		duck += a.w * f.duck
		time += a.w * log(f.reverb_time)
		room += a.w * f.reverb_amount * float(all.get("reverb", 1.0))
		echo += a.w * f.echo_amount * float(all.get("echo", 1.0))
		fb += a.w * f.feedback
		low += a.w * (f.low + float(all.get("low", 0.0)))
		high += a.w * (f.high + float(all.get("high", 0.0)))
		level += a.w * f.out
		if a.w > best:
			best = a.w
			top = f
	if not w > 0.0:
		w = 1.0
		time = log(FAMILY_FX.song.reverb)
		top = song_fx({})
	out["duck.depth"] = duck / w * minf(1.0, float(_dict(mix.get("drums")).get("gain", 0.0)) / DUCK_DRUMS) if effects and pumping else 0.0
	out["reverb.time"] = exp(time / w)
	out["reverb.predelay"] = top.predelay # whole, from the loudest song: it can't glide
	out["echo.time"] = top.echo_time
	out["echo.feedback"] = fb / w
	out["out.gain"] += level / w # the balance and the level stay when the effects are off
	out["eq.low"] = clampf(low / w, -12.0, 3.0) if effects else 0.0
	out["eq.high"] = clampf(high / w, -12.0, 3.0) if effects else 0.0
	var lead := _lead_playing(active, mix) if effects else 0.0
	for i in FX_PARTS.size():
		var role: String = FX_PARTS[i]
		var p: Dictionary = PAD_SEND if role == "pad" else _dict(_dict(mix.get(role)).get("params"))
		var kind: String = role if role in ["drums", "bass"] else ("sampled" if sampled.get(role, false) else "synth")
		# The part's own moves, each song's by how much of the part it plays.
		var by: Array = _dict(mix.get(role)).get("sources", []).map(func(s): return float(s.share))
		if by.size() != active.size() or not by.any(func(s): return s > 0.0):
			by = active.map(func(a): return a.w)
		var own := {}
		for what in SongMoves.MOVES:
			own[what] = SongMoves.moved_by(moves, by, role, what) if any_moves and effects else SongMoves.MOVES[what][2]
		out["part%d.reverb" % i] = minf(1.0, _num(p.get("reverb.send"), 0.0, 0.0, 1.0) * REVERB_SEND[kind] * (room / w) * own.reverb) if effects else 0.0
		out["part%d.echo" % i] = minf(1.0, _num(p.get("delay.send"), 0.0, 0.0, 1.0) * ECHO_SEND[kind] * (echo / w) * own.echo) if effects else 0.0
		var eq := _part_eq(active if effects else [], by, role, lead)
		out["part%d.eq_low_cut" % i] = maxf(eq.cut, own.cut)
		out["part%d.eq_mid_freq" % i] = eq.freq
		out["part%d.eq_mid_q" % i] = eq.q
		out["part%d.eq_mid" % i] = clampf(eq.mid + own.mid, -12.0, 3.0)
		out["part%d.eq_low_freq" % i] = eq.low_freq
		out["part%d.eq_low" % i] = clampf(eq.low + own.low, -12.0, 3.0)
		out["part%d.eq_high" % i] = own.high
		if role == "bass":
			var dip := _low_dip(active if effects else [], by, mix)
			out["part%d.low_duck" % i] = dip.amount
			out["part%d.low_duck_freq" % i] = dip.freq
			out["part%d.low_duck_release" % i] = dip.release
		out["part%d.duck" % i] = 1 if role in DUCKED else 0
		if not PART_COMP.has(role):
			continue
		var c := _part_comp(active if effects else [], mix, role, sampled.get(role, false))
		out["part%d.comp" % i] = c.on
		for id in COMP_IDS:
			out["part%d.comp_%s" % [i, id]] = c[id]
		out["part%d.drive" % i] = c.drive
	return out


# ---- the audio buses

var fx: RefCounted = null # JamMixFx, or null when this SynthKit build has none
var _names := {} # role (or "mix", "live") -> bus name
var _applied := {}
## Whether this build's mix effects have a compressor and drive per part. Older ones
## (Android's, until it's rebuilt) don't know those settings and would warn about them.
var part_comp := false
var part_eq := false # the same for each part's own EQ
var low_duck := false # and for the bass's lows making way under the kick
## How far this object's clock is ahead of the drums' (frames), as last seen: see hear().
var _ahead: Array[int] = []
var _drums: Object = null


func _init() -> void:
	if ClassDB.class_has_method("JamSynth", "get_capabilities"):
		part_comp = bool(ClassDB.class_call_static("JamSynth", "get_capabilities").get("part_comp", false))
		part_eq = bool(ClassDB.class_call_static("JamSynth", "get_capabilities").get("part_eq", false))
		low_duck = bool(ClassDB.class_call_static("JamSynth", "get_capabilities").get("low_duck", false))
	if not ClassDB.class_exists("JamMixFx"):
		return
	fx = ClassDB.instantiate("JamMixFx")
	_add("mix", MIX_BUS, &"Master", fx.master_effect())
	for i in FX_PARTS.size():
		_add(FX_PARTS[i], StringName("Beacon" + String(FX_PARTS[i]).capitalize()), _names.mix, fx.part_effect(i))
	_add("live", LIVE_BUS, _names.mix, fx.part_effect(LIVE_INPUT))


func _add(key: String, bus_name: StringName, send: StringName, effect: AudioEffect) -> void:
	AudioServer.add_bus()
	var i := AudioServer.bus_count - 1
	AudioServer.set_bus_name(i, bus_name)
	_names[key] = StringName(AudioServer.get_bus_name(i)) # Godot numbers a name that's taken
	AudioServer.set_bus_send(i, send)
	AudioServer.add_bus_effect(i, effect)


## The bus a part plays on (Master without mix effects).
func bus(role: String) -> StringName:
	return _names.get(role, &"Master")


static func _is_part_comp(id: String) -> bool:
	return id.begins_with("part") and (id.contains(".comp") or id.ends_with(".drive"))


## Sends the settings that changed.
func apply(target: Dictionary) -> void:
	if fx == null:
		return
	for id in target:
		if (not part_comp and _is_part_comp(id)) or (not part_eq and id.contains(".eq_")) or (not low_duck and id.contains(".low_duck")):
			continue
		if _applied.get(id) != target[id]:
			_applied[id] = target[id]
			fx.set_param(id, target[id])


## Compares the clocks of the drums' synth and the mix effects; called every frame. The
## audio thread moves the two on one after the other, so a look in between is a block off:
## the middle of the last few is right.
func hear(synth: JamSynth) -> void:
	if fx == null:
		return
	if synth != _drums:
		_drums = synth
		_ahead.clear()
	_ahead.append(fx.get_frame_position() - synth.get_frame_position())
	if _ahead.size() > 9:
		_ahead.pop_front()


## A kick at a frame of the drums' synth, told ahead of time as the website does, so the
## bass's lows can start to make way just before it.
func kick(synth: JamSynth, velocity: float, frame: int) -> void:
	if fx == null:
		return
	if synth != _drums or _ahead.is_empty():
		hear(synth)
	var seen := _ahead.duplicate()
	seen.sort()
	fx.kick(velocity, frame + seen[seen.size() >> 1] if frame >= 0 else -1)


## Takes the buses away again (parts first, then the mix they play into).
func free_buses() -> void:
	var keys := _names.keys()
	keys.reverse()
	for k in keys:
		var i := AudioServer.get_bus_index(_names[k])
		if i > 0:
			AudioServer.remove_bus(i)
	_names.clear()
	fx = null
