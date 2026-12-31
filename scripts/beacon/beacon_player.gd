class_name BeaconPlayer
extends Node
## Plays the beacon blend on the SynthKit instruments: one InstrumentRig per
## part, scheduled from the shared Transport clock. Same songs, weights and
## blending rules as the browser playfield (web/), so songs made there play here.
##
##   var p := BeaconPlayer.new()
##   p.field = BeaconField.make_grid()
##   add_child(p)
##   p.load_songs("res://songs/grid.json")
##   p.set_position(Vector2(-38, 27))
##   Transport.start()

signal harmony_changed(info: Dictionary)
## A note was scheduled (it sounds a moment later, at the clock's look-ahead).
signal note_played(role: String, beacon_id: String)

## Keys, lead and pad play on Prism (SynthKit's deep, mobile-sized engine).
const INSTRUMENT := {"drums": "Pulsar", "bass": "Undertow", "keys": "Prism", "lead": "Prism", "pluck": "Driftwood", "texture": "Tangle", "pad": "Prism"}
const BASE_PRESET := {"drums": "Classic Eight", "bass": "Deep Current", "keys": "Prism Keys", "lead": "Comet Tail", "pluck": "Nylon Pluck", "texture": "Drone Garden", "pad": "Aurora Pad"}
## Every part the player plays: the song parts, plus a pad that holds the harmony's chords.
const PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]
## Moods that lean on a pad (others get less of it).
const DRUM_NOTE := {"kick": 36, "snare": 38, "clap": 39, "hat": 42, "open": 46}
## The songs' part levels are mixed for SynthKit (web/src/song.js MIX). This
## boosts the whole mix, and SongMix.PAD_MIX is the pad's share of it; the mix effects
## set the final loudness and stop peaks (BeaconMixFx).
## Same values in web/src/kit/kitplayer.js.
const KIT_GAIN_DB := 7.5

var field: BeaconField = BeaconField.make_grid()
var songs := {} # beacon id -> song
## Makes the song for a beacon id that has none loaded (the local grid:
## func(id) -> song, see SongGen). Songs are made as beacons come near.
var song_source := Callable()
## An extra layer crossfaded with the field (the user's own beacons on the
## globe, see BeaconDrafts): func(pos) -> {globe_share, entries: [{id, w, d,
## beacon, song}]}, or {} for none. Same as the website's engine.layer.
var layer := Callable()
## What `layer` returned last (the globe scene reads it for the status line).
var layer_info := {}
## Replaying a walk (BeaconWalks): the blend for this moment, [{id, w, d, beacon, song}],
## used instead of the field's. Empty when not replaying.
var replay: Array = []
var pos := Vector2.ZERO
var active_count := 3
var sharpness := 1.5
var harmony := BeaconMixer.Harmony.new()
var active: Array = []
var mix: Dictionary = {}
var rigs := {} # role -> InstrumentRig
var played := {} # role -> notes played (for tests and meters)
## Live level meters, role -> 0..1 (a dB scale, fast rise, slow fall): what each
## part actually sounds like right now, for the readout's bars.
var meters := {}

var _applied := {} # role -> {synth param id: value}
var _param_t := 0.0
var _gain := {} # role -> smoothed linear gain
var _bends := NoteBends.new() # notes sliding or bending right now
var _bend_clock := 0.0 # seconds of music scheduled, which _bends counts in
var _bend_step := 0 # the 16th that clock is at
## Whether this SynthKit can bend one note of a chord. Older ones (Android's, until it's rebuilt) play the notes plain.
var _can_bend := false
## Whether it can put Driftwood's strings in tune; and the parts whose song wants that.
var _can_tune := false
var _kit_in_tune := {}
var bent := 0 # bends sent (for tests)
var _pad_notes: Array = [] # the chord the pad is holding
var _awake := {} # role -> Prism part awake (out.gain 1) or asleep (0)
## SynthKit sounds (KitSounds): the preset each part has loaded ("" = its base
## preset, played through ParamMap), the values a tune moves, and its tune.
var kit_loaded := {}
var _kit_base := {}
var _kit_tune := {}
var _swapping := {} # role -> true: silent for a tick before its synth changes (a swap cuts ringing notes, which would click)
var _presets := {} # instrument -> {preset name: preset}
## Sampled instruments: the pack this device carries, and per part a Sampler rig
## (made when a song first asks for one) that plays instead of the synth once
## the program the blend wants has loaded.
var samples: SampleBank = null
var sample_rigs := {} # role -> InstrumentRig (Sampler)
var _bass_trim := 0.0 # dB that keeps a bass line moved up an octave as loud (BeaconMixer.step_events)
var _sample_live := {} # role -> program id loaded in that rig
var _sample_want := {} # role -> program id the blend wants ("" = synth)
var _sample_level := {} # role -> dB matching the program to the synth (program.json level)
var _use_sampler := {} # role -> true while notes go to the Sampler
var muted := {} # role -> true: silenced by the mix panel's M
var soloed := {} # role -> true: when any part is soloed, only soloed parts play


## What this device can carry (sample tier, synth quality), adapted while playing.
var quality: AudioQuality = null
## Orchestral samples on (the songs' sampled instruments) or off (every part
## plays its own synth). Remembered (FieldPrefs "samples").
var samples_on := true
## The whole mix's effects (BeaconMixFx), and the listener's switches for them:
## all of them (reverb, echo, pumping, glue; the limiter stays on), or only the
## pumping. Remembered (FieldPrefs "effects", "pumping").
var mix_fx: BeaconMixFx = null
var effects_on := true
var pumping_on := true
## Remix (scripts/beacon/remix.gd): the listener's own settings over whatever
## plays. Off, everything plays as written. Remembered (FieldPrefs "remix").
var remix := Remix.defaults()
var _remix_cache := {} # beacon id -> {src (the song), sig, song (remixed)}
var _held: Array = [] # Hold: the blend frozen (its own, unremixed songs)
## Sent when the Remix settings change (the song panel and the Remix window listen).
signal remix_changed


func _ready() -> void:
	add_to_group("beacon_player")
	if quality == null:
		quality = AudioQuality.new()
	mix_fx = BeaconMixFx.new()
	var can: Dictionary = ClassDB.class_call_static("JamSynth", "get_capabilities") if ClassDB.class_has_method("JamSynth", "get_capabilities") else {}
	_can_bend = ClassDB.class_has_method("JamSynth", "note_bend") and bool(can.get("note_bend", false))
	_can_tune = bool(can.get("string_tune", false))
	effects_on = bool(FieldPrefs.get_value("effects", true))
	pumping_on = bool(FieldPrefs.get_value("pumping", true))
	for role in PARTS:
		var rig := InstrumentRig.new()
		rig.name = role.capitalize()
		rig.instrument = INSTRUMENT[role]
		rig.local_input = false
		add_child(rig)
		rig.sequencer.enabled = false # the beacon blend plays these, not their own sequencers
		rig.player.bus = mix_fx.bus(role)
		if role == "drums" and mix_fx.fx:
			mix_fx.fx.watch_kick(rig.synth, DRUM_NOTE.kick)
		var base := _preset(INSTRUMENT[role], BASE_PRESET[role])
		if not base.is_empty():
			rig.load_preset(base)
		kit_loaded[role] = ""
		rig.set_volume_db(-80.0)
		_awake[role] = true
		rigs[role] = rig
		_applied[role] = {}
		_gain[role] = 0.0
		played[role] = 0
	# Beacon music is for listening: no metronome click and no count-in unless
	# someone turns the click on (the field's "Click" button, or M).
	Transport.metronome_on = false
	Transport.count_in_bars = 0
	if ClassDB.class_has_method("JamSynth", "sampler_begin"):
		samples = SampleBank.new(quality.tier)
	samples_on = bool(FieldPrefs.get_value("samples", true))
	remix = Remix.normalize(FieldPrefs.get_value("remix", {}))
	remix.hold = false # Hold is for the moment, not between launches
	_apply_quality()
	Transport.register(self)
	_refresh()


func _exit_tree() -> void:
	Transport.unregister(self)
	if mix_fx:
		mix_fx.free_buses()


## Loads a song pack ({field, songs: {id: song}}) as exported by web/tools/export_songs.mjs.
func load_songs(path: String) -> int:
	var data = JSON.parse_string(FileAccess.get_file_as_string(path))
	if typeof(data) != TYPE_DICTIONARY or not data.has("songs"):
		push_error("BeaconPlayer: no song pack at %s" % path)
		return 0
	songs.clear()
	for id in data.songs:
		if BeaconMixer.validate(data.songs[id]).is_empty():
			songs[id] = data.songs[id]
	_refresh()
	return songs.size()


## Replaces one beacon's song (e.g. a contributed one).
func set_song(id: String, song: Dictionary) -> bool:
	if not BeaconMixer.validate(song).is_empty():
		return false
	songs[id] = song
	_refresh()
	return true


## The song for beacon `id`, made by song_source if it isn't loaded yet.
func song_for(id: String) -> Dictionary:
	if not songs.has(id) and song_source.is_valid():
		songs[id] = song_source.call(id)
	return songs.get(id, {})


## Moves to another field (a local grid re-centered as someone travels). The
## music carries on: beacons both fields share keep their songs.
func set_field(f: BeaconField) -> void:
	field = f
	if songs.size() > 600 and song_source.is_valid():
		songs.clear() # made again on demand
	_refresh()


func set_position(p: Vector2) -> void:
	pos = field.clamp_pos(p)
	_refresh()


func _refresh() -> void:
	if not replay.is_empty():
		active = replay
		mix = BeaconMixer.blend(active)
		var rpad := 0.0
		for a in active:
			rpad += a.w * pad_level(a.song)
		mix["pad"] = {"gain": rpad, "params": {}, "sources": []}
		if harmony.id == null:
			harmony.update(active, 0)
		return
	if songs.is_empty() and not song_source.is_valid() and not layer.is_valid():
		return
	active = []
	if not _held.is_empty():
		# Hold: the blend stays as it was when Hold went on, wherever you walk.
		for a in _held:
			active.append(a.duplicate())
	else:
		for n in field.weigh(pos, active_count, sharpness):
			if not song_for(n.id).is_empty():
				active.append({"id": n.id, "w": n.w, "d": n.d, "beacon": n.beacon, "song": songs[n.id]})
		layer_info = layer.call(pos) if layer.is_valid() else {}
		if not layer_info.is_empty():
			var share := float(layer_info.globe_share)
			var both := []
			if share > 0.0:
				for a in active:
					a.w *= share
					both.append(a)
			both.append_array(layer_info.entries)
			# Loudest first, so readouts that show three show the ones you hear.
			both.sort_custom(func(x, y): return x.w > y.w)
			active = both
	# Remix on: every song you hear goes through your settings (cached per song and settings).
	if remix.on and not Remix.is_neutral(remix):
		var sig := Remix.signature(remix)
		for a in active:
			a["original"] = a.song
			a.song = _remixed(String(a.id), a.song, sig)
	mix = BeaconMixer.blend(active)
	var pad := 0.0
	for a in active:
		pad += a.w * pad_level(a.song)
	mix["pad"] = {"gain": pad, "params": {}, "sources": []}
	if harmony.id == null and not active.is_empty():
		harmony.update(active, 0)


# ---- Remix

## New Remix settings (remembered); Hold freezes or frees the blend.
func set_remix(settings: Dictionary) -> void:
	var s := Remix.normalize(settings)
	if s.hold and _held.is_empty():
		for a in active:
			var h: Dictionary = a.duplicate()
			h.song = a.get("original", a.song)
			h.erase("original")
			_held.append(h)
	if not s.hold:
		_held = []
	remix = s
	var keep := s.duplicate(true)
	keep.hold = false
	FieldPrefs.set_value("remix", keep)
	_refresh()
	# The song setting the key changes at once too (not at the next bar line).
	for a in active:
		if a.id == harmony.id:
			harmony.song = a.song
	remix_changed.emit()


func _remixed(id: String, song: Dictionary, sig: String) -> Dictionary:
	var c: Dictionary = _remix_cache.get(id, {})
	if not c.is_empty() and c.sig == sig and is_same(c.src, song):
		return c.song
	var out := Remix.remix_song(song, remix)
	if _remix_cache.size() > 400:
		_remix_cache.clear()
	_remix_cache[id] = {"src": song, "sig": sig, "song": out}
	return out


## "Place my version": the song you hear most, with your settings baked in ({} when nothing plays).
func remixed_top() -> Dictionary:
	var top: Dictionary = {}
	for a in active:
		if top.is_empty() or a.w > top.w:
			top = a
	if top.is_empty():
		return {}
	return Remix.bake(top.get("original", top.song), remix)


## Mute and solo, like a mixing desk: solo wins over mute.
func audible(role: String) -> bool:
	if not soloed.is_empty():
		return soloed.has(role)
	return not muted.has(role)


func set_muted(role: String, on: bool) -> void:
	if on: muted[role] = true
	else: muted.erase(role)


func set_soloed(role: String, on: bool) -> void:
	if on: soloed[role] = true
	else: soloed.erase(role)


func _process(delta: float) -> void:
	if mix.is_empty() or rigs.is_empty():
		return
	if Transport.running and quality.update(audio_load(), delta):
		_apply_quality()
	if samples:
		samples.poll()
		for role in rigs:
			if role != "texture":
				_want_sample(role, _wanted_sample(role))
	for role in rigs:
		# Smooth level changes so walking never clicks.
		var want := float(mix[role].gain) if Transport.running and audible(role) else 0.0
		_gain[role] = lerpf(_gain[role], want, minf(1.0, delta * 6.0))
		var db := linear_to_db(maxf(_gain[role], 0.0001)) + KIT_GAIN_DB
		rigs[role].set_volume_db(-80.0 if _swapping.get(role, false) else db + KitSounds.trim(kit_loaded.get(role, "")) + (_bass_trim if role == "bass" else 0.0))
		if sample_rigs.has(role):
			sample_rigs[role].set_volume_db(db + float(_sample_level.get(role, 0.0)) + _sampled_trim(role))
		# A Prism part faded out of the blend (or played by its Sampler) sleeps: no voices, no CPU.
		if _awake.has(role): # kept for every part: its next preset may be Prism's
			var awake: bool = _gain[role] > 0.0005 and not _use_sampler.get(role, false)
			if awake != _awake[role]:
				_awake[role] = awake
				if rigs[role].instrument == "Prism":
					rigs[role].synth.set_param("out.gain", 1.0 if awake else 0.0)
	_update_meters(delta)
	_param_t -= delta
	if _param_t <= 0.0:
		_param_t = 0.1
		_mark_bar()
		for role in rigs:
			_apply_params(role)
		_apply_fx()


## Where the music is, in bars: what a song's own moves are counted from.
func _mark_bar() -> void:
	var bar := Transport.current_beat() / 4.0 if Transport.running else 0.0
	for a in active:
		a["bar"] = maxf(0.0, bar)


func _apply_fx() -> void:
	mix_fx.apply(BeaconMixFx.settings(active, mix, _use_sampler, effects_on, pumping_on and audible("drums"), quality.settings().mix_quality))
	if mix_fx.fx:
		mix_fx.fx.set_tempo(Transport.bpm)


## The mix effects on or off (the limiter stays on), and only the pumping: the
## synths dipping after each kick. Both remembered.
func set_effects_on(on: bool) -> void:
	effects_on = on
	FieldPrefs.set_value("effects", on)


func set_pumping_on(on: bool) -> void:
	pumping_on = on
	FieldPrefs.set_value("pumping", on)


func _apply_params(role: String) -> void:
	var synth: JamSynth = rigs[role].synth
	var kits: Array = mix[role].get("kits", [])
	if role == "pad":
		var pk = harmony.song.get("pad", {}).get("kit") if typeof(harmony.song.get("pad")) == TYPE_DICTIONARY else null
		kits = [{"preset": str(pk.get("preset", "")) if pk is Dictionary else "", "tune": pk.get("tune") if pk is Dictionary else null, "share": 1.0}]
	var want = BeaconMixer.choose_kit(kits, kit_loaded.get(role, ""))
	if want != null:
		if want.preset != kit_loaded.get(role, ""):
			if KitSounds.kit_instrument(role, want.preset) != rigs[role].instrument and not _swapping.get(role, false):
				_swapping[role] = true
				return
			_load_kit(role, want.preset)
		_swapping[role] = false
		_kit_tune[role] = want.tune if want.tune is Dictionary else {}
		_kit_in_tune[role] = bool(want.get("inTune", false))
	var target: Dictionary
	if kit_loaded.get(role, "") != "":
		target = KitSounds.kit_params(rigs[role].instrument, _kit_base.get(role, {}), _kit_tune.get(role, {}), SongMoves.bright(active, mix[role].get("sources", []), role))
		if _can_tune and rigs[role].instrument == "Driftwood": # (a preset load turns it off)
			target["model.in_tune"] = 1.0 if _kit_in_tune.get(role, false) else 0.0
	else:
		target = ParamMap.to_synth(role, mix[role].params)
	var done: Dictionary = _applied[role]
	for id in target:
		var v: float = target[id]
		if not done.has(id) or absf(done[id] - v) > 0.002 * maxf(1.0, absf(v)):
			synth.set_param(id, v)
			done[id] = v


## A SynthKit preset by name: the beacon presets and the factory's ({} when there's none).
func _preset(instrument: String, name: String) -> Dictionary:
	if not _presets.has(instrument):
		var by := {}
		for p in PresetLibrary.list(instrument):
			by[p.name] = p
		for p in KitSounds.beacon_presets(instrument):
			by[p.name] = p
		_presets[instrument] = by
	return _presets[instrument].get(name, {})


## Loads a part's SynthKit sound ("" = its base preset), on its own synth, and puts the device's
## voice settings and sleep back (a preset load resets every setting).
func _load_kit(role: String, preset: String) -> void:
	var name := preset if preset != "" else String(BASE_PRESET[role])
	var instrument := KitSounds.kit_instrument(role, preset)
	var p := _preset(instrument, name)
	if p.is_empty():
		push_warning("SynthKit preset %s / %s not found" % [instrument, name])
		kit_loaded[role] = preset # don't ask again every tick
		return
	var rig: InstrumentRig = rigs[role]
	var swapped := rig.instrument != instrument
	if swapped:
		rig.instrument = instrument
	rig.load_preset(p)
	if instrument == "Prism":
		var q := quality.settings()
		rig.set_param("voice.quality", q.prism_quality)
		rig.set_param("voice.budget", q.prism_budget)
		rig.synth.set_param("out.gain", 1.0 if _awake.get(role, true) else 0.0)
	var base := {}
	for id in KitSounds.KIT_READS.get(instrument, []):
		base[id] = rig.synth.get_param(id)
	_kit_base[role] = base
	_applied[role] = {}
	kit_loaded[role] = preset
	if swapped and role == "pad" and not _use_sampler.get(role, false):
		for n in _pad_notes: # the chord it's holding carries on in the new synth
			rig.synth.note_on(n, 0.7)


# ---- meters

const METER_FLOOR_DB := -48.0


func _update_meters(delta: float) -> void:
	var kit := db_to_linear(KIT_GAIN_DB)
	for role in rigs:
		var pk: Vector2 = rigs[role].synth.take_peak()
		var peak := maxf(pk.x, pk.y)
		if sample_rigs.has(role):
			var sp: Vector2 = sample_rigs[role].synth.take_peak()
			peak = maxf(peak, maxf(sp.x, sp.y) * db_to_linear(float(_sample_level.get(role, 0.0)) + _sampled_trim(role)))
		var level := peak * float(_gain.get(role, 0.0)) * kit
		var v := clampf((linear_to_db(maxf(level, 1e-6)) - METER_FLOOR_DB) / -METER_FLOOR_DB, 0.0, 1.0)
		var was := float(meters.get(role, 0.0))
		# Rise at once, fall at about 1.6 per second, like a level meter.
		meters[role] = v if v > was else maxf(v, was - delta * 1.6)


# ---- quality

## The audio thread's load: every synth's share of the audio deadline, summed.
func audio_load() -> float:
	var total := 0.0
	for role in rigs:
		total += rigs[role].synth.get_cpu_load()
	for role in sample_rigs:
		total += sample_rigs[role].synth.get_cpu_load()
	if mix_fx and mix_fx.fx:
		total += mix_fx.fx.get_cpu_load()
	return total


## Sets every synth to the current quality level (Prism voices, Sampler interpolation and voices).
func _apply_quality() -> void:
	var q := quality.settings()
	for role in rigs:
		if rigs[role].instrument == "Prism":
			rigs[role].set_param("voice.quality", q.prism_quality)
			rigs[role].set_param("voice.budget", q.prism_budget)
	for role in sample_rigs:
		_apply_sampler_quality(sample_rigs[role].synth)


func _apply_sampler_quality(synth: JamSynth) -> void:
	var q := quality.settings()
	synth.set_param("voice.quality", q.sampler_quality)
	synth.set_param("voice.count", q.sampler_voices)


## Changes the user's quality setting (Auto, High, Light): a new sample tier
## reloads the parts' samples (they play their synths meanwhile).
func set_quality_mode(m: String) -> void:
	AudioQuality.save_mode(m)
	var old_tier := quality.tier
	quality = AudioQuality.new(m)
	if samples and quality.tier != old_tier:
		samples = SampleBank.new(quality.tier)
		for role in sample_rigs:
			_switch(role, false)
		_sample_live.clear()
		_sample_want.clear()
	_apply_quality()


## The sampled instrument a part is playing ("" while it plays its synth).
func sample_playing(role: String) -> String:
	return str(_sample_live.get(role, "")) if _use_sampler.get(role, false) else ""


# ---- sampled instruments

## Turns the orchestral samples on or off (and remembers it); parts move
## between their samples and their synths at once.
func set_samples_on(on: bool) -> void:
	samples_on = on
	FieldPrefs.set_value("samples", on)

## The program the blend wants for a part: the loudest song's choice ("" = its synth).
func _wanted_sample(role: String) -> String:
	if not samples_on:
		return ""
	if role == "pad":
		return str(harmony.song.get("pad", {}).get("sample", "")) if not harmony.song.is_empty() else ""
	return str(mix.get(role, {}).get("sample", ""))


## What the song playing a part adds to its recorded instrument, in dB.
func _sampled_trim(role: String) -> float:
	if role == "pad":
		return SongMix.sampled_trim(harmony.song, "pad") if not harmony.song.is_empty() else 0.0
	return float(mix.get(role, {}).get("sampledTrim", 0.0))


func _want_sample(role: String, id: String) -> void:
	if id == _sample_want.get(role, ""):
		return
	_sample_want[role] = id
	if id == "" or not samples.has(id):
		_switch(role, false)
		return
	if _sample_live.get(role, "") == id:
		_switch(role, true)
		return
	_switch(role, false)
	var rig := _sample_rig(role)
	samples.load_async(rig.synth, id, func(ok: bool):
		if not ok:
			return
		_sample_live[role] = id
		var prog: Dictionary = samples.index.get(id, {})
		_sample_level[role] = linear_to_db(maxf(float(prog.get("level", 1.0)), 0.001))
		_apply_sampler_quality(rig.synth)
		if _sample_want.get(role, "") == id:
			_switch(role, true))


func _sample_rig(role: String) -> InstrumentRig:
	if sample_rigs.has(role):
		return sample_rigs[role]
	var rig := InstrumentRig.new()
	rig.name = role.capitalize() + "Sampler"
	rig.instrument = "Sampler"
	rig.local_input = false
	add_child(rig)
	rig.sequencer.enabled = false
	rig.set_volume_db(-80.0)
	rig.player.bus = mix_fx.bus(role)
	if role == "drums" and mix_fx.fx:
		mix_fx.fx.watch_kick(rig.synth, DRUM_NOTE.kick)
	sample_rigs[role] = rig
	return rig


## Moves a part between its synth and its Sampler; the pad's held chord moves with it.
func _switch(role: String, on: bool) -> void:
	if on == _use_sampler.get(role, false):
		return
	var from := _synth_for(role)
	_use_sampler[role] = on
	if role == "pad" and not _pad_notes.is_empty():
		var to := _synth_for(role)
		for n in _pad_notes:
			from.note_off(n)
			to.note_on(n, 0.7)


## Where a part's notes go right now.
func _synth_for(role: String) -> JamSynth:
	if _use_sampler.get(role, false) and sample_rigs.has(role):
		return sample_rigs[role].synth
	return rigs[role].synth


# ---- Transport client

func schedule(from_beat: float, to_beat: float) -> void:
	if active.is_empty():
		return
	var i := ceili(from_beat * 4.0 - 1e-6)
	while i * 0.25 < to_beat:
		_play_step(i, i * 0.25)
		i += 1


func _play_step(index: int, beat: float) -> void:
	var bar := index / 16
	var step := index % 16
	if step == 0:
		if harmony.update(active, bar):
			harmony_changed.emit({"id": harmony.id, "title": harmony.song.title,
				"chord": BeaconMixer.chord_name(harmony.song.key, harmony.chord_degree(bar))})
		var target := BeaconMixer.target_tempo(active)
		if absf(target - Transport.bpm) > 0.5:
			# Glide: close a third of the gap per bar (Transport applies it on the next bar line).
			Transport.set_tempo(Transport.bpm + (target - Transport.bpm) * 0.35)
	var sixteenth := 15.0 / Transport.bpm
	_bend_clock += (index - _bend_step) * sixteenth if index > _bend_step else sixteenth
	_bend_step = index
	if step == 0:
		_play_pad(bar, beat, sixteenth)
	var sounds := {}
	for role in BeaconMixer.ROLES:
		sounds[role] = _sound_of(role)
	sounds.inTune = _can_tune and bool(_kit_in_tune.get("pluck", false))
	for ev in BeaconMixer.step_events(active, mix, harmony, bar, step, sounds):
		if ev.role == "bass":
			_bass_trim = float(ev.get("trim", 0.0))
		var synth: JamSynth = _synth_for(ev.role)
		# A swung note starts late but ends where it's written, so it can't cut off the same note played next.
		var on := Transport.frame_for(synth, beat + float(ev.get("late", 0.0)) * 0.25)
		if ev.role == "drums":
			var n: int = DRUM_NOTE[ev.voice]
			synth.note_on(n, ev.vel, on)
			synth.note_off(n, Transport.frame_for(synth, beat + 0.2))
		else:
			var off := Transport.frame_for(synth, beat + ev.gate * 0.25 * 0.95)
			for n in ev.notes:
				synth.note_on(n, ev.vel, on)
				synth.note_off(n, off)
			var late := float(ev.get("late", 0.0))
			_bends.strike(ev.role, ev.notes, _bend_clock + late * sixteenth, (float(ev.gate) * 0.95 - late) * sixteenth, sixteenth, ev.get("bends", []), ev.get("vib", 0.0))
		played[ev.role] += 1
		note_played.emit(ev.role, ev.id)
	for b in _bends.take(_bend_clock + sixteenth):
		if _can_bend:
			var synth := _synth_for(b[0])
			bent += 1
			synth.note_bend(b[1], b[2], Transport.frame_for(synth, beat + (b[3] - _bend_clock) / sixteenth * 0.25))


## The sound a part's notes play on right now, as in BeaconMixer.step_events' `sounds`.
func _sound_of(role: String) -> String:
	return BeaconMixer.NoteRanges.sampled(sample_playing(role)) if _use_sampler.get(role, false) else str(kit_loaded.get(role, ""))


func transport_stopped() -> void:
	for role in rigs:
		rigs[role].synth.all_notes_off()
	for role in sample_rigs:
		sample_rigs[role].synth.all_notes_off()
	_pad_notes = []
	_bends.clear()
	harmony.last = {}


## How much pad a song puts in the mix. `loop` turns it down where the song's
## verses have none: only the verse plays here.
static func pad_level(song: Dictionary) -> float:
	var pad = song.get("pad")
	var loops := float(pad.get("loop", 1.0)) if pad is Dictionary else 1.0
	return SongMix.pad_level(song) * SongMix.part_gain(song, "pad") * loops


## The pad holds the harmony's chord (root, third, fifth, seventh), tied across
## bars while the chord stays the same so it swells instead of retriggering.
func _play_pad(bar: int, beat: float, sixteenth: float) -> void:
	if mix.get("pad", {}).get("gain", 0.0) <= 0.001 or harmony.song.is_empty():
		return
	var chord := BeaconMixer.pad_chord(harmony, bar, _sound_of("pad"))
	var bends := BeaconMixer.pad_bends(harmony, bar, chord, _sound_of("pad"))
	if chord == _pad_notes:
		_bends.settle("pad", _bend_clock)
		_bends.move("pad", _bend_clock, sixteenth, bends)
		return
	var synth: JamSynth = _synth_for("pad")
	var at := Transport.frame_for(synth, beat)
	for n in _pad_notes:
		synth.note_off(n, at)
	for n in chord:
		synth.note_on(n, 0.7, at)
	_pad_notes = chord
	_bends.strike("pad", chord, _bend_clock, 16.0 * sixteenth, sixteenth, bends)
	played["pad"] += 1
	note_played.emit("pad", harmony.id)
