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
	var beats := _num(e.get("time"), f.echo, 0.25, 2.0)
	var time := 0
	for i in ECHO_BEATS.size():
		if absf(ECHO_BEATS[i] - beats) < absf(ECHO_BEATS[time] - beats):
			time = i
	return {
		"duck": _num(x.get("duck"), f.duck, 0.0, 12.0),
		"reverb_time": _num(r.get("time"), f.reverb, 0.3, 10.0), "reverb_amount": _num(r.get("amount"), 1.0, 0.0, 2.0),
		"echo_time": time, "feedback": _num(e.get("feedback"), f.feedback, 0.0, 0.7), "echo_amount": _num(e.get("amount"), 1.0, 0.0, 2.0),
	}


## SynthKit's mix settings for a blend (see mixFx in web/src/mixfx.js).
static func settings(active: Array, mix: Dictionary, sampled := {}, effects := true, pumping := true, quality := 0) -> Dictionary:
	var out := MASTER.duplicate()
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
	var top := {}
	var best := -1.0
	for a in active:
		var f := song_fx(a.song)
		w += a.w
		duck += a.w * f.duck
		time += a.w * log(f.reverb_time)
		room += a.w * f.reverb_amount
		echo += a.w * f.echo_amount
		fb += a.w * f.feedback
		if a.w > best:
			best = a.w
			top = f
	if not w > 0.0:
		w = 1.0
		time = log(FAMILY_FX.song.reverb)
		top = song_fx({})
	out["duck.depth"] = duck / w * minf(1.0, float(_dict(mix.get("drums")).get("gain", 0.0)) / DUCK_DRUMS) if effects and pumping else 0.0
	out["reverb.time"] = exp(time / w)
	out["echo.time"] = top.echo_time
	out["echo.feedback"] = fb / w
	for i in FX_PARTS.size():
		var role: String = FX_PARTS[i]
		var p: Dictionary = PAD_SEND if role == "pad" else _dict(_dict(mix.get(role)).get("params"))
		var kind: String = role if role in ["drums", "bass"] else ("sampled" if sampled.get(role, false) else "synth")
		out["part%d.reverb" % i] = minf(1.0, _num(p.get("reverb.send"), 0.0, 0.0, 1.0) * REVERB_SEND[kind] * (room / w)) if effects else 0.0
		out["part%d.echo" % i] = minf(1.0, _num(p.get("delay.send"), 0.0, 0.0, 1.0) * ECHO_SEND[kind] * (echo / w)) if effects else 0.0
		out["part%d.duck" % i] = 1 if role in DUCKED else 0
	return out


# ---- the audio buses

var fx: RefCounted = null # JamMixFx, or null when this SynthKit build has none
var _names := {} # role (or "mix", "live") -> bus name
var _applied := {}


func _init() -> void:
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


## Sends the settings that changed.
func apply(target: Dictionary) -> void:
	if fx == null:
		return
	for id in target:
		if _applied.get(id) != target[id]:
			_applied[id] = target[id]
			fx.set_param(id, target[id])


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
