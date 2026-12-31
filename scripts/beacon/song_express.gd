extends RefCounted
## How a song's notes move: slides, scoops, bends, falls and slow vibrato,
## written onto the finished parts once their sounds are chosen. The same as
## web/src/express.js, line for line, which says what each rule is for; each
## part draws from its own random stream (seed + "|moves-bass" and so on).
## tests/fixtures/song_gen.json keeps the two equal.

const NoteRanges := preload("res://scripts/beacon/note_ranges.gd")
## How freely a song's players bend: some hardly do.
const FEELS := [0.6, 0.8, 1.0, 1.0, 1.2, 1.4]


## `stream` is func(name) -> SongGen.
static func express_notes(song: Dictionary, stream: Callable) -> void:
	var feel: float = stream.call("moves").pick(FEELS)
	for role in ["bass", "lead", "pluck", "texture", "keys"]:
		var t: Dictionary = song.tracks[role]
		var sound := _sound_of(t)
		if float(t.level) <= 0.0 or NoteBends.reach(role, sound, bool(song.get("inTune", false))) == 0:
			continue
		var r: SongGen = stream.call("moves-" + role)
		match role:
			"bass": _bass(r, song, t, sound, feel)
			"lead": _lead(r, song, t, sound, feel)
			"pluck": _pluck(r, song, t, feel)
			"texture": _texture(r, song, t, feel)
			"keys": _keys(r, song, t, feel)
	if song.get("pad") is Dictionary and NoteBends.reach("pad", _sound_of(song.pad)) > 0:
		_pad(stream.call("moves-pad"), song, feel)


static func _sound_of(t: Dictionary) -> String:
	if str(t.get("sample", "")) != "":
		return NoteRanges.sampled(t.sample)
	return str(t.kit.preset) if t.get("kit") is Dictionary else ""


static func _family_of(role: String, sound: String) -> String:
	for e in KitSounds.CATALOG.get(role, []):
		if e[0] == sound:
			return e[1]
	return ""


## A pattern with every bar and note its own, `bars` long, so a move can be written on one of them.
static func _own_notes(pattern: Array, bars := 0) -> Array:
	var out := []
	for b in bars if bars > 0 else pattern.size():
		out.append(pattern[b % pattern.size()].map(func(e): return e.duplicate() if e else null))
	return out


static func _chorus_of(song: Dictionary) -> Array:
	return song.get("sections", {}).get("chorus", {}).get("progression", song.progression)


static func _deg(c: Variant) -> int:
	return int(c.get("d", 0)) if c is Dictionary else int(c)


## A line's notes in order: {b, s, e, x: scale steps from the key's home note, gap: 16ths to the next note,
## rest: 16ths of silence before it, by: scale steps from the note before}. The pattern goes round.
static func _line_of(pattern: Array, progression: Array, free: bool) -> Array:
	var out := []
	var long := 16 * pattern.size()
	for b in pattern.size():
		for s in pattern[b].size():
			var e = pattern[b][s]
			if e:
				out.append({"b": b, "s": s, "e": e, "x": (0 if free else _deg(progression[b % progression.size()])) + int(e.d) + 7 * int(e.get("o", 0)), "gap": 0, "rest": 0, "by": 0})
	for i in out.size():
		var n: Dictionary = out[i]
		var was: Dictionary = out[(i + out.size() - 1) % out.size()]
		var next: Dictionary = out[(i + 1) % out.size()]
		n.gap = posmod((next.b - n.b) * 16 + next.s - n.s, long)
		if n.gap == 0:
			n.gap = long
		var since := posmod((n.b - was.b) * 16 + n.s - was.s, long)
		n.rest = (since if since else long) - was.e.g
		n.by = n.x - was.x
	return out


## Which of `weights` the next number of `r` lands on.
static func _weighted(r: SongGen, weights: Array) -> int:
	var sum := 0.0
	for w in weights:
		sum += w
	var x := r.r() * sum
	var i := 0
	while i < weights.size() - 1 and x >= weights[i]:
		x -= weights[i]
		i += 1
	return i


static func _moves(e: Dictionary) -> bool:
	return e.has("slide") or e.has("bend") or e.has("vib")


static func _can_slide(n: Dictionary, most: int) -> bool:
	return n.by != 0 and absi(n.by) <= most and n.rest <= 3 and n.e.g >= 2


# ---------------------------------------------------------------- the bass

const BASS_WAYS := {
	"string": {"bend": 0.4, "fall": 0.55, "down": 3, "swoop": true},
	"synth": {"bend": 0.6, "fall": 0.35, "down": 4, "swoop": true},
	"soft": {"bend": 0.55, "fall": 0.35, "down": 2, "swoop": true},
	"wind": {"bend": 0.3, "fall": 0.55, "down": 1, "swoop": false},
}
const BASS_WAY := {
	"Rubber": "string", "Pluck": "string", "sample:contrabass": "string", "sample:contrabass_pizz": "string",
	"Engine": "synth", "Reed": "synth", "Octave": "synth", "Tar": "synth", "SynthKit": "synth", "sample:tuba": "wind", "sample:bassoon": "wind",
}


static func _bass(r: SongGen, song: Dictionary, t: Dictionary, sound: String, feel: float) -> void:
	var way: Dictionary = BASS_WAYS[BASS_WAY.get(sound, BASS_WAY.get(_family_of("bass", sound), "soft"))]
	var write := _slow_bass if song.family == "ambient" else _rolled_moves if song.family == "journey" else _riff_moves
	# Where each note is heard on this sound, and the room it has to move: a bass bends only where it's still heard as a pitch.
	var range := NoteRanges.sound_range("bass", sound)
	var room := {"range": range, "low": NoteRanges.bend_floor(range), "high": int(range.high), "sec": 15.0 / float(song.bpm), "key": song.key}
	var lined := func(pattern: Array, progression: Array) -> Array: return _bass_line(t, pattern, progression, room)
	t.pattern = write.call(r, _own_notes(t.pattern), lined, song.progression, way, feel, false)
	if t.get("patternB"):
		t.patternB = write.call(r, _own_notes(t.patternB), lined, _chorus_of(song), way, feel, true)


## The highest note a bass line is written on (G3, as in SongCompose).
const BASS_TOP := 55


static func _bass_line(t: Dictionary, pattern: Array, progression: Array, room: Dictionary) -> Array:
	var up: int = NoteRanges.place_line(NoteRanges.part_line("bass", t, pattern, progression, room.key, 2, room.sec), room.range).up
	var line := _line_of(pattern, progression, false)
	for n in line:
		n.chord = progression[n.b % progression.size()]
		n.room = room
		n.octave = 2 + int(n.e.get("o", 0))
		var own := BeaconMixer.chord_tone(room.key, n.chord, int(n.e.d), n.octave)
		n.at = NoteRanges.note_in_range(room.range, own + 12 * up, n.e.g * 0.95 * room.sec)
		n.lifts = own + 12 <= BASS_TOP and n.at + 12 >= room.low and n.at + 14 <= room.high # an octave up, with room to bend
	for i in line.size():
		line[i].joins = line[i].at >= room.low and line[(i + line.size() - 1) % line.size()].at >= room.low
	return line


## Whether a bass note has room to go `x` scale steps from where it is.
static func _fits(n: Dictionary, x: int) -> bool:
	var m: int = n.at + BeaconMixer.chord_tone(n.room.key, n.chord, int(n.e.d) + x, n.octave) - BeaconMixer.chord_tone(n.room.key, n.chord, int(n.e.d), n.octave)
	return n.at >= n.room.low and m >= n.room.low and m <= n.room.high


## Songs and grooves: the riff's own slide or scoop, the phrase ends, and the first beats after them.
static func _riff_moves(r: SongGen, pattern: Array, lined: Callable, progression: Array, way: Dictionary, feel: float, chorus: bool) -> Array:
	var line: Array = lined.call(pattern, progression)
	var most := 7 if way.swoop else 3
	var places := []
	for p in 32:
		var here := line.filter(func(n): return (n.b % 2) * 16 + n.s == p)
		var slides := here.filter(func(n): return n.joins and _can_slide(n, most))
		var scoops := here.filter(func(n): return n.e.g >= 2 and _fits(n, -1))
		if here.size() < 3:
			continue
		if slides.size() < 2:
			if scoops.any(func(n): return n.b % 4 >= 2):
				places.append({"slides": [], "scoops": scoops, "w": 0.5 if p % 16 == 0 else 1.0 if p % 8 == 0 else 0.6})
			continue
		var far := 0.0
		var long := 0.0
		for n in slides:
			far += absi(n.by)
			long += n.e.g
		far /= slides.size()
		long /= slides.size()
		places.append({"slides": slides, "scoops": [], "w": (2.0 if p % 8 == 0 else 1.5 if p % 4 == 0 else 1.0) * (2.0 if far >= 2.5 else 1.0) * (1.5 if long >= 3 else 1.0)})
	var turns := 2 if chorus or feel > 1.0 else 1
	while turns > 0 and not places.is_empty():
		turns -= 1
		var at: Dictionary = places.pop_at(_weighted(r, places.map(func(x): return x.w)))
		for n in at.scoops:
			if n.b % 4 >= 2:
				n.e.bend = [[0, -1], [1, 0]]
		if not at.scoops.is_empty(): # one such place is enough
			places = places.filter(func(x): return x.scoops.is_empty())
		for n in at.slides:
			n.e.slide = 1.5 if n.e.g >= 4 and r.r() < 0.5 else 1
	for end: int in ([1, 3, 5, 7] if chorus and feel > 0.7 else [3, 7]):
		if end % 4 == 1 and r.r() < 0.5:
			continue
		var near := line.filter(func(n): return (n.b == end or (n.b == end - 1 and n.s >= 8)) and not (n.b == end and n.s >= 13))
		if near.is_empty() or r.r() >= minf(1.0, 0.85 * feel):
			continue
		var high := near.filter(func(x): return _fits(x, 1))
		if not high.is_empty():
			near = high
		var n: Dictionary = near[0]
		for x in near:
			if mini(8, x.gap) > mini(8, n.gap):
				n = x
		if n.gap < 4: # a busy line leaves out a passing note to make the room
			var k := _index_of(line, n) + 1
			if k >= line.size():
				continue
			var next: Dictionary = line[k]
			if next.b != n.b or next.s % 4 == 0 or next.s >= 13 or _moves(next.e) or n.gap + next.gap > 8:
				continue
			pattern[next.b][next.s] = null
			line.remove_at(k)
			n.gap += next.gap
			if k < line.size():
				line[k].by = line[k].x - n.x
		if not _fits(n, 1): # too low to bend: up an octave there instead, if it isn't the bar's first
			if n.s == 0 or not n.lifts:
				continue
			n.e.o = int(n.e.get("o", 0)) + 1
			n.at += 12
		n.e.g = maxi(int(n.e.g), mini(8, n.gap))
		_end_phrase(r, n, way, chorus)
	for n in line:
		if n.s == 0 and n.b % 4 == 0 and not _moves(n.e) and n.joins and _can_slide(n, most) and r.r() < 0.6 * feel:
			n.e.slide = 1
	var plain := line.filter(func(n): return not _moves(n.e) and n.s % 8 == 0 and n.e.g >= 3 and n.b % 4 == 2 and _fits(n, -1))
	if line.filter(func(n): return _moves(n.e)).size() < 3:
		for n in plain:
			n.e.bend = [[0, -1], [1, 0]]
	if way.swoop:
		_swoop(line)
	return pattern


static func _index_of(line: Array, n: Dictionary) -> int:
	for i in line.size():
		if is_same(line[i], n):
			return i
	return -1


## The end of a phrase: the note goes up a step (further, for a synth in a chorus) and comes back, or falls away. One with no room to fall goes up.
static func _end_phrase(r: SongGen, n: Dictionary, way: Dictionary, chorus: bool) -> void:
	var e: Dictionary = n.e
	var roll := r.r()
	var far := r.r()
	if roll >= way.bend + way.fall:
		return
	var down := 0
	for x: int in [7 if chorus and far < 0.4 and way.down >= 3 else int(way.down), int(way.down), 2, 1]:
		if _fits(n, -x):
			down = x
			break
	if (roll < way.bend or down == 0) and e.g >= 4:
		var up := 4 if chorus and way.down >= 4 and far < 0.4 and _fits(n, 4) else 1 if far < 0.75 or not _fits(n, 2) else 2
		if e.has("slide"):
			e.slide = 1
		e.bend = [[1, 0], [2.5, up], [e.g - 0.5, 0]] if e.g < 5 else [[1, 0], [2, up], [e.g - 1.5, up], [e.g - 0.5, 0]]
	elif down > 0:
		if e.has("slide"):
			e.slide = 1
		e.bend = [[maxi(1, e.g - 2), 0], [e.g, -down]]


## The last note before a bigger section goes up an octave as it sounds (`turn`), or down one or up a fifth if there's no room.
static func _swoop(line: Array) -> void:
	var n: Dictionary = line[-1]
	if n.b < 7 or n.e.g < 2:
		return
	for to in [7, -7, 4]:
		if _fits(n, to):
			n.e.turn = [[maxi(0, n.e.g - 3), 0], [n.e.g, to]]
			return


## Journeys: one place in the running sequence slides, every other bar or every fourth.
static func _rolled_moves(r: SongGen, pattern: Array, lined: Callable, progression: Array, way: Dictionary, feel: float, chorus: bool) -> Array:
	var line: Array = lined.call(pattern, progression)
	var every := 2 if chorus and feel > 0.7 else 4
	for at in range(every - 1, -1, -1):
		var spots := line.filter(func(n): return n.b % every == at and n.joins and n.by != 0 and absi(n.by) <= (7 if way.swoop else 3) and n.rest <= 3)
		if spots.is_empty():
			continue
		var s: int = spots[_weighted(r, spots.map(func(n): return absi(n.by) * (2.0 if n.s >= 8 else 1.0)))].s
		for n in line:
			if n.b % every == at and n.s == s and n.joins and n.by != 0:
				n.e.slide = minf(1.0, n.e.g * 0.75)
		return pattern
	var high := line.filter(func(n): return _fits(n, -1)) # nothing can slide: a high note scoops up from the step below
	if not high.is_empty():
		var one: Dictionary = high[int(floorf(r.r() * high.size()))]
		for n in high:
			if n.b % every == one.b % every and n.s == one.s:
				n.e.bend = [[0, -1], [minf(1.0, n.e.g * 0.75), 0]]
	return pattern


## Ambient: held notes that arrive slowly from the one before, and a little vibrato.
static func _slow_bass(r: SongGen, pattern: Array, lined: Callable, progression: Array, way: Dictionary, feel: float, _chorus: bool) -> Array:
	for n in lined.call(pattern, progression):
		if n.e.g < 4:
			continue
		if n.joins and n.by != 0 and absi(n.by) <= (5 if way.swoop else 3) and n.rest <= 3 and r.r() < 0.45 * feel:
			n.e.slide = r.pick([2, 3])
		elif not n.joins and _fits(n, -1) and r.r() < 0.45 * feel:
			n.e.bend = [[0, -1], [2, 0]]
		elif _fits(n, 0) and r.r() < 0.2 * feel:
			n.e.vib = 0.12
	return pattern


# ---------------------------------------------------------------- the lead

const OWN_VIBRATO := ["Flute", "Reed Lead", "Ribbon Lead", "Song Lead", "SynthKit"]


static func _lead(r: SongGen, song: Dictionary, t: Dictionary, sound: String, feel: float) -> void:
	var wind := sound.begins_with("sample:")
	var how := {"wind": wind, "slow": 2 if song.family == "ambient" else 1, "still": not wind and not OWN_VIBRATO.has(_family_of("lead", sound)), "sec": 15.0 / float(song.bpm)}
	var free: bool = t.get("free", false)
	t.pattern = _write_lead(r, _own_notes(t.pattern), song.progression, 2.0 if song.family == "ambient" else 2.5, free, how, feel)
	if not t.get("patternB"):
		return
	var before: Array = t.patternB
	t.patternB = _write_lead(r, _own_notes(before), _chorus_of(song), 4.0, free, how, feel)
	if not t.get("patternLast"):
		return
	# The last chorus does what the others do where its notes are the same, and its own on the rest.
	var last := _own_notes(t.patternLast)
	var fresh := []
	for b in last.size():
		for s in last[b].size():
			var e = last[b][s]
			if not e:
				continue
			var same = before[b][s] if b < before.size() else null
			if same and same.d == e.d and same.g == e.g:
				last[b][s] = t.patternB[b][s].duplicate()
				last[b][s].v = e.v
			elif e.g >= 4:
				fresh.append([b, s])
	for n in _line_of(last, _chorus_of(song), false):
		if fresh.has([n.b, n.s]) and r.r() < 0.6 * feel:
			_lead_move(r, n, how)
	t.patternLast = last


static func _write_lead(r: SongGen, pattern: Array, progression: Array, much: float, free: bool, how: Dictionary, feel: float) -> Array:
	var line := _line_of(pattern, progression, free)
	var top := -1000
	for n in line:
		top = maxi(top, n.x)
	var left := mini(int(SongGen.js_round(much * feel)), maxi(1, int(floorf(line.size() * 0.2))))
	var taken := {}
	while left > 0:
		left -= 1
		var spots := []
		var any := false
		for i in line.size():
			var n: Dictionary = line[i]
			if taken.has(i) or taken.has(i - 1) or taken.has(i + 1) or n.e.g < 2:
				spots.append(0.0)
				continue
			any = true
			spots.append((2.0 if n.s % 8 == 0 else 1.5 if n.s % 4 == 0 else 1.0) * (2.0 if n.e.g >= 4 else 1.0) * (1.5 if n.x == top else 1.0) * (1.5 if n.gap - n.e.g >= 2 else 1.0))
		if not any:
			break
		var i := _weighted(r, spots)
		taken[i] = true
		_lead_move(r, line[i], how)
	return pattern


## One note of a tune: slides in, scoops up from the step below, bends up a step and back, falls away at the end of a phrase, or shakes slowly.
static func _lead_move(r: SongGen, n: Dictionary, how: Dictionary) -> void:
	var e: Dictionary = n.e
	var wind: bool = how.wind
	var slow: int = how.slow
	var odds := [
		(1.0 if wind else 2.0) if n.by != 0 and absi(n.by) <= (2 if wind else 4) and n.rest <= 1 else 0.0,
		3.0 if wind else 2.0,
		1.5 if e.g >= 5 and not wind else 0.0,
		2.0 if n.gap - e.g >= 2 and e.g >= 3 else 0.0,
		1.5 if how.still and e.g * how.sec >= 0.9 else 0.0,
	]
	var len := minf(e.g / 2.0, (0.75 if wind else 1.0) * slow)
	match _weighted(r, odds):
		0: e.slide = len
		1: e.bend = [[0, -1], [len, 0]]
		2: e.bend = [[1, 0], [1 + slow, 1], [2 + slow, 1], [mini(int(e.g), 2 + 2 * slow), 0]]
		3: e.bend = [[e.g - 1.5, 0], [e.g, -1 if wind else -2]]
		_: e.vib = 0.18


# ---------------------------------------------------------------- the pluck

static func _pluck(r: SongGen, song: Dictionary, t: Dictionary, feel: float) -> void:
	var journey: bool = song.family == "journey"
	var free: bool = t.get("free", false)
	t.pattern = _write_pluck(r, _own_notes(t.pattern), song.progression, 1.0 if journey else 1.5, free, feel)
	if t.get("patternB"):
		t.patternB = _write_pluck(r, _own_notes(t.patternB), _chorus_of(song), 1.0 if journey else 2.5, free, feel)


static func _write_pluck(r: SongGen, pattern: Array, progression: Array, much: float, free: bool, feel: float) -> Array:
	var line := _line_of(pattern, progression, free)
	for _i in int(SongGen.js_round(much * feel)):
		var spots := line.map(func(n): return 0.0 if _moves(n.e) or n.gap < 2 else (3.0 if n.gap >= 4 else 1.0) * (1.5 if n.s % 4 == 0 else 1.0))
		if not spots.any(func(w): return w > 0.0):
			break
		var n: Dictionary = line[_weighted(r, spots)]
		n.e.bend = [[1, 0], [1.75, 1], [2.75, 1], [3.5, 0]] if n.gap >= 4 and r.r() < 0.45 else [[0, -1], [1, 0]]
	return pattern


# ---------------------------------------------------------------- held sounds: one note at a time

static func _texture(r: SongGen, song: Dictionary, t: Dictionary, feel: float) -> void:
	var free: bool = t.get("free", false)
	t.pattern = _write_texture(r, _own_notes(t.pattern, 0 if free else 8), song.progression, 1, free, feel)
	if t.get("patternB"):
		t.patternB = _write_texture(r, _own_notes(t.patternB, 8), _chorus_of(song), 2, free, feel)


static func _write_texture(r: SongGen, pattern: Array, progression: Array, much: int, free: bool, feel: float) -> Array:
	var line := _line_of(pattern, progression, free)
	for n in line:
		if n.by != 0 and absi(n.by) <= 7 and n.rest <= 0 and n.e.g >= 6 and n.s == 8 and r.r() < 0.35 * feel:
			n.e.slide = 2
	var long := line.filter(func(n): return n.e.g >= 12 and not _moves(n.e))
	while much > 0 and not long.is_empty():
		much -= 1
		var n: Dictionary = long.pop_at(int(floorf(r.r() * long.size())))
		if r.r() < 0.7 * feel:
			n.e.bend = [[6, 0], [8, 1], [12, 1], [15, 0]]
	return pattern


static func _keys(r: SongGen, song: Dictionary, t: Dictionary, feel: float) -> void:
	var slow := 2 if song.family == "ambient" else 1
	t.pattern = _write_keys(r, _own_notes(t.pattern, 8), song.progression, 1.5, slow, feel)
	if t.get("patternB"):
		t.patternB = _write_keys(r, _own_notes(t.patternB, 8), _chorus_of(song), 2.5, slow, feel)


static func _write_keys(r: SongGen, pattern: Array, progression: Array, much: float, slow: int, feel: float) -> Array:
	var hits := []
	for b in pattern.size():
		for s in pattern[b].size():
			if pattern[b][s] and pattern[b][s].g >= 2:
				hits.append([b, s, pattern[b][s]])
	var left := int(SongGen.js_round(much * feel))
	while left > 0 and not hits.is_empty():
		left -= 1
		var hit: Array = hits.pop_at(int(floorf(r.r() * hits.size())))
		var e: Dictionary = hit[2]
		var roll := r.r()
		if hit[1] + e.g >= 15 and e.g >= 4 and roll < 0.5 and _chord_moves(progression, hit[0]):
			e.to = 2 * slow
		else:
			e.tone = 1 if roll < 0.7 else 0
			e.bend = [[0, 1], [2 * slow, 1], [3.5 * slow, 0]] if e.g >= 6 else [[0, -1], [0.75, 0]]
	return pattern


## Whether the chord changes after bar `b`.
static func _chord_moves(progression: Array, b: int) -> bool:
	return JSON.stringify(progression[b % progression.size()]) != JSON.stringify(progression[(b + 1) % progression.size()])


static func _pad(r: SongGen, song: Dictionary, feel: float) -> void:
	var bars := []
	bars.resize(8)
	var open := [0, 1, 2, 3, 4, 5, 6, 7]
	for _i in int(SongGen.js_round(1.7 * feel)):
		var b: int = open.pop_at(int(floorf(r.r() * open.size())))
		if _chord_moves(song.progression, b):
			bars[b] = {"to": r.pick([3, 4, 6])}
		else:
			bars[b] = {"tone": r.pick([1, 2, 0]), "bend": [[2, 0], [6, 1], [11, 1], [15, 0]]}
	song.pad.moves = bars
