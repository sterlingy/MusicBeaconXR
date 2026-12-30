extends SceneTree
## The app's blend (BeaconMixer) must play the notes the website plays:
## tests/fixtures/mixer.json (web/tools/export_mixer.mjs) holds the website's
## notes for songs alone and blended.
##   godot --headless --path . -s res://tests/mixer_check.gd

func _init() -> void:
	var fx: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/fixtures/mixer.json"))
	var songs: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://songs/grid.json")).songs
	var failures := 0
	var count := 0
	for k in fx.cases.size():
		var c: Dictionary = fx.cases[k]
		var active := []
		for a in c.active:
			active.append({"id": a.id, "w": float(a.w), "song": songs[a.id]})
		var mix := BeaconMixer.blend(active)
		var harmony := BeaconMixer.Harmony.new()
		var got := []
		for bar in int(fx.bars):
			harmony.update(active, bar)
			var pad := BeaconMixer.pad_chord(harmony, bar, c.sounds.pad)
			if not _same(pad, c.pad[bar]):
				failures += 1
				printerr("FAIL: blend %d bar %d: pad %s, website %s" % [k, bar, pad, c.pad[bar]])
			for step in 16:
				for e in BeaconMixer.step_events(active, mix, harmony, bar, step, c.sounds):
					got.append([bar, step, e.role, e.id, e.get("voice", ""), e.notes, e.vel, e.gate, e.get("late", 0.0), e.get("lift", 0), e.get("trim", 0.0)])
		count += got.size()
		if got.size() != c.notes.size():
			failures += 1
			printerr("FAIL: blend %d: %d notes, website %d" % [k, got.size(), c.notes.size()])
		for i in mini(got.size(), c.notes.size()):
			if not _same(got[i], c.notes[i]):
				failures += 1
				printerr("FAIL: blend %d note %d: %s, website %s" % [k, i, got[i], c.notes[i]])
				break
	# Songs stored before tunes grew longer play the notes they did.
	for c in JSON.parse_string(FileAccess.get_file_as_string("res://tests/fixtures/stored_songs.json")).songs:
		var active := [{"id": c.id, "w": 1.0, "song": c.song}]
		var mix := BeaconMixer.blend(active)
		var harmony := BeaconMixer.Harmony.new()
		var got := []
		for bar in 8:
			harmony.update(active, bar)
			for step in 16:
				for e in BeaconMixer.step_events(active, mix, harmony, bar, step):
					got.append([bar, step, e.role, e.get("voice", ""), e.notes, e.vel, e.gate])
		if not _same(got, c.loop):
			failures += 1
			printerr("FAIL: stored song %s plays other notes than it did" % c.song.title)
	print("mixer_check: %s (%d blends, %d notes, %d failure(s))" % ["OK" if failures == 0 and count > 0 else "FAILED", fx.cases.size(), count, failures])
	quit(0 if failures == 0 and count > 0 else 1)


func _same(a: Variant, b: Variant) -> bool:
	if a is Array and b is Array:
		if a.size() != b.size():
			return false
		for i in a.size():
			if not _same(a[i], b[i]):
				return false
		return true
	if (a is float or a is int) and (b is float or b is int):
		return absf(float(a) - float(b)) < 1e-6
	return a == b
