extends RefCounted
## The low end of a new song: kick and bass each get their own place in it. The twin of
## web/src/lowend.js, which explains the rules (tests/song_gen_check.gd keeps the two
## equal). Each kit's kick, as measured, comes from songs/gen_tables.json (mix.kicks).

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
const Clarity := preload("res://scripts/beacon/song_clarity.gd")

const CROWDED := 0.68
const MOVES_OFF := 0.8
const ENOUGH := {"song": 0.6, "groove": 0.66}
const TUNED := 0.92
const FIFTH := 1.5
const APART := 2.0
const KICK_HZ := [36.5, 56.0]
const DEEP_FROM := 32.0
const HEAVY_FROM := 43.0
const RING := 0.7
const SHORT_BUSY := 0.85
const RING_MOST := 0.45
const LONELY := 0.6
const RING_LEAST := 0.15
const HALF := 0.5
const CLOSE := 5.0
const SWAP := 0.15
const BOTTOM := [2.0, 3.5]
const SLOT := [1.8, 3.0]
const SLOT_Q := 2.5
const NEAR := 9.0
const FAR := 10.0
const TAKE := 0.6
const LEAST := 0.6
const MOST := 2.5
const MUD_AT := {"drums": 310.0, "bass": 260.0}
const DIP := [2.0, 3.0]
const DIPS := 0.94
const DIP_OWNER := 0.75
const LIGHTER := 0.7
const LIGHTER_BY := [1.5, 3.5]
const BRIGHT := ["Acid Tide", "Deep Current", "Hollow Reed", "Pool Rubber"]
const BRIGHT_MOST := -0.3
const LIGHT := 0.6
const PER_SEMITONE := 0.3
const BESIDE := [2, -2, 1, -1]
const PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]


static func _between(range_: Array, t: float) -> float:
	return range_[0] + (range_[1] - range_[0]) * t


static func _semis(a: float, b: float) -> float:
	return 12.0 * log(a / b) / log(2.0)


static func _plays(f: Dictionary, p: String) -> bool:
	return float(f.layers.get(p, 0.0)) > 0.0


static func _has(song: Dictionary, p: String) -> bool:
	return float(song.tracks[p].level) > 0.0 and song.form.any(func(f): return _plays(f, p))


static func _kicks_of(pattern: Variant) -> Array:
	var out := []
	if pattern is Dictionary:
		for i in pattern.kick.size():
			if float(pattern.kick[i]) >= 0.5:
				out.append(i)
	return out


static func _sample(t: Dictionary) -> String:
	return str(t.sample) if t.get("sample") else ""


static func _preset(t: Dictionary) -> String:
	return str(t.kit.preset) if t.get("kit") is Dictionary else ""


## Moves some bass notes off the kick.
static func off_the_kick(g: SongGen, song: Dictionary) -> void:
	var roll := g.r()
	var pick := [g.r(), g.r(), g.r(), g.r()]
	var bass: Dictionary = song.tracks.bass
	var enough := float(ENOUGH.get(song.family, 0.0))
	if enough == 0.0 or not _has(song, "bass") or not _has(song, "drums") or roll >= MOVES_OFF:
		return
	var sound := [NoteRanges.sampled(_sample(bass)), _preset(bass)] if _sample(bass) != "" else [_preset(bass)]
	var drums: Dictionary = song.tracks.drums
	for pair in [["pattern", drums.pattern], ["patternB", drums.patternB if drums.get("patternB") != null else drums.pattern]]:
		var key: String = pair[0]
		var was = bass.get(key)
		var kicks := _kicks_of(pair[1])
		if was == null or kicks.is_empty():
			continue
		var now: Array = was.duplicate(true)
		var all := 0
		var on := 0
		for bar in now:
			for s in bar.size():
				if bar[s] != null:
					all += 1
					if kicks.has(s):
						on += 1
		if all == 0 or float(on) / all <= CROWDED:
			continue
		# The riff goes round every two bars, so the same place moves each time; never a first beat, which is where they belong together.
		var places := []
		for p in 32:
			if p % 16 != 0 and kicks.has(p % 16) and not _bars_with(now, p).is_empty():
				places.append(p)
		var n := 0
		while not places.is_empty() and n < pick.size() and float(on) / all > enough:
			var p: int = places.pop_at(int(floorf(pick[n] * places.size())))
			n += 1
			var s := p % 16
			for by in BESIDE:
				var to: int = s + by
				var mine := _bars_with(now, p)
				if to < 1 or to > 14 or kicks.has(to) or not mine.all(func(bar): return _clear(bar, s, to)):
					continue
				for bar in mine:
					_shift(bar, s, to)
				on -= mine.size()
				break
		bass[key] = now
		# A note may have become shorter: every one still has to be heard as a pitch.
		var lines := NoteRanges.part_lines(song, "bass")
		if not sound.all(func(x): return NoteRanges.lines_fit("bass", lines, x)):
			bass[key] = was


## The bars with a note at place `p` of the two-bar riff.
static func _bars_with(bars: Array, p: int) -> Array:
	var out := []
	for b in bars.size():
		if b % 2 == p >> 4 and bars[b][p % 16] != null:
			out.append(bars[b])
	return out


static func _next(bar: Array, from: int) -> int:
	for i in range(from + 1, bar.size()):
		if bar[i] != null:
			return i
	return 16


static func _clear(bar: Array, s: int, to: int) -> bool:
	for i in range(mini(s, to), maxi(s, to) + 1):
		if i != s and bar[i] != null:
			return false
	return _next(bar, maxi(s, to)) - to >= 2


static func _shift(bar: Array, s: int, to: int) -> void:
	var e: Dictionary = bar[s]
	bar[s] = null
	bar[to] = e
	e.g = minf(float(e.g), float(_next(bar, maxi(s, to)) - to))
	for i in range(mini(s, to) - 1, -1, -1):
		if bar[i] != null:
			bar[i].g = minf(float(bar[i].g), float(to - i))
			break


## The usual lowest strong tone of a song's bass (Hz); 0 without one.
static func bass_tone(song: Dictionary) -> float:
	if not _has(song, "bass"):
		return 0.0
	var t: Dictionary = song.tracks.bass
	var id := _sample(t)
	var r := NoteRanges.sound_range("bass", NoteRanges.sampled(id) if id != "" else _preset(t))
	var sec := 15.0 / float(song.bpm)
	var lines := [[t.pattern, song.progression]]
	if t.get("patternB") != null:
		var chorus = song.sections.get("chorus") if song.get("sections") is Dictionary else null
		lines.append([t.patternB, chorus.progression if chorus is Dictionary and chorus.get("progression") else song.progression])
	var notes := []
	for l in lines:
		var line := NoteRanges.part_line("bass", t, l[0], l[1], song.key, 2, sec)
		var up: int = NoteRanges.place_line(line, r).up
		for n in line:
			notes.append([NoteRanges.note_in_range(r, n[0] + 12 * up, n[1]), n[1]])
	notes.sort_custom(func(a, b): return a[1] < b[1] if a[0] == b[0] else a[0] < b[0])
	var left := 0.0
	for n in notes:
		left += n[1]
	left /= 2.0
	for n in notes:
		left -= n[1]
		if left <= 0.0:
			return NoteRanges.LOW_HZ * pow(2.0, (float(n[0]) - float(r.short)) / 12.0) * (2.0 if id != "" else 1.0)
	return 0.0


## The note the kick is tuned to (Hz).
static func kick_pitch(root: int, own: float, tone: float, lowest: float) -> float:
	var best := own
	var least := INF
	for x in [[0, 0.0], [7, FIFTH]]:
		var m: int = 24 + (root + x[0]) % 12
		while m < 48:
			var hz := 440.0 * pow(2.0, (m - 69) / 12.0)
			var far: float = absf(_semis(hz, own)) + x[1] + (maxf(0.0, APART - absf(_semis(hz, tone))) if tone > 0.0 else 0.0)
			if hz >= lowest and hz <= KICK_HZ[1] and far < least:
				least = far
				best = hz
			m += 12
	return best


## Seconds from one kick to the next, usually.
static func _kick_gap(song: Dictionary) -> float:
	var gaps := []
	for key in ["pattern", "patternB"]:
		var k := _kicks_of(song.tracks.drums.get(key))
		for i in k.size():
			gaps.append(k[i + 1] - k[i] if i + 1 < k.size() else k[0] + 16 - k[i])
	gaps.sort()
	return float(gaps[gaps.size() >> 1] if not gaps.is_empty() else 16) * 15.0 / float(song.bpm)


static func share_lows(g: SongGen, song: Dictionary) -> void:
	var rolls := []
	for i in 9:
		rolls.append(g.r())
	if not _has(song, "drums"):
		return
	var fx: Dictionary = song.fx
	var light := LIGHT if song.family == "ambient" else 1.0
	var drums: Dictionary = song.tracks.drums
	var bass: Dictionary = song.tracks.bass
	var tone := bass_tone(song)
	var heavy: bool = fx.bass == "heavy"
	if _kicks_of(drums.pattern).is_empty() and _kicks_of(drums.get("patternB")).is_empty():
		return
	var table: Dictionary = SongGen.tables().mix.kicks
	var measured: Array = table.get(_preset(drums), table[""])
	var own := float(measured[0])
	var ring := float(measured[1])
	var beats: Array = song.form.filter(func(f): return _plays(f, "drums"))
	var bars := 0.0
	var bare := 0.0
	for f in beats:
		bars += f.bars
		if not _plays(f, "bass"):
			bare += f.bars
	var alone := bare / bars

	# 1. The kick fits the key, and is short enough to be out of the way.
	var kick := own
	if drums.get("kit") is Dictionary and drums.kit.get("tune") is Dictionary:
		if rolls[0] < TUNED:
			kick = SongGen.rnd(kick_pitch(int(song.key.root), own, tone, HEAVY_FROM if heavy else (DEEP_FROM if own < KICK_HZ[0] else KICK_HZ[0])), 2)
		var notes: Array = bass.pattern + (bass.patternB if bass.get("patternB") != null else [])
		var count := 0
		for b in notes:
			count += b.filter(func(e): return e != null).size()
		var busy := tone > 0.0 and float(count) / notes.size() >= 5.0
		var most := maxf(RING_LEAST, minf(RING_MOST, RING * _kick_gap(song)) * (SHORT_BUSY if busy else 1.0) * (LONELY if alone > 0.5 else 1.0))
		var k := clampf(most / ring, HALF, 1.0)
		drums.kit.tune.kick = SongGen.rnd(kick, 2)
		if k < 0.97:
			drums.kit.tune.ring = SongGen.rnd(k, 2)
		if fx.parts.has("drums"):
			fx.parts.drums.trim = SongGen.rnd(float(fx.parts.drums.trim) - PER_SEMITONE * maxf(0.0, _semis(kick, own)), 1)
	if _sample(drums) != "" and table.has(NoteRanges.sampled(_sample(drums))):
		kick = float(table[NoteRanges.sampled(_sample(drums))][0])

	# 2. Who has the bottom, and the cuts that go with it.
	if tone > 0.0:
		var close := absf(_semis(tone, kick)) < CLOSE
		var owner := "bass" if heavy or tone < kick else "kick"
		if close and not heavy and rolls[1] < SWAP:
			owner = "bass" if owner == "kick" else "kick"
		fx.low = {"owner": owner}
		var other := "bass" if owner == "kick" else "drums"
		var mine := "drums" if owner == "kick" else "bass"
		var eq := {"drums": {}, "bass": {}}
		eq[other].lowFreq = SongGen.js_round(clampf((kick if other == "bass" else minf(kick, tone)) * 1.5, 50.0, 100.0))
		eq[other].low = SongGen.rnd(-light * _between(BOTTOM, rolls[2]) * (0.7 if other == "bass" and close else 1.0), 1)
		var slot := tone * (2.0 if close else 1.0) if other == "bass" else kick * 2.0
		eq[mine].freq = SongGen.js_round(clampf(slot, 50.0, 180.0))
		eq[mine].mid = SongGen.rnd(-light * _between(SLOT, rolls[3]), 1)
		eq[mine].q = SLOT_Q
		# A bell that is free: a little less mud.
		var mud := {}
		var sum := 1e-9
		for p in PARTS:
			var loud = SongMix.loudness_of(song, p)
			if loud != null:
				mud[p] = float(loud) + float(Clarity._bands_of(song, p)[0])
				sum += pow(10.0, mud[p] / 10.0)
		var all := 10.0 * log(sum) / log(10.0)
		for p in ([other, mine] if absf(_semis(tone, kick)) >= FAR else [other]):
			var dip := light * (0.5 if p == "bass" and _sample(bass) != "" else 1.0) * clampf(TAKE * (mud[p] - (all - NEAR)), 0.0, MOST) if mud.has(p) else 0.0
			if dip < LEAST * light:
				continue
			eq[p].freq = SongGen.js_round(MUD_AT[p] * (0.9 + 0.2 * rolls[4]) / 10.0) * 10.0
			eq[p].mid = SongGen.rnd(-dip, 1)
			eq[p].erase("q")
		for p in ["drums", "bass"]:
			if fx.parts.has(p):
				fx.parts[p].eq = eq[p]
		if BRIGHT.has(_preset(bass)) and bass.kit.get("tune") is Dictionary:
			bass.kit.tune.bright = minf(float(bass.kit.tune.bright), BRIGHT_MOST)

		# 3. The bass's lows make way under each kick, and are back before the next.
		if rolls[5] < DIPS:
			fx.dip = {"amount": SongGen.rnd(light * _between(DIP, rolls[6]) * (DIP_OWNER if owner == "bass" else 1.0), 1),
				"freq": SongGen.js_round(clampf(tone * 1.6, 100.0, 150.0)), "release": SongGen.js_round(clampf(250.0 * _kick_gap(song), 60.0, 130.0))}

	# 4. A kick with no bass under it: lighter lows. The app plays no sections, so this is only heard on the website.
	var down := SongGen.rnd(-light * _between(LIGHTER_BY, rolls[8]), 1)
	for f in beats:
		if not _plays(f, "bass") and (alone > 0.5 or rolls[7] < LIGHTER * (0.5 if f.section == "chorus" else 1.0)):
			if not f.has("moves"):
				f.moves = []
			f.moves.append({"what": "low", "part": "drums", "points": [[0, down], [f.bars, down]]})
