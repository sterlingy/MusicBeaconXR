extends SceneTree
## Checks that the beacon patches never turn shrill. For every song in the
## packs it plays each melodic part the way the beacon player does (the song's
## own notes, ranges and settings through ParamMap, on phone quality) and
## measures the share of energy above 2.5 kHz, in dB. Lists the worst songs.
## A part with a SynthKit sound (KitSounds) plays that preset and its tune, as
## the player does; songs without one play the base preset through ParamMap.
##   godot --headless --path . -s res://tools/tone_check.gd -- [--role=lead] [--wav=<folder>] [--all] [--presets] [--json=<file>]
## --all checks the globe pack too (slower). --shard=2/6 checks every sixth song
## starting with the second, so several processes can share the work. --wav writes the worst song per part.

const SR := 48000.0
const BLOCK := 512
const SYNTH := {"drums": ["Pulsar", "Classic Eight"], "bass": ["Undertow", "Deep Current"], "keys": ["Prism", "Prism Keys"], "lead": ["Prism", "Comet Tail"],
	"pluck": ["Driftwood", "Nylon Pluck"], "texture": ["Tangle", "Drone Garden"], "pad": ["Prism", "Aurora Pad"]}
## Above this share (dB above 2.5 kHz), a part counts as shrill.
## Drums are judged looser: hats and snares live up there.
const LIMIT := {"drums": -8.0, "bass": -30.0, "keys": -22.0, "lead": -22.0, "pluck": -15.0, "texture": -22.0, "pad": -25.0}
const DRUM_NOTE := {"kick": 36, "snare": 38, "clap": 39, "hat": 42, "open": 46}
const PRESET_LIMIT := {"keys": -22.0, "lead": -22.0, "pad": -25.0}


func _init() -> void:
	var roles := SYNTH.keys()
	var wav_dir := ""
	var json_path := ""
	var dump := {}
	var packs := ["res://songs/grid.json"]
	var shard := PackedStringArray(["1", "1"])
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--role="):
			roles = [a.trim_prefix("--role=")]
		elif a.begins_with("--wav="):
			wav_dir = a.trim_prefix("--wav=")
		elif a.begins_with("--json="):
			json_path = a.trim_prefix("--json=")
		elif a.begins_with("--shard="):
			shard = a.trim_prefix("--shard=").split("/")
		elif a == "--all":
			packs.append("res://songs/globe.json")
	var songs := {}
	for p in packs:
		songs.merge(JSON.parse_string(FileAccess.get_file_as_string(p)).songs)
	if int(shard[1]) > 1:
		var ids := songs.keys()
		for i in ids.size():
			if i % int(shard[1]) != int(shard[0]) - 1:
				songs.erase(ids[i])
	var failed := 0
	if "--presets" in OS.get_cmdline_user_args():
		failed += check_presets()
	for role in roles:
		var results := []
		for id in songs:
			# Two bars at a time through the verse, and the chorus for the parts that write one of their own: the worst counts.
			var worst := []
			for chorus in ([false, true] if role in ["bass", "lead", "pluck"] else [false]):
				var buf := render(role, songs[id], chorus)
				for half in 2:
					var part := buf.slice(buf.size() / 2 * half, buf.size() / 2 * (half + 1))
					var db := hf_db(part)
					if db > -200.0 and (worst.is_empty() or db > worst[0]):
						worst = [db, id, part]
			if not worst.is_empty():
				results.append(worst)
		results.sort_custom(func(a, b): return a[0] > b[0])
		dump[role] = {}
		for r in results:
			dump[role][r[1]] = snappedf(r[0], 0.1)
		var vals := results.map(func(r): return r[0])
		var over := results.filter(func(r): return r[0] > LIMIT[role]).size()
		failed += over
		print("  %-5s above 2.5 kHz: median %5.1f dB, worst %5.1f dB (%s %s), %d of %d over %.0f dB" % [role, vals[vals.size() / 2], vals[0],
			results[0][1], songs[results[0][1]].title, over, results.size(), LIMIT[role]])
		if wav_dir != "":
			DirAccess.make_dir_recursive_absolute(wav_dir)
			save_wav(results[0][2], wav_dir.path_join("%s_worst_%s.wav" % [role, results[0][1]]))
	if json_path != "":
		var f := FileAccess.open(json_path, FileAccess.WRITE)
		f.store_string(JSON.stringify(dump))
	print("tone_check: %s" % ("OK" if failed == 0 else "%d shrill part(s)" % failed))
	quit(0 if failed == 0 else 1)


## Every Prism preset, played hard (velocity 1) across its register: a patch
## should stay mellow even at the top of its range.
func check_presets() -> int:
	var register := {"keys": [[48, 55, 60, 64], [60, 64, 67, 72], [67, 72, 76, 79]], "pad": [[48, 55, 60, 64], [60, 64, 67, 72], [67, 72, 76, 79]],
		"lead": [[60], [67], [72], [79], [84], [88], [91]]}
	var role_of := {"Prism Keys": "keys", "Glass EP": "keys", "Drawbar Drift": "keys", "Comet Tail": "lead", "Talking Lead": "lead",
		"Aurora Pad": "pad", "Glass Choir": "pad", "Dust Halo": "pad"}
	var bad := 0
	for p in PresetLibrary.list("Prism"):
		var role: String = role_of.get(p.name, "keys")
		var worst := -99.0
		var worst_at := 0
		for chord in register[role]:
			var s := JamSynth.new()
			s.instrument = "Prism"
			PresetLibrary.apply(s, p)
			s.set_param("voice.quality", 0)
			s.set_param("send.space", 0)
			s.set_param("send.echo", 0)
			for n in chord:
				s.note_on(n, 1.0)
			var buf := s.render_offline(int(SR * 0.6), SR)
			var db := hf_db(buf)
			if db > worst:
				worst = db
				worst_at = chord[-1]
		var limit: float = PRESET_LIMIT[role]
		if worst > limit:
			bad += 1
		print("  preset %-14s worst %5.1f dB above 2.5 kHz (top note %d)%s" % [p.name, worst, worst_at, "  SHRILL" if worst > limit else ""])
	return bad


## Plays a song's part once through, four to eleven bars, like BeaconPlayer: same notes, same settings. `chorus` plays its chorus notes and chords.
func render(role: String, song: Dictionary, chorus := false) -> PackedVector2Array:
	var t: Dictionary = song.tracks.get(role, {})
	var kit = t.get("kit")
	if role == "pad":
		kit = song.get("pad", {}).get("kit") if song.get("pad") is Dictionary else null
		t = {"params": {}, "pattern": [[{"d": 0, "v": 0.7, "g": 16}]]} # the pad holds each bar's chord
	if t.is_empty():
		return PackedVector2Array()
	var s := JamSynth.new()
	var preset_name: String = kit.preset if kit is Dictionary else SYNTH[role][1]
	s.instrument = KitSounds.kit_instrument(role, preset_name)
	for p in PresetLibrary.list(s.instrument) + KitSounds.beacon_presets(s.instrument):
		if p.name == preset_name:
			PresetLibrary.apply(s, p)
	if s.instrument == "Prism":
		s.set_param("voice.quality", 0)
	var params: Dictionary
	if kit is Dictionary:
		var base := {}
		for id in KitSounds.KIT_READS[s.instrument]:
			base[id] = s.get_param(id)
		params = KitSounds.kit_params(s.instrument, base, kit.get("tune", {}) if kit.get("tune") is Dictionary else {})
	else:
		params = ParamMap.to_synth(role, t.get("params", {}))
	for k in params:
		s.set_param(k, params[k])
	var ids := {}
	for d in s.get_param_list():
		ids[d.id] = true
	for k in ["send.space", "send.echo", "reverb.mix"]:
		if ids.has(k):
			s.set_param(k, 0) # measure the dry part
	var step_frames := int(SR * 60.0 / float(song.bpm) / 4.0)
	var out := PackedVector2Array()
	var pending := {} # frame -> notes to release
	var frame := 0
	var progression: Array = song.sections.chorus.progression if chorus else song.progression
	var in_range := {} # every part plays inside its sound's range (note_ranges.gd)
	var ranges := BeaconMixer.NoteRanges
	var up := 0
	var step_sec := 15.0 / float(song.bpm)
	if role != "drums":
		in_range = ranges.sound_range(role, kit.preset if kit is Dictionary else "")
	if not in_range.is_empty():
		var line: Array
		if role == "pad":
			line = ranges.chord_line(song.key, progression, ranges.PAD_VOICING[0], ranges.PAD_VOICING[1])
		elif role == "keys":
			line = ranges.chord_line(song.key, progression, int(round(t.params.get("octave", 4))), int(round(t.params.get("voicing", 3))))
		else:
			line = ranges.part_line(role, t, t.patternB if chorus else t.pattern, progression, song.key, BeaconMixer.part_octave(song, role), step_sec)
		up = ranges.settle(role, line, in_range).up
	for bar in clampi(t.pattern.size() if t.pattern is Array else 4, 4, 11):
		var bar_pat
		if role == "drums":
			bar_pat = t.pattern if bar % 2 == 0 or not t.has("patternB") else t.patternB
		else:
			var pat: Array = t.patternB if chorus else t.pattern
			bar_pat = pat[bar % pat.size()]
		var chord: Variant = progression[bar % progression.size()] # a degree or a borrowed chord {d, m}
		if typeof(chord) != TYPE_DICTIONARY:
			chord = int(chord)
		for step in 16:
			var ev = null
			if role == "drums":
				for v in DRUM_NOTE:
					var vel := float(bar_pat.get(v, [])[step]) if bar_pat and bar_pat.get(v, []).size() > step else 0.0
					if vel > 0.0:
						s.note_on(DRUM_NOTE[v], vel)
						var off_d := frame + int(step_frames * 0.8)
						pending[off_d] = pending.get(off_d, []) + [DRUM_NOTE[v]]
			elif bar_pat and step < bar_pat.size():
				ev = bar_pat[step]
			if ev != null:
				var notes := []
				if role == "pad":
					notes = BeaconMixer.voiced_chord(song.key, progression, bar, 3, 4)
				elif role == "keys":
					notes = BeaconMixer.voiced_chord(song.key, progression, bar, int(round(t.params.get("octave", 4))), int(round(t.params.get("voicing", 3))))
				else:
					var written: int = BeaconMixer.chord_tone(song.key, chord, BeaconMixer.home_step(int(ev.d), chord) if t.get("free", false) else int(ev.d), BeaconMixer.part_octave(song, role) + int(ev.get("o", 0)))
					notes = [ranges.note_in_range(in_range, written + 12 * up, float(ev.g) * 0.95 * step_sec) if role == "bass" else BeaconMixer.fold_into_range(role, written) + 12 * up]
				if role == "pad" or role == "keys":
					notes = notes.map(func(n): return n + 12 * up)
				for n in notes:
					s.note_on(n, float(ev.v))
				var off := frame + int(step_frames * float(ev.g) * 0.95)
				pending[off] = pending.get(off, []) + notes
			var end := frame + step_frames
			while frame < end:
				var n := mini(BLOCK, end - frame)
				for f in pending.keys():
					if f <= frame:
						for x in pending[f]:
							s.note_off(x)
						pending.erase(f)
				out.append_array(s.render_offline(n, SR))
				frame += n
	return out


## Energy above 2.5 kHz relative to all energy, in dB (four one-pole high
## passes, 24 dB/octave, so the fundamentals barely leak in).
static func hf_db(buf: PackedVector2Array) -> float:
	var a := exp(-2.0 * PI * 2500.0 / SR)
	var lp := [0.0, 0.0, 0.0, 0.0]
	var e_all := 0.0
	var e_hi := 0.0
	for f in buf:
		var x := (f.x + f.y) * 0.5
		e_all += x * x
		for i in 4:
			lp[i] = x + a * (lp[i] - x)
			x -= lp[i]
		e_hi += x * x
	if e_all < 1e-6 * buf.size(): # silence, or a note's last breath
		return -300.0
	return 10.0 * log(maxf(e_hi, 1e-15) / maxf(e_all, 1e-12)) / log(10.0)


static func save_wav(buf: PackedVector2Array, path: String) -> void:
	var data := PackedByteArray()
	data.resize(buf.size() * 4)
	for i in buf.size():
		data.encode_s16(i * 4, int(clampf(buf[i].x, -1.0, 1.0) * 32767.0))
		data.encode_s16(i * 4 + 2, int(clampf(buf[i].y, -1.0, 1.0) * 32767.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.stereo = true
	w.mix_rate = int(SR)
	w.data = data
	w.save_to_wav(path)
