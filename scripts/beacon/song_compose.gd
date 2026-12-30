extends RefCounted
## How a song's parts are written: the tune, and (as the generator grows) the
## parts that answer it. The same as web/src/compose.js, line for line: SongGen
## picks the family, chords, form and sounds first; this then writes the notes,
## each part from its own random stream (seed + "|lead" and so on).
## tests/fixtures/song_gen.json keeps the two equal.

## When a motif's notes start in its bar: [calm, busy] choices.
const LEAD_RHYTHMS := {
	"song": [[[0, 4, 8], [0, 6, 8], [4, 8, 12], [0, 8, 12]], [[0, 3, 6, 8, 12], [0, 2, 4, 8, 10], [2, 4, 6, 8, 12], [0, 4, 6, 8, 14], [0, 3, 4, 8, 11]]],
	"groove": [[[0, 3, 8], [0, 6, 10], [4, 7, 10]], [[0, 3, 6, 10], [2, 3, 6, 8, 11], [0, 3, 6, 8, 11], [0, 2, 6, 8, 14]]],
	"journey": [[[0, 8], [0, 6], [0, 12]], [[0, 6, 12], [0, 3, 6, 12], [0, 6, 8, 12]]],
	"ambient": [[[0, 8], [0, 6], [4, 12], [0, 10]], [[0, 8], [0, 6], [4, 12], [0, 10]]],
}
## Longest note, in steps.
const LEAD_HOLD := {"song": 5, "groove": 3, "journey": 8, "ambient": 14}
## What each bar of a tune does (see compose.js TUNES): "a" the idea, "m" the idea
## changed in one way, "^" the idea moved up to the high point, "h" and "H" its
## first half, the second time higher, "2" that half twice in one bar, "o" an
## open ending, "c" a firm one, a number that bar again, "" a rest.
const TUNES := {
	"answer": {
		"verse": [["a", "", "m", "o", 0, 1, "^", "c"], ["a", "m", "", "o", 0, 1, "^", "c"], ["", "a", "m", "o", 0, 1, "^", "c"], ["a", "", "^", "o", 0, 1, "m", "c"]],
		"chorus": [["a", "m", "a", "o", 0, 1, "^", "c"], ["a", "a", "m", "o", 0, 1, "^", "c"], ["a", "m", "^", "o", 0, 1, "m", "c"]],
	},
	"build": {
		"verse": [["a", "", "m", "", "h", "H", "2", "c"]],
		"chorus": [["a", "o", "m", "o", "h", "H", "2", "c"]],
	},
}
## How often a family's songs build; the others answer.
const BUILD_ODDS := {"song": 0.4, "groove": 0.4, "journey": 0.0}
const AMBIENT_PLANS := [["a", "", "^", "o"], ["a", "^", "o", ""], ["^", "", "o", ""]]
const CLOSINGS := [[0, 4, 8], [0, 2, 4], [4, 8], [0, 6, 8]]


## Writes the notes of every part this script knows. `stream` is func(name) -> SongGen.
static func compose(song: Dictionary, stream: Callable) -> void:
	_compose_lead(stream.call("lead"), song)
	_compose_bass(stream.call("bass"), song)
	_make_room(song)
	_shape_form(stream.call("form"), song)
	_fill_opening(stream.call("opening"), song)
	# A groove leans: its off-beat 16ths come a little late (8 to 16% of a 16th,
	# about 10 to 20 ms). The other families stay straight.
	if song.family == "groove":
		song.swing = SongGen.rnd(0.08 + stream.call("swing").r() * 0.08, 2)


static func _chord_deg(c: Variant) -> int:
	return int(c.get("d", 0)) if c is Dictionary else int(c)


static func _bar() -> Array:
	var a := []
	a.resize(16)
	return a


# ---------------------------------------------------------------- the tune

static func _compose_lead(g: SongGen, song: Dictionary) -> void:
	var t: Dictionary = song.tracks.lead
	var fam: String = song.family if LEAD_RHYTHMS.has(song.family) else "song"
	var verse := _lead_motif(g, fam, song.energy)
	var chorus := _lead_motif(g, fam, float(song.energy) + 0.2)
	if g.r() < 0.5:
		chorus.at = verse.at
	if chorus.at.size() != chorus.steps.size():
		chorus.steps = _lead_contour(g, chorus.at.size())
	var short := fam != "ambient" and g.r() < 0.25
	var hold: int = 2 if short else LEAD_HOLD[fam]
	var verse_top := 76 + int(floorf(g.r() * 4))
	var chorus_top := verse_top + 2 + int(floorf(g.r() * 3))
	var plans: Dictionary = TUNES["build" if fam != "ambient" and g.r() < BUILD_ODDS[fam] else "answer"]
	t.pattern = _lead_tune(g, song.key, song.progression, g.pick(AMBIENT_PLANS if fam == "ambient" else plans.verse), verse, verse_top, hold)
	t.patternB = _lead_tune(g, song.key, song.sections.chorus.progression, g.pick(plans.chorus), chorus, chorus_top, hold)
	t.lift = 0


static func _lead_motif(g: SongGen, fam: String, energy: float) -> Dictionary:
	var at: Array = g.pick(LEAD_RHYTHMS[fam][0 if energy < 0.5 else 1])
	return {"at": at, "steps": _lead_contour(g, at.size())}


static func _lead_contour(g: SongGen, n: int) -> Array:
	var shape: String = g.pick(["arch", "arch", "rise", "fall", "dip"])
	var out := [0]
	for i in range(1, n):
		var early := i <= n / 2.0
		var dir := 1
		if shape == "fall" or (shape != "rise" and (shape == "arch") != early):
			dir = -1
		var size := 0
		if g.r() >= 0.12:
			size = 1 if g.r() < 0.7 else 2
		out.append(out[i - 1] + dir * size)
	return out


static func _is_chord_tone(x: int, c: int) -> bool:
	return posmod(x - c, 7) in [0, 2, 4]


static func nearest_chord_tone(x: int, c: int) -> int:
	for k in [0, -1, 1, -2, 2]:
		if _is_chord_tone(x + k, c):
			return x + k
	return x


static func _chord_tone_below(x: int, c: int) -> int:
	x -= 1
	while not _is_chord_tone(x, c):
		x -= 1
	return x


static func _chord_tone_above(x: int, c: int) -> int:
	x += 1
	while not _is_chord_tone(x, c):
		x += 1
	return x


static func _nearest_degree(x: int, d: int) -> int:
	var up := posmod(d - x, 7)
	return x + up if up <= 3 else x + up - 7


## The idea's first half: its notes before the middle of the bar, two at least.
static func _first_half(motif: Dictionary) -> Dictionary:
	var n: int = motif.at.filter(func(s): return s < 8).size()
	if n > 1:
		return {"at": motif.at.slice(0, n), "steps": motif.steps.slice(0, n)}
	return {"at": [motif.at[0], motif.at[0] + 2], "steps": motif.steps.slice(0, 2)}


## An idea coming back with one thing changed: {at, steps, up: scale steps to move it}.
static func _changed_idea(g: SongGen, motif: Dictionary) -> Dictionary:
	var at: Array = motif.at
	var steps: Array = motif.steps
	var n := at.size()
	var half := _first_half(motif)
	match g.pick(["move", "move", "end", "end", "half", "stretch", "shift"]):
		"end": # a new ending: its last note, or last two, go the other way
			var from := n - 2 if n > 3 else n - 1
			var way := -1 if steps[n - 1] > steps[from - 1] else 1
			var out := []
			for i in n:
				out.append(steps[i] if i < from else steps[from - 1] + way * (i - from + 1))
			return {"at": at, "steps": out, "up": 0}
		"half":
			return {"at": half.at, "steps": half.steps, "up": 0}
		"stretch":
			return {"at": half.at.map(func(s): return 2 * s), "steps": half.steps, "up": 0}
		"shift": # half a beat late
			var on := at.filter(func(s): return s < 14)
			return {"at": on.map(func(s): return s + 2), "steps": steps.slice(0, on.size()), "up": 0}
	return {"at": at, "steps": steps, "up": 1 if g.r() < 0.6 else -1}


## A tune, one bar for each entry of its plan (see compose.js leadTune).
static func _lead_tune(g: SongGen, key: Dictionary, progression: Array, plan: Array, motif: Dictionary, top_midi: int, hold: int) -> Array:
	var chord := []
	var peak_bar := -1
	for b in plan.size():
		chord.append(_chord_deg(progression[b % progression.size()]))
		if peak_bar < 0 and plan[b] is String and plan[b] in ["^", "2"]:
			peak_bar = b
	var high: int = motif.steps.max()
	var half := _first_half(motif)
	var peak := 14
	while BeaconMixer.degree_to_midi(key, peak, 4) > top_midi or not _is_chord_tone(peak, chord[peak_bar]):
		peak -= 1
	var under: int = g.pick([2, 3])
	var low := peak - high - under
	var ends := {"o": g.pick(CLOSINGS)}
	ends.c = g.pick(CLOSINGS)
	var bars := []
	var last := peak - under - 1
	for b in plan.size():
		var c: int = chord[b]
		if not plan[b] is String:
			var same: Dictionary = bars[int(plan[b])]
			if not same.at.is_empty():
				last = same.notes[-1]
			bars.append(same)
			continue
		var what: String = plan[b]
		if what == "":
			bars.append({"at": [], "notes": [], "gate": []})
			continue
		var ending := what == "o" or what == "c"
		var at: Array
		var notes := []
		var top := -1
		if ending:
			at = ends[what]
			var end := nearest_chord_tone(last - 2, c)
			if what == "c":
				end = _nearest_degree(last - 1, 0 if _is_chord_tone(0, c) else c)
			elif posmod(end - c, 7) == 0:
				end = end + 2 if end + 2 < peak else end - 3
			end += -7 if end >= peak else (7 if end < peak - 8 else 0)
			for i in at.size():
				notes.append(end if i == at.size() - 1 else last + int(float((end - last) * (i + 1)) / at.size()))
		elif what == "2":
			var h: int = half.steps.max()
			var to: Array = half.steps.map(func(s): return peak - h + int(s))
			at = half.at + half.at.map(func(s): return s + 8)
			notes = to.map(func(x): return x - 2) + to
			top = to.size() + half.steps.find(h)
		elif what == "^":
			at = motif.at
			notes = motif.steps.map(func(s): return peak - high + int(s))
			top = motif.steps.find(high)
		else:
			var idea: Dictionary
			if what == "m":
				idea = _changed_idea(g, motif)
			elif what == "a":
				idea = {"at": motif.at, "steps": motif.steps, "up": 0}
			else:
				idea = {"at": half.at, "steps": half.steps, "up": 1 if what == "H" else 0}
			at = idea.at
			notes = idea.steps.map(func(s): return low + int(s) + int(idea.up))
		var n := at.size()
		var gate := []
		var firm := []
		for i in n:
			var longest := maxi(8, hold) if i == n - 1 and ending else hold
			gate.append(mini(longest, (16 if i == n - 1 else int(at[i + 1])) - int(at[i])))
			firm.append(at[i] % 8 == 0 or i == n - 1 or (not ending and (at[i] % 4 == 0 or gate[i] >= 4)))
		var drawn := notes.duplicate()
		for i in n:
			if i == top:
				notes[i] = peak
				continue
			if not firm[i] or (ending and i == n - 1): # (an ending is already where it belongs)
				continue
			notes[i] = nearest_chord_tone(notes[i], c)
			if i > 0 and not ending and notes[i] == notes[i - 1] and drawn[i] != drawn[i - 1]:
				notes[i] = _chord_tone_above(notes[i], c) if drawn[i] > drawn[i - 1] else _chord_tone_below(notes[i], c)
			if notes[i] >= peak:
				notes[i] = _chord_tone_below(peak, c)
			var from: int = notes[i - 1] if i > 0 else last
			while from - notes[i] > 5:
				notes[i] = _chord_tone_above(notes[i], c)
			while notes[i] - from > 5:
				notes[i] = _chord_tone_below(notes[i], c)
			if notes[i] >= peak:
				notes[i] = _chord_tone_below(peak, c)
			while notes[i] < peak - 8:
				notes[i] = _chord_tone_above(notes[i], c)
		for i in n:
			if firm[i] or i == top:
				continue
			var from: int = notes[i - 1] if i > 0 else last
			var to: int = notes[i + 1]
			if absi(notes[i] - from) > 2 or absi(notes[i] - to) > 2 or (notes[i] == from and from == to):
				notes[i] = from - 1 if to == from else from + signi(to - from)
			notes[i] = clampi(notes[i], peak - 8, peak - 1)
		last = notes[n - 1]
		bars.append({"at": at, "notes": notes, "gate": gate})
	var out := []
	for b in bars.size():
		var bar := _bar()
		for i in bars[b].at.size():
			var s: int = bars[b].at[i]
			var height := clampf(1.0 - (peak - bars[b].notes[i]) / 8.0, 0.0, 1.0)
			bar[s] = {"d": bars[b].notes[i] - chord[b], "o": 0, "v": SongGen.rnd(0.6 + (0.1 if s % 8 == 0 else (0.05 if s % 4 == 0 else 0.0)) + 0.2 * height), "g": bars[b].gate[i]}
		out.append(bar)
	return out


# ---------------------------------------------------------------- the bass

## Two-bar bass rhythms, [first bar, its answer]: calm, middling and busy songs,
## and grooves that hold or move (see compose.js BASS_RHYTHMS).
const BASS_RHYTHMS := {
	"song": [
		[[[0, 8], [0, 10]], [[0, 6, 8], [0, 8, 14]], [[0, 10], [0, 8, 12]], [[0, 6], [0, 10, 14]], [[0, 12], [0, 8, 14]], [[0, 8, 10], [0, 6]]],
		[[[0, 3, 8], [0, 3, 8, 14]], [[0, 6, 8, 14], [0, 6, 10]], [[0, 4, 6, 8], [0, 8, 10, 14]], [[0, 6, 10], [0, 6, 10, 12]], [[0, 3, 6, 10], [0, 3, 10, 14]], [[0, 2, 8, 10], [0, 2, 8, 14]], [[0, 8, 11], [0, 3, 8, 11, 14]]],
		[[[0, 2, 6, 8, 10, 14], [0, 2, 6, 10, 11, 14]], [[0, 3, 6, 8, 11, 14], [0, 3, 6, 10, 12]], [[0, 2, 4, 6, 8, 10, 12, 14], [0, 2, 4, 6, 8, 10, 14]], [[0, 3, 6, 10, 11], [0, 3, 6, 10, 14]], [[0, 2, 3, 8, 10, 14], [0, 2, 3, 6, 8, 11, 14]], [[0, 6, 7, 10, 14], [0, 6, 7, 12, 14]]],
	],
	"groove": [
		[[[0, 8, 10], [0, 8, 14]], [[0, 10], [0, 7, 10, 14]], [[0, 6, 10], [0, 6, 8, 14]], [[0, 10, 11], [0, 10, 14]], [[0, 7, 10], [0, 7, 8, 11]]],
		[[[0, 3, 6, 10], [0, 3, 10, 14]], [[0, 3, 8, 11], [0, 3, 8, 14]], [[0, 2, 7, 10], [0, 2, 10, 11, 14]], [[0, 6, 7, 10], [0, 6, 10, 13]], [[0, 3, 4, 10], [0, 3, 4, 8, 11, 14]]],
	],
}
## Which 16ths of each beat a journey's sequence takes. The kick has the first.
const ROLLS := [[1, 2, 3], [2, 3], [2], [1, 2], [1, 3]]
## What a riff plays besides the root, in scale steps from it.
const BASS_COLOURS := [[7], [4], [4, 7], [6, 7], [4, 6], [-3], [-1], [2, 4], [-1, 4]]
const BASS_LOW := 33
const BASS_HIGH := 55


## Verse and chorus: often one riff, busier in the chorus; otherwise the chorus gets its own.
static func _compose_bass(g: SongGen, song: Dictionary) -> void:
	var bass: Dictionary = song.tracks.bass
	var drums: Dictionary = song.tracks.drums
	var lead: Dictionary = song.tracks.lead
	var e := float(song.energy)
	var up := minf(1.0, e + 0.15)
	var riff := _bass_riff(g, song.family, e)
	var chorus := riff if g.r() < 0.6 else _bass_riff(g, song.family, up)
	var sings := float(lead.level) > 0.0
	bass.pattern = _bass_line(g, song, song.progression, drums.pattern.kick, lead.pattern if sings else [], e, riff)
	bass.patternB = _bass_line(g, song, song.sections.chorus.progression, drums.patternB.kick, lead.patternB if sings else [], up, chorus)


## A riff's own character: for every 16th of its two bars, which note it would play there and how long (see compose.js bassRiff).
static func _bass_riff(g: SongGen, fam: String, e: float) -> Dictionary:
	var colour: Array = g.pick(BASS_COLOURS)
	var rooted := 0.72 if fam == "journey" else 0.45 + 0.2 * g.r()
	var clipped := 0.15 + 0.5 * g.r()
	var hold := 8 if fam == "groove" or e < 0.4 else (5 if e < 0.65 else 3)
	var moves := g.r() < 0.45
	var roll: Array = g.pick(ROLLS)
	var notes := []
	for i in 32:
		var d: int = 0 if g.r() < rooted else g.pick(colour)
		if i % 4 == 0 and (d == 6 or d == -1):
			d = 0 # a seventh passes by; it doesn't sit on a beat
		notes.append({"d": d, "g": g.pick([1, 2]) if g.r() < clipped else hold})
	# A journey's sequence always has a note that moves.
	if fam == "journey" and not roll.any(func(k): return notes[4 + k].d != 0):
		notes[4 + int(roll[-1])].d = colour[0]
	return {"colour": colour, "notes": notes, "moves": moves, "roll": roll}


## The bass line, as many bars as the tune (see compose.js bassLine). `tune` is the lead's pattern, empty when the song has no lead.
static func _bass_line(g: SongGen, song: Dictionary, progression: Array, kick: Array, tune: Array, e: float, riff: Dictionary) -> Array:
	var fam: String = song.family
	var key: Dictionary = song.key
	var kicks := range(16).filter(func(i): return float(kick[i]) >= 0.5)
	var long := 8 if tune.is_empty() else tune.size()
	var bars: Array
	if fam == "ambient":
		bars = _held_bass(g)
	elif fam == "journey":
		bars = _rolled_bass(g, riff)
	else:
		bars = _riff_bass(g, fam, kicks, e, riff)
	# Each root goes in the octave nearest the last one, away from where the tune goes when there's a choice.
	var middle := 40 if riff.colour.has(7) else 43
	var octave := []
	var roots := []
	var sung := []
	for b in long:
		var c = progression[b % progression.size()]
		var first = null
		if not tune.is_empty():
			for n in tune[b]:
				if n != null:
					first = n
					break
		var last: int = roots[b - 1] if b else middle
		sung.append(BeaconMixer.chord_tone(key, c, int(first.d), 4 + int(first.o)) if first != null else null)
		var best := 0
		var least := INF
		for o in [0, -1, 1]:
			var m := BeaconMixer.chord_tone(key, c, 0, 2 + o)
			var cost := absi(m - last) + absi(m - middle) + (100 if m < BASS_LOW or m > BASS_HIGH else 0)
			if b and sung[b] != null and sung[b - 1] != null:
				if (sung[b] - sung[b - 1]) * (m - last) > 0:
					cost += 4
				if m != last and (sung[b] - m) % 12 == 0 and (sung[b - 1] - last) % 12 == 0:
					cost += 6
			if cost < least:
				least = cost
				best = o
		octave.append(best)
		roots.append(BeaconMixer.chord_tone(key, c, 0, 2 + best))
	var out := []
	for b in long:
		var c = progression[b % progression.size()]
		var half := b % 4
		var line: Array = bars[b % bars.size()].duplicate(true)
		var o: int = octave[b]
		var b2 := (b + 1) % long
		var away: int = _chord_deg(progression[b2 % progression.size()]) - _chord_deg(c) + 7 * (int(octave[b2]) - o)
		if fam == "song" or fam == "groove":
			var starts := []
			if not tune.is_empty():
				starts = range(16).filter(func(i): return tune[b][i] != null)
			# A busy tune: the bass drops the notes in its second half that the kick doesn't share.
			if starts.size() > 3:
				line = line.filter(func(h): return h[0] < 9 or kicks.has(h[0]) or g.r() < 0.5)
			var free: bool = b % 2 == 1 if tune.is_empty() else not starts.any(func(s): return s >= 8)
			var runs: bool = free and g.r() < (0.45 if tune.is_empty() else 0.8)
			if half == 3 or runs or (half == 1 and g.r() < 0.35):
				line = _step_into(line, _bass_way(away), runs)
		elif fam == "journey" and half == 3:
			line[-1][1] = _bass_way(away)[1]
		var bar := _bar()
		for i in line.size():
			var s: int = line[i][0]
			var until: int = line[i + 1][0] if i + 1 < line.size() else 16
			bar[s] = {"d": _bass_fit(key, c, o, line[i][1]), "o": o, "v": line[i][2], "g": mini(line[i][3], until - s)}
		out.append(bar)
	return out


## [step, scale steps from the root, velocity, longest gate].
static func _bass_hit(s: int, d: int, gate: int) -> Array:
	return [s, d, 0.9 if s == 0 else (0.85 if s % 4 == 0 else (0.78 if s % 2 == 0 else 0.72)), gate]


## Songs and grooves: the rhythm that sits best with the kick, with the riff's notes on it.
static func _riff_bass(g: SongGen, fam: String, kicks: Array, e: float, riff: Dictionary) -> Array:
	var choices: Array
	if fam == "groove":
		choices = BASS_RHYTHMS.groove[1 if riff.moves else 0]
	else:
		choices = BASS_RHYTHMS.song[0 if e < 0.4 else (1 if e < 0.65 else 2)]
	var pair: Array = choices[0]
	var best := -1.0
	for p in choices:
		var all: Array = p[0] + p[1]
		var score := float(all.filter(func(s): return kicks.has(s)).size()) / all.size() + 0.6 * g.r()
		if score > best:
			best = score
			pair = p
	var one := _bass_bar(pair[0], 0, kicks, riff)
	var two := _bass_bar(pair[1], 16, kicks, riff)
	if fam == "groove" and not riff.moves:
		one[0][3] = 8
		two[0][3] = 8
	var change := int(floorf(g.r() * 4))
	var three := _changed_bar(g, one, change, riff)
	var seven := _changed_bar(g, one, (change + 1 + int(floorf(g.r() * 2))) % 3, riff)
	return [one, two, three, two, one, two, seven, two]


## A riff's bar with one small change: a note left out, its last note moved, or one more at the end.
static func _changed_bar(g: SongGen, one: Array, change: int, riff: Dictionary) -> Array:
	var out := one.duplicate(true)
	if change == 0 and out.size() > 2:
		out.remove_at(1 + int(floorf(g.r() * (out.size() - 1))))
	elif change == 1:
		out[-1][1] = g.pick(riff.colour) if out[-1][1] == 0 else 0
	elif change == 2 and out[-1][0] < 13:
		out.append(_bass_hit(14, g.pick(riff.colour), 2))
	return out


## One bar of a riff. A note right beside an off-beat kick joins it; the answer
## (`from` 16) starts like the first bar and ends its own way.
static func _bass_bar(at: Array, from: int, kicks: Array, riff: Dictionary) -> Array:
	var steps := []
	for s in at:
		var to: int = s
		if s != 0 and not kicks.has(s):
			for k in [s - 1, s + 1]:
				if k % 4 != 0 and kicks.has(k):
					to = k
					break
		if not steps.has(to):
			steps.append(to)
	steps.sort()
	return steps.map(func(s):
		var n: Dictionary = riff.notes[s if s < 8 else from + s]
		return _bass_hit(s, 0 if s == 0 else n.d, n.g))


## Journeys: a running sequence between the kick's beats, with notes that move.
static func _rolled_bass(g: SongGen, riff: Dictionary) -> Array:
	var full := g.r() < 0.5 # the answer's last beat runs through
	var bars := []
	for b in 4:
		var line := []
		for i in 16:
			var roll: Array = ROLLS[0] if full and b % 2 == 1 and i >= 12 else riff.roll
			if not roll.has(i % 4):
				continue
			var n: Dictionary = riff.notes[(16 if b % 2 == 1 and i >= 8 else 0) + i % 8]
			line.append([i, 0 if i < 4 else n.d, 0.85 if i % 4 == roll[0] else 0.7, 2 if roll.size() == 1 else 1])
		bars.append(line)
	return bars


## Ambient: one held root a bar; or a second note low in the answer; or a shorter root with silence after it.
static func _held_bass(g: SongGen) -> Array:
	var kind := g.r()
	var at: int = g.pick([8, 10, 12])
	var d: int = g.pick([4, 7, -3])
	var bars := []
	for b in 4:
		if kind < 0.4 or (kind < 0.75 and b % 2 == 0):
			bars.append([[0, 0, 0.7, 16]])
		elif kind < 0.75:
			bars.append([[0, 0, 0.7, 16], [at, d, 0.6, 16]])
		elif b == 3:
			bars.append([[0, 0, 0.7, 10], [12, d, 0.55, 4]])
		else:
			bars.append([[0, 0, 0.7, 12]])
	return bars


## The last two notes on the way to a root `away` scale steps off: [two short of it, one short of it].
static func _bass_way(away: int) -> Array:
	if away > 4:
		away -= 7
	if away < -4:
		away += 7
	if away == 0:
		return [-2, -1]
	return [away - 2, away - 1] if away > 0 else [away + 2, away + 1]


## Ends a bar with a step into the next chord, or with a short run of two.
static func _step_into(line: Array, way: Array, run: bool) -> Array:
	var from := 12 if run else 13
	var kept := line.filter(func(h): return h[0] == 0 or h[0] < from)
	if run:
		kept.append(_bass_hit(12, way[0], 2))
	kept.append(_bass_hit(14, way[1], 2))
	return kept


## A riff note moved into the bass's range: by an octave, or to the fifth where the octave above would be too high.
static func _bass_fit(key: Dictionary, c: Variant, o: int, d: int) -> int:
	for x: int in ([7, 4] if d == 7 else ([d, d - 7] if d > 0 else [d, d + 7])):
		var m := BeaconMixer.chord_tone(key, c, x, 2 + o)
		if m >= BASS_LOW and m <= BASS_HIGH:
			return x
	return 0


# ---------------------------------------------------------------- lead and pluck

## Lead and pluck take turns: the pluck thins out and softens where the lead
## sings, and plays in full where it rests (see compose.js makeRoom).
static func _make_room(song: Dictionary) -> void:
	var lead: Dictionary = song.tracks.lead
	var pluck: Dictionary = song.tracks.pluck
	if float(lead.level) <= 0.0 or float(pluck.level) <= 0.0:
		return
	for k in ["pattern", "patternB"]:
		var bars := []
		for b in lead[k].size():
			var tune: Array = lead[k][b]
			var own: Array = pluck[k][b % pluck[k].size()]
			if not tune.any(func(e): return e != null):
				bars.append(own)
				continue
			var bar := _bar()
			for i in 16:
				var sings: bool = tune[i] != null
				if own[i] == null or (sings and song.family != "journey"):
					continue
				var e: Dictionary = own[i].duplicate()
				e.o = 0
				e.v = SongGen.rnd(float(e.v) * (0.6 if sings else 0.75))
				bar[i] = e
			bars.append(bar)
		pluck[k] = bars


# ---------------------------------------------------------------- contrast

## How loud each section's parts and pad are, against a chorus.
const SECTION_LEVEL := {"intro": 0.55, "verse": 0.75, "pre": 0.85, "chorus": 1.0, "bridge": 0.7, "break": 0.6, "outro": 0.8}
const SECTION_PAD := {"intro": 0.6, "verse": 0.7, "pre": 0.85, "chorus": 1.0, "bridge": 0.7, "break": 0.45, "outro": 0.8}
## Grooves keep steadier, and journeys already build by adding parts.
const STEADY_LEVEL := {"intro": 0.7, "verse": 0.85, "pre": 0.9, "chorus": 1.0, "bridge": 0.7, "break": 0.7, "outro": 0.8}


## Gives a song somewhere to go: a thin opening, a first verse that adds parts
## one at a time, full choruses, and one real drop (see compose.js shapeForm).
## The app loops the verse for now, so only the website plays this.
static func _shape_form(g: SongGen, song: Dictionary) -> void:
	var has := func(role: String) -> bool: return float(song.tracks[role].level) > 0.0
	var palette: Array = song.tracks.keys().filter(has)
	var tuned := ["keys", "texture", "pluck", "lead"].filter(has)
	var form: Array = song.form
	var level: Dictionary = STEADY_LEVEL if song.family in ["groove", "journey"] else SECTION_LEVEL
	var drop := _drop_at(form)
	var chorus_out: String = g.pick(palette)
	var last_chorus := _last_section(form, "chorus")
	var first_verse := -1
	for i in form.size():
		if form[i].section == "verse":
			first_verse = i
			break
	var opener: String = g.pick(tuned)
	for i in form.size():
		var f: Dictionary = form[i]
		var k: float = level[f.section]
		var layers: Dictionary = f.get("layers", {})
		var on := palette.filter(func(role): return float(layers.get(role, 0)) > 0.0)
		f.pad = SECTION_PAD["break" if i == drop else f.section]
		if i == drop:
			var alone: String = g.pick(tuned)
			var then: String = g.pick(tuned + (["bass"] if has.call("bass") else []))
			on = _uniq([alone, then] + (on if int(f.bars) >= 16 else []))
			f.enter = {}
			for role in on:
				if role != alone:
					f.enter[role] = 0.5
			if has.call("drums") and int(f.bars) >= 8 and song.family != "ambient":
				if not "drums" in on:
					on.append("drums")
				f.enter.drums = 0.75
		elif f.section == "intro":
			var next: String = g.pick(palette.filter(func(x): return x != opener))
			on = [opener, next]
			f.enter = {next: 0.5}
		elif i == first_verse:
			if not opener in on:
				on.push_front(opener)
			var first: Dictionary = form[0].layers
			var late := on.filter(func(x): return x != opener and x != "lead" and float(first[x]) <= 0.0)
			if "lead" in on and opener != "lead" and float(first.lead) <= 0.0:
				late.append("lead")
			var slots := [0.25, 0.5, 0.5] if int(f.bars) >= 16 else [0.5]
			f.enter = {}
			for n in late.size():
				if n > 0 or late.size() == 1:
					f.enter[late[n]] = slots[mini(maxi(n - 1, 0), slots.size() - 1)]
		elif f.section == "chorus":
			on = palette.filter(func(x): return i == last_chorus or palette.size() < 4 or x != chorus_out or x in on)
			f.erase("enter")
		var lineup := {}
		for x in song.tracks:
			lineup[x] = SongGen.rnd(k * (0.9 + 0.1 * g.r())) if x in on else 0
		f.layers = lineup


## How often a piece opens fuller, in the families that may. Journeys build slowly
## from almost nothing, and grooves are better opening thin.
const FULL_OPENING_ODDS := 0.4
const FULL_OPENERS := ["song", "ambient"]


## Lets some song and ambient pieces open with three or more parts, all from the
## first bar. The extra ones come from the section that follows, so the opening
## leads into it and never empties out. Has its own random stream, so the rest of the song
## stays as it was.
static func _fill_opening(g: SongGen, song: Dictionary) -> void:
	var intro: Dictionary = song.form[0]
	var next: Dictionary = song.form[1]
	if not FULL_OPENERS.has(song.family) or intro.section != "intro" or g.r() >= FULL_OPENING_ODDS:
		return
	var spare: Array = song.tracks.keys().filter(func(x): return float(next.layers[x]) > 0.0 and float(intro.layers[x]) <= 0.0)
	if spare.is_empty():
		return
	var level: float = intro.layers.values().max()
	for n in 1 + int(floorf(g.r() * spare.size())):
		var x: String = spare.pop_at(int(floorf(g.r() * spare.size())))
		intro.layers[x] = SongGen.rnd(level * (0.9 + 0.1 * g.r()))
		if next.has("enter"):
			next.enter.erase(x)
	intro.erase("enter")


static func _uniq(a: Array) -> Array:
	var out := []
	for x in a:
		if not x in out:
			out.append(x)
	return out


static func _last_section(form: Array, section: String) -> int:
	for i in range(form.size() - 1, -1, -1):
		if form[i].section == section:
			return i
	return -1


static func _drop_at(form: Array) -> int:
	var i := _last_section(form, "break")
	if i < 0:
		i = _last_section(form, "bridge")
	if i >= 0:
		return i
	i = _last_section(form, "chorus")
	var before: Dictionary = form[i - 1]
	var bars := 8 if int(before.bars) >= 16 else 4
	before.bars = int(before.bars) - bars
	form.insert(i, {"section": "break", "bars": bars})
	return i
