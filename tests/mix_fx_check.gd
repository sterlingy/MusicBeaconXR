extends Node
## Mix effects in the app: the same settings as the website for the same blend
## (tests/fixtures/mix_fx.json), and the real buses: every part goes through
## them, the output stays under the ceiling, the synths dip after the kick only
## when they should, and the buses go away with the player.
##   godot --audio-driver Dummy --path . res://tests/mix_fx_check.tscn

var failures := 0


func check(ok: bool, what: String) -> void:
	print(("ok   " if ok else "FAIL ") + what)
	if not ok:
		failures += 1


func _ready() -> void:
	_run.call_deferred()


func _run() -> void:
	_parity()
	await _buses()
	print("mix_fx_check: %s (%d failure(s))" % ["OK" if failures == 0 else "FAILED", failures])
	get_tree().quit(0 if failures == 0 else 1)


func _parity() -> void:
	var data = JSON.parse_string(FileAccess.get_file_as_string("res://tests/fixtures/mix_fx.json"))
	var values := 0
	var bad := []
	for c in data.cases:
		var got := BeaconMixFx.settings(c.active, c.mix, c.sampled, c.effects, c.pumping, int(c.quality))
		if got.size() != c.out.size():
			bad.append("different settings")
		for id in c.out:
			values += 1
			if absf(float(got.get(id, -999)) - float(c.out[id])) > 1e-5:
				bad.append("%s: %s, website %s" % [id, got.get(id), c.out[id]])
		for role in BeaconMixer.ROLES: # how far the songs' moves open its filter
			if absf(SongMoves.bright(c.active, c.mix[role].sources, role) - float(c.mix[role].bright)) > 1e-5:
				bad.append("%s bright: %s, website %s" % [role, SongMoves.bright(c.active, c.mix[role].sources, role), c.mix[role].bright])
	# Without a compressor per part (an older SynthKit library) nothing asks for one.
	var old := BeaconMixFx.new()
	if old.fx:
		old.part_comp = false
		old.part_eq = false
		old.low_duck = false
		old.apply(data.cases[15].out)
		check(old._applied.has("part0.duck") and old._applied.keys().filter(BeaconMixFx._is_part_comp).is_empty() and old._applied.keys().filter(func(id): return id.contains(".eq_") or id.contains(".low_duck")).is_empty(), "an older library gets no compressor, EQ or low dip settings")
	old.free_buses()
	check(bad.is_empty() and values > 300, "%d settings match the website %s" % [values, bad.slice(0, 5)])


func _wait(ms: int) -> void:
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < ms:
		await get_tree().process_frame


## Listens to Master for a while: {peak (dB), duck, limit (dB)}.
func _listen(p: BeaconPlayer, cap: AudioEffectCapture, ms: int) -> Dictionary:
	await _wait(800)
	cap.clear_buffer()
	p.mix_fx.fx.take_reduction()
	var peak := 0.0
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < ms:
		await get_tree().process_frame
		for f in cap.get_buffer(cap.get_frames_available()):
			peak = maxf(peak, maxf(absf(f.x), absf(f.y)))
	var took: Dictionary = p.mix_fx.fx.take_reduction()
	return {"peak": linear_to_db(maxf(peak, 1e-6)), "duck": took.duck, "limit": took.limit, "comp": took.comp, "low": took.low[1]}


func _buses() -> void:
	var before := AudioServer.bus_count
	var p := BeaconPlayer.new()
	p.field = BeaconField.make_grid()
	add_child(p)
	check(p.mix_fx.fx != null, "this SynthKit build has mix effects")
	p.load_songs("res://songs/grid.json")
	p.effects_on = true
	p.pumping_on = true
	p.samples_on = false
	check(AudioServer.bus_count == before + 9, "a bus per part, one for live instruments, one for the mix")
	var mix_at := AudioServer.get_bus_index(BeaconMixFx.MIX_BUS)
	for role in BeaconMixFx.FX_PARTS:
		check(p.rigs[role].player.bus == p.mix_fx.bus(role) and AudioServer.get_bus_index(p.mix_fx.bus(role)) > mix_at, "%s plays on its own bus, after the mix bus" % role)
	# A groove with kicks at every beacon in earshot.
	var groove := {}
	for id in p.songs:
		if p.songs[id].get("family") == "groove" and p.songs[id].tracks.drums.level > 0.0:
			groove = p.songs[id]
	groove = groove.duplicate(true)
	groove.fx.dip = {"amount": 3.0, "freq": 110, "release": 100}
	for id in p.songs.keys():
		p.set_song(id, groove)
	var cap := AudioEffectCapture.new()
	cap.buffer_length = 1.0
	AudioServer.add_bus_effect(0, cap)
	Transport.start()
	var on: Dictionary = await _listen(p, cap, 5000)
	print("  effects on: ", on)
	var depth: float = BeaconMixFx.song_fx(groove).duck
	check(on.peak > -20.0 and on.peak < -0.9, "the mix is heard and stays under -1 dB (%.1f dB)" % on.peak)
	check(absf(float(on.duck) - depth) < 0.6, "the synths dip %.1f dB after the kick (%.1f)" % [depth, on.duck])
	check(absf(float(on.low) - 3.0) < 0.5, "the bass's lows make way by 3.0 dB (%.1f)" % on.low)
	var ahead: Array = p.mix_fx._ahead
	check(ahead.size() == 9 and ahead.count(ahead[4]) >= 5, "the drums' clock and the mix effects' stay in step (%s)" % [ahead])
	check(p.audio_load() < 1.0, "the mix effects use %.1f%% of the audio deadline" % (100.0 * p.mix_fx.fx.get_cpu_load()))
	p.pumping_on = false
	var flat: Dictionary = await _listen(p, cap, 2500)
	check(float(flat.duck) < 0.05 and flat.peak > -20.0, "pumping off: no dip (%.2f dB)" % flat.duck)
	check(absf(float(flat.low) - 3.0) < 0.5, "pumping off: the bass still makes way (%.1f)" % flat.low)
	p.effects_on = false
	var off: Dictionary = await _listen(p, cap, 2500)
	check(float(off.low) < 0.05, "effects off: the bass is left alone (%.2f)" % off.low)
	check(float(off.comp) < 0.05 and off.peak > -20.0 and off.peak < -0.9, "effects off: no glue, still limited (%.1f dB)" % off.peak)
	Transport.stop()
	AudioServer.remove_bus_effect(0, AudioServer.get_bus_effect_count(0) - 1)
	p.queue_free()
	await _wait(200)
	check(AudioServer.bus_count == before, "the buses go away with the player")
