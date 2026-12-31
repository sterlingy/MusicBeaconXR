extends Node
## SynthKit song sounds in the app: every part loads the SynthKit preset the
## song it hears most chose (KitSounds), with the song's tune on top; a song
## without a kit plays the part's base preset as before; Remix's kit swap is
## heard.
##   godot --audio-driver Dummy --path . res://tests/kit_player_check.tscn

var failures := 0


func check(ok: bool, what: String) -> void:
	if not ok:
		failures += 1
		printerr("FAIL: " + what)
	else:
		print("ok   " + what)


func _ready() -> void:
	var was_remix = FieldPrefs.get_value("remix", {})
	var scene: Node = load("res://scenes/globe_field.tscn").instantiate()
	add_child(scene)
	for i in 4:
		await get_tree().process_frame
	var p: BeaconPlayer = scene.player
	p.set_remix(Remix.defaults())
	scene.input.jump_to(Vector2(2.35, 48.86))
	Transport.start()
	await _settle()
	var top: Dictionary = p.active[0]
	for a in p.active:
		if a.w > top.w:
			top = a
	var role := "bass"
	var want: String = top.song.tracks[role].kit.preset
	var lead = BeaconMixer.choose_kit(p.mix[role].kits, "")
	check(want != "", "the song chose a SynthKit bass")
	check(String(p.kit_loaded[role]) == String(lead.preset), "the bass loaded the loudest song's preset (%s)" % p.kit_loaded[role])
	var synth: JamSynth = p.rigs[role].synth
	var expect := KitSounds.kit_params("Undertow", p._kit_base[role], lead.tune)
	check(absf(synth.get_param("filter.cutoff") - float(expect["filter.cutoff"])) < 0.5, "the tune is on the preset's cutoff")
	var pad_kit = p.harmony.song.get("pad", {}).get("kit", {})
	check(String(p.kit_loaded.pad) == String(pad_kit.get("preset", "")), "the pad plays the harmony song's pad (%s)" % p.kit_loaded.pad)
	check(p.rigs.keys.synth.get_param("voice.budget") == float(p.quality.settings().prism_budget), "a preset load keeps the device's Prism voices")

	# A sound that plays on another synth: the part changes to it, and the pad's chord carries on.
	var lumen := {}
	for r in ["lead", "pad"]:
		for s in KitSounds.KIT_SOUNDS[r]:
			if not lumen.has(r) and KitSounds.kit_instrument(r, s[0]) == "Lumen":
				lumen[r] = s[0]
	for a in p.active:
		var s: Dictionary = a.song.duplicate(true)
		s.tracks.lead["kit"] = {"preset": lumen.lead, "tune": {"bright": -0.2}}
		s["pad"] = {"kit": {"preset": lumen.pad, "tune": {}}}
		p.set_song(String(a.id), s)
	await _until(func(): return p.kit_loaded.pad == lumen.pad) # the pad follows the harmony, a bar at a time
	await _settle()
	for r in lumen:
		check(p.rigs[r].synth.instrument == "Lumen" and p.kit_loaded[r] == lumen[r], "the %s changed to Lumen (%s)" % [r, p.kit_loaded[r]])
	check(absf(p.rigs.lead.synth.get_param("filter.cutoff") - p._kit_base.lead["filter.cutoff"] * pow(2.0, -0.2)) < 0.5, "the tune is on Lumen's cutoff")
	check(not p._swapping.get("lead", false) and not p._swapping.get("pad", false), "both are heard again after the change")

	# A song without kits (planted before them) plays the base presets.
	for a in p.active:
		var s: Dictionary = a.song.duplicate(true)
		for r in s.tracks:
			s.tracks[r].erase("kit")
		s.erase("pad")
		p.set_song(String(a.id), s)
	await _until(func(): return p.kit_loaded.pad == "")
	await _settle()
	check(String(p.kit_loaded[role]) == "", "no kit: the bass is back on its base preset")
	check(p.rigs.lead.synth.instrument == "Prism" and p.rigs.pad.synth.instrument == "Prism", "and the lead and pad are back on Prism")

	# Remix: swapping the lead to a SynthKit preset is heard.
	var rx := Remix.defaults()
	rx.on = true
	var swap_to: String = Remix.SWAPS.lead.filter(func(x): return String(x).begins_with("kit:"))[1]
	rx.parts.lead.swap = Remix.SWAPS.lead.find(swap_to)
	p.set_remix(rx)
	await _settle()
	check(p.active[0].song.tracks.lead.kit.preset == swap_to.substr(4), "Remix swaps the lead's SynthKit sound (%s)" % swap_to)
	check(p.mix.lead.gain <= 0.001 or String(p.kit_loaded.lead) == swap_to.substr(4), "the lead plays it")

	Transport.stop()
	FieldPrefs.set_value("remix", was_remix)
	# A pad that rests in the verses is silent here, and a song stored without `loop` keeps its pad.
	var calm := {"energy": 0.3, "mood": "Glow"}
	var usual := BeaconPlayer.pad_level(calm)
	calm["pad"] = {"loop": 0}
	check(usual > 0.1 and BeaconPlayer.pad_level(calm) == 0.0, "a pad with loop 0 rests while the verse loops")
	calm["pad"] = {"sample": "strings"}
	check(BeaconPlayer.pad_level(calm) == usual, "a pad without loop plays as before")
	print("kit_player_check: ", "OK" if failures == 0 else "FAILED", " (%d failure(s))" % failures)
	get_tree().quit(1 if failures else 0)


## Waits until `done` is true, at most 10 seconds.
func _until(done: Callable) -> void:
	var end := Time.get_ticks_msec() + 10000
	while not done.call() and Time.get_ticks_msec() < end:
		await get_tree().process_frame


func _settle() -> void:
	for i in 20:
		await get_tree().process_frame
	await get_tree().create_timer(0.35).timeout
