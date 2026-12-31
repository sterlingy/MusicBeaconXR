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
		var moving := NoteBends.new()
		var sent := []
		var sec: float = c.sec
		for bar in int(fx.bars):
			var at := bar * 16 * sec
			harmony.update(active, bar)
			var pad := BeaconMixer.pad_chord(harmony, bar, c.sounds.pad)
			if not _same(pad, c.pad[bar]):
				failures += 1
				printerr("FAIL: blend %d bar %d: pad %s, website %s" % [k, bar, pad, c.pad[bar]])
			var bends := BeaconMixer.pad_bends(harmony, bar, pad, c.sounds.pad)
			if bar == 0 or not _same(pad, c.pad[bar - 1]):
				moving.strike("pad", pad, at, 16 * sec, sec)
			else:
				moving.settle("pad", at)
			moving.move("pad", at, sec, bends)
			for step in 16:
				for e in BeaconMixer.step_events(active, mix, harmony, bar, step, c.sounds):
					var late := float(e.get("late", 0.0))
					got.append([bar, step, e.role, e.id, e.get("voice", ""), e.notes, e.vel, e.gate, late, e.get("lift", 0), e.get("trim", 0.0), e.get("bends", []).map(func(b): return [b.note, b.pts]), e.get("vib", 0.0)])
					if e.role != "drums":
						moving.strike(e.role, e.notes, at + (step + late) * sec, (e.gate * 0.95 - late) * sec, sec, e.get("bends", []), e.get("vib", 0.0))
				sent.append_array(moving.take(at + (step + 1) * sec))
		var sums := [sent.size(), 0.0, 0.0, 0.0]
		var some := []
		for i in sent.size():
			for x in [1, 2, 3]:
				sums[x] += sent[i][x]
			if i % 97 == 0:
				some.append(sent[i])
		if not _same(sums, c.bends) or not _same(some, c.some):
			failures += 1
			printerr("FAIL: blend %d: bends %s, website %s" % [k, sums, c.bends])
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
