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
const AMBIENT_PLANS := [
	["a", "", "^", "o", ""],
	["a", "", "m", "", "^", "o", ""], ["a", "m", "", "", "^", "o", ""],
	["a", "m", "", "", "^", "", "o", "", ""], ["a", "", "", "m", "^", "o", "", "", ""],
	["a", "", "m", "", "", "^", "o", "", "", "", ""], ["a", "m", "", "", "m", "", "^", "o", "", "", ""],
]
const CLOSINGS := [[0, 4, 8], [0, 2, 4], [4, 8], [0, 6, 8]]


## Writes the notes of every part this script knows. `stream` is func(name) -> SongGen.
static func compose(song: Dictionary, stream: Callable) -> void:
	_compose_lead(stream.call("lead"), song)
	_compose_bass(stream.call("bass"), song)
	_compose_last(stream.call("last"), song)
	if song.family == "journey":
		_evolve_journey(stream.call("evolve"), song)
	if song.family == "ambient":
		_free_loops(stream.call("loops"), song)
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

## What a tune is made of (see compose.js TUNE_KINDS).
const TUNE_KINDS := {
	"song": ["moving", "moving", "moving", "moving", "repeated", "held"],
	"groove": ["moving", "moving", "moving", "repeated"],
	"journey": ["moving", "moving", "held"],
	"ambient": ["moving"],
}
const HELD_RHYTHMS := [[0, 8], [0, 12], [0, 10], [0, 6]]
const HELD_CLOSINGS := [[0], [4], [0, 8]]
## The one unusual thing in each tune: a wide leap up to its high point, a note struck four times, or a quick run into a note.
const SURPRISES := {"moving": ["leap", "repeats", "run"], "repeated": ["leap", "run"], "held": ["leap", "run", "repeats"]}


static func _compose_lead(g: SongGen, song: Dictionary) -> void:
	var t: Dictionary = song.tracks.lead
	var fam: String = song.family if LEAD_RHYTHMS.has(song.family) else "song"
	var kind: String = g.pick(TUNE_KINDS[fam])
	var verse := _lead_motif(g, fam, song.energy, kind)
	var chorus := _lead_motif(g, fam, float(song.energy) + 0.2, kind if g.r() < 0.5 else "moving")
	if g.r() < 0.5 and chorus.kind == kind:
		chorus.at = verse.at
	if chorus.at.size() != chorus.steps.size():
		chorus.steps = _lead_contour(g, chorus.at.size(), chorus.kind)
	var short := fam != "ambient" and g.r() < 0.25
	var hold: int = 2 if short else LEAD_HOLD[fam]
	var verse_top := 76 + int(floorf(g.r() * 4))
	var chorus_top := verse_top + 2 + int(floorf(g.r() * 3))
	t.lift = 0
	if fam == "ambient":
		t.pattern = _lead_tune(g, song.key, [0], g.pick(AMBIENT_PLANS), verse, verse_top, hold)
		t.free = true
		t.erase("patternB")
		return
	var plans: Dictionary = TUNES["build" if g.r() < BUILD_ODDS[fam] and kind != "held" else "answer"]
	t.pattern = _lead_tune(g, song.key, song.progression, g.pick(plans.verse), verse, verse_top, hold)
	t.patternB = _lead_tune(g, song.key, song.sections.chorus.progression, g.pick(plans.chorus), chorus, chorus_top, hold)


static func _lead_motif(g: SongGen, fam: String, energy: float, kind: String) -> Dictionary:
	var at: Array = g.pick(HELD_RHYTHMS if kind == "held" else LEAD_RHYTHMS[fam][0 if energy < 0.5 and kind != "repeated" else 1])
	return {"kind": kind, "at": at, "steps": _lead_contour(g, at.size(), kind)}


static func _lead_contour(g: SongGen, n: int, kind: String) -> Array:
	var stay := 0.8 if kind == "repeated" else 0.12
	var shape: String = g.pick(["arch", "arch", "rise", "fall", "dip"])
	var out := [0]
	for i in range(1, n):
		var early := i <= n / 2.0
		var dir := 1
		if shape == "fall" or (shape != "rise" and (shape == "arch") != early):
			dir = -1
		var size := 0
		if g.r() >= stay:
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


## The idea's first half: its notes before the middle of the bar, two at least unless they're held.
static func _first_half(motif: Dictionary) -> Dictionary:
	var n: int = motif.at.filter(func(s): return s < 8).size()
	if n > 1 or motif.kind == "held":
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
	var closings := HELD_CLOSINGS if motif.kind == "held" else CLOSINGS
	var ends := {"o": g.pick(closings)}
	ends.c = g.pick(closings)
	if motif.kind == "held":
		hold = maxi(hold, 12)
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
			bars.append({"c": c, "at": [], "notes": [], "gate": [], "firm": [], "top": -1, "end": -1})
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
				notes.append(end if i == at.size() - 1 else last if motif.kind == "repeated" else last + int(float((end - last) * (i + 1)) / at.size()))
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
			if absi(notes[i] - from) > 2 or absi(notes[i] - to) > 2 or (motif.kind != "repeated" and notes[i] == from and from == to):
				notes[i] = from - 1 if to == from else from + signi(to - from)
			notes[i] = clampi(notes[i], peak - 8, peak - 1)
		last = notes[n - 1]
		bars.append({"c": c, "at": at.duplicate(), "notes": notes, "gate": gate, "firm": firm, "top": top, "end": n - 1 if ending else -1})
	_settle(bars, peak, motif.kind)
	if plan.size() == 8:
		_surprise(g, bars, plan, peak, motif.kind)
	var out := []
	for b in bars.size():
		var bar := _bar()
		for i in bars[b].at.size():
			var s: int = bars[b].at[i]
			var height := clampf(1.0 - (peak - bars[b].notes[i]) / 8.0, 0.0, 1.0)
			bar[s] = {"d": bars[b].notes[i] - chord[b], "o": 0, "v": SongGen.rnd(0.6 + (0.1 if s % 8 == 0 else (0.05 if s % 4 == 0 else 0.0)) + 0.2 * height), "g": bars[b].gate[i]}
		out.append(bar)
	return out


## Every note of a tune in the order it's heard, as [bar, index]. A bar that comes back is the same Dictionary.
static func _in_order(bars: Array) -> Array:
	var out := []
	for bar in bars:
		for i in bar.at.size():
			out.append([bar, i])
	return out


## Moves note `n` ([bar, index]) to the nearest one `ok` allows in the tune's range, if there is one.
static func _move_note(n: Array, peak: int, ok: Callable) -> void:
	var bar: Dictionary = n[0]
	var x: int = bar.notes[n[1]]
	for k in range(1, 9):
		for y: int in [x - k, x + k]:
			if y >= peak - 8 and y < peak and (not bar.firm[n[1]] or _is_chord_tone(y, bar.c)) and ok.call(y):
				bar.notes[n[1]] = y
				return


## Smooths a tune as a whole (see compose.js settle).
static func _settle(bars: Array, peak: int, kind: String) -> void:
	var seq := _in_order(bars)
	var middle := peak - 4
	var at := func(k: int) -> int: return seq[k][0].notes[seq[k][1]]
	var fixed := func(k: int) -> bool: return seq[k][1] == seq[k][0].top or seq[k][1] == seq[k][0].end
	for _pass in 4:
		var jump := 0
		for k in range(1, seq.size()):
			if absi(at.call(k) - at.call(k - 1)) > 5:
				if not fixed.call(k):
					_move_note(seq[k], peak, func(y): return absi(y - at.call(k - 1)) <= 5)
				elif not fixed.call(k - 1):
					_move_note(seq[k - 1], peak, func(y): return absi(at.call(k) - y) <= 5)
			if kind != "repeated" and k > 1 and at.call(k) == at.call(k - 1) and at.call(k) == at.call(k - 2):
				var mid: int = k if fixed.call(k - 1) else k - 1
				if not fixed.call(mid):
					_move_note(seq[mid], peak, func(y): return absi(y - at.call(k - 2)) <= 3)
			if at.call(k) == at.call(k - 1):
				continue
			if jump != 0 and (at.call(k) - at.call(k - 1)) * jump > 0:
				var from: int = at.call(k - 1)
				var was := jump
				if not fixed.call(k):
					_move_note(seq[k], peak, func(y): return (y - from) * was < 0 and absi(y - from) <= 5)
				elif not fixed.call(k - 1):
					_move_note(seq[k - 1], peak, func(y): return absi(y - middle) < 2 and absi(at.call(k) - y) <= 5)
			var by: int = at.call(k) - at.call(k - 1)
			jump = by if absi(by) >= 3 and absi(at.call(k) - middle) >= 2 and (at.call(k) - middle) * by > 0 else 0


## Puts one surprise in a tune, in a bar that's heard only once in it.
static func _surprise(g: SongGen, bars: Array, plan: Array, peak: int, kind: String) -> void:
	var once := [6, 5, 4, 2, 3, 7].filter(func(b): return plan[b] is String and plan[b] != "" and not plan.any(func(p): return p is int and p == b))
	var first: String = g.pick(SURPRISES[kind])
	for what in [first] + SURPRISES[kind].filter(func(x): return x != first):
		var done: bool
		if what == "leap":
			done = _leap_to_top(bars, peak)
		elif what == "run":
			done = once.any(func(b): return _run_into(bars[b], peak))
		else:
			done = once.any(func(b): return _strike_again(bars[b]))
		if done:
			return


## Drops the note before the high point as low as it goes, so the tune leaps up a seventh or more.
static func _leap_to_top(bars: Array, peak: int) -> bool:
	var seq := _in_order(bars)
	var k := -1
	for j in seq.size():
		if seq[j][1] == seq[j][0].top:
			k = j
			break
	if k < 2 or seq[k - 1][0].end == seq[k - 1][1]:
		return false
	var bar: Dictionary = seq[k - 1][0]
	var i: int = seq[k - 1][1]
	var before: int = seq[k - 2][0].notes[seq[k - 2][1]]
	for y in range(peak - 8, peak - 5):
		if not _is_chord_tone(y, bar.c) or absi(y - before) > 5:
			continue
		if bars.filter(func(b): return is_same(b, bar)).size() > 1: # a bar heard twice: only this time
			var last := bars.size() - 1
			while not is_same(bars[last], seq[k][0]): # back from the high point
				last -= 1
			while not is_same(bars[last], bar):
				last -= 1
			bar = bar.duplicate()
			bar.notes = bar.notes.duplicate()
			bars[last] = bar
		bar.notes[i] = y
		return true
	return false


## Leads into a note with three quick ones, from the side the tune comes from.
static func _run_into(bar: Dictionary, peak: int) -> bool:
	for i in range(bar.at.size() - 1, 0, -1):
		var to: int = bar.notes[i]
		var from: int = bar.at[i] - 3
		if from - bar.at[i - 1] < 1 or from % 8 == 0 or from % 8 > 5:
			continue
		var way := -1 if bar.notes[i - 1] < to else 1
		if to + 3 * way >= peak or to + 3 * way < peak - 8:
			way = -way
		if to + 3 * way >= peak or to + 3 * way < peak - 8 or absi(to + 3 * way - bar.notes[i - 1]) > 5:
			continue
		bar.gate[i - 1] = mini(bar.gate[i - 1], from - bar.at[i - 1])
		for j in 3:
			bar.at.insert(i + j, from + j)
			bar.notes.insert(i + j, to + (3 - j) * way)
			bar.gate.insert(i + j, 1)
		return true
	return false


## Strikes a chord note four times in place of holding it.
static func _strike_again(bar: Dictionary) -> bool:
	for i in range(bar.at.size() - 1, -1, -1):
		var s: int = bar.at[i]
		var room: int = (bar.at[i + 1] if i + 1 < bar.at.size() else 16) - s
		var gap := 2 if room >= 8 else 1
		if room < 4 or i == bar.top or i == bar.end or not _is_chord_tone(bar.notes[i], bar.c):
			continue
		bar.gate[i] = gap
		for j in range(1, 4):
			bar.at.insert(i + j, s + j * gap)
			bar.notes.insert(i + j, bar.notes[i])
			bar.gate.insert(i + j, gap)
		return true
	return false


## The last chorus isn't a copy: a new ending, a few more notes, or both (see
## compose.js composeLast). The app loops the verse, so only the website plays it.
static func _compose_last(g: SongGen, song: Dictionary) -> void:
	var lead: Dictionary = song.tracks.lead
	var progression: Array = song.sections.chorus.progression
	if song.family == "ambient" or float(lead.level) <= 0.0:
		return
	var how := g.r()
	var bars: Array = lead.patternB.map(func(bar): return bar.duplicate())
	var chord := []
	var seq := []
	var top := -99
	for b in bars.size():
		chord.append(_chord_deg(progression[b % progression.size()]))
		for s in 16:
			if bars[b][s] != null:
				seq.append({"b": b, "s": s, "x": chord[b] + int(bars[b][s].d), "e": bars[b][s]})
				top = maxi(top, seq[-1].x)
	var put := func(b: int, s: int, x: int, v: float, gate: int) -> void: bars[b][s] = {"d": x - chord[b], "o": 0, "v": v, "g": gate}
	var added := 0
	if how >= 0.4:
		for k in seq.size() - 1:
			if added >= 6:
				break
			var n: Dictionary = seq[k]
			var next: Dictionary = seq[k + 1]
			var gap: int = (next.b - n.b) * 16 + next.s - n.s
			var at: int = n.s + (6 if gap >= 8 else gap - 2)
			if gap < 4 or gap > 16 or at > 14 or at % 4 != 2 or (gap < 6 and g.r() < 0.5):
				continue
			var way: int = next.x - n.x
			var y: int
			if absi(way) >= 2:
				y = next.x - signi(way)
			else:
				y = next.x + 1 if next.x + 1 < top and g.r() < 0.5 else next.x - 1
			if y >= top or y < top - 8:
				continue
			var e: Dictionary = n.e.duplicate()
			e.g = mini(e.g, at - n.s)
			bars[n.b][n.s] = e
			put.call(n.b, at, y, SongGen.rnd(float(e.v) * 0.9), 2)
			added += 1
	if how < 0.4 or how >= 0.8 or added < 2:
		var b := bars.size() - 1
		var c: int = chord[b]
		var was: int = seq[-1].x
		var end := was + 7 if was + 7 <= top else was
		var way := 1 if end + 3 < top and end == was else -1
		var from := nearest_chord_tone(end + 4 * way, c)
		if from >= top or from < top - 8:
			from = nearest_chord_tone(end + 2 * way, c)
		bars[b] = _bar()
		for i in 3:
			put.call(b, [0, 4, 6][i], from + int(float((end - from) * i) / 3), 0.75, 2 if i else 4)
		put.call(b, 8, end, 0.8, 8)
	lead.patternLast = bars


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
	var sings: bool = float(lead.level) > 0.0 and not lead.get("free", false)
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


## Scale steps a journey's sequence can move a note to (see compose.js BASS_MOVES).
const BASS_MOVES := [0, 2, 4, 4, 6, 7, 7, -1, -3]
const PLUCK_MOVES := [0, 2, 4, 6, 7]


## Journeys: the bass's sequence and the arpeggio change slowly, a note or two at a time (see compose.js evolveJourney).
static func _evolve_journey(g: SongGen, song: Dictionary) -> void:
	var bass: Dictionary = song.tracks.bass
	var pluck: Dictionary = song.tracks.pluck
	var quick := g.r() < 0.5
	var uses := [[bass.pattern, song.progression]]
	for k in song.sections:
		if song.sections[k].has("progression"):
			uses.append([bass.patternB if k == "chorus" else bass.pattern, song.sections[k].progression])
	var ok := func(at: int, d: int) -> bool:
		for u in uses:
			for b in u[0].size():
				if b % 2 != at >> 4:
					continue
				var bar: Array = u[0][b]
				if at >= 16 and is_same(u[0], bass.pattern) and bar[at - 16] != null and bar.slice(at - 15).all(func(e): return e == null):
					return false # the second bar's last note leads into the next chord, so it stays
				if bar[at % 16] == null:
					continue
				var m := BeaconMixer.chord_tone(song.key, u[1][b % u[1].size()], d, 2 + int(bar[at % 16].o))
				if m < BASS_LOW or m > BASS_HIGH:
					return false
		return true
	var e := _evolution(g, bass, 8 if quick else 16, BASS_MOVES, ok)
	if not e.is_empty():
		bass.evolve = e
	if float(pluck.level) > 0.0:
		var moved := func(at: int, d: int) -> bool: # (an octave may fold back onto the same note)
			for b in pluck.pattern.size():
				var ev = pluck.pattern[b][at % 16]
				if b % 2 == at >> 4 and ev != null and (int(ev.d) - d) % 7 == 0:
					return false
			return true
		e = _evolution(g, pluck, 16 if quick else 8, PLUCK_MOVES, moved)
		if not e.is_empty():
			pluck.evolve = e


## A part's slow changes (see compose.js evolution).
static func _evolution(g: SongGen, track: Dictionary, every: int, moves: Array, ok: Callable) -> Dictionary:
	var notes := func(at: int) -> Array: # what the pattern plays there, in each pair of bars
		var out := []
		for b in track.pattern.size():
			if b % 2 == at >> 4 and track.pattern[b][at % 16] != null:
				out.append(int(track.pattern[b][at % 16].d))
		return out
	var changes := []
	var used := []
	while changes.size() < (3 if every == 8 else 2):
		var choices := []
		for s in range(4, 16):
			if s in used:
				continue
			for d in moves:
				var at := [s, 16 + s].filter(func(x): return not notes.call(x).is_empty() and ok.call(x, d))
				if not at.is_empty() and not at.any(func(x): return d in notes.call(x)):
					choices.append(at.map(func(x): return [x, d]))
		if choices.is_empty():
			break
		var change: Array = g.pick(choices)
		used.append(change[0][0] % 16)
		changes.append(change)
	var n := changes.size()
	if n == 0:
		return {}
	var sets := []
	for k in range(1, n + 1):
		sets.append(changes.slice(0, k).reduce(func(a, c): return a + c, []))
	for k in range(1, n):
		sets.append(changes.slice(k).reduce(func(a, c): return a + c, []))
	return {"bars": every, "sets": sets}


## Ambient pluck and texture loops by length: which figure or tone each bar has, "" for silence.
const PLUCK_LOOPS := {5: ["a", "", "b", "", ""], 7: ["a", "", "", "b", "", "c", ""], 9: ["a", "", "b", "", "", "a", "c", "", ""], 11: ["a", "b", "", "", "", "c", "", "", "b", "", ""]}
const TEXTURE_LOOPS := {5: ["x", "x", "", "y", "y"], 7: ["x", "x", "x", "", "y", "y", ""], 9: ["x", "x", "", "y", "y", "y", "", "x", ""], 11: ["x", "x", "x", "", "", "y", "y", "", "x", "x", ""]}


## Ambient pieces: the tune, the pluck and the texture each go round on a loop of their own (see compose.js freeLoops).
static func _free_loops(g: SongGen, song: Dictionary) -> void:
	var pluck: Dictionary = song.tracks.pluck
	var texture: Dictionary = song.tracks.texture
	var lengths := [5, 7, 9, 11].filter(func(n): return n != song.tracks.lead.pattern.size())
	var next := func() -> int: return lengths.pop_at(int(floorf(g.r() * lengths.size())))
	var put := func(t: Dictionary, loop: Array, bars: Dictionary) -> void:
		t.pattern = loop.map(func(k): return bars[k] if bars.has(k) else _bar())
		t.free = true
		t.erase("patternB")
	var a: Array = pluck.pattern[0]
	var b := _bar()
	var c := _bar()
	var at := range(16).filter(func(s): return a[s] != null)
	for i in at.size():
		var s: int = at[i]
		b[s + 2] = a[s].duplicate()
		b[s + 2].d = a[at[-1 - i]].d
		if i < 2:
			c[s] = a[s].duplicate()
			c[s].d = 4 if int(a[s].d) == 7 else int(a[s].d) + 2
	put.call(pluck, PLUCK_LOOPS[next.call()], {"a": a, "b": b, "c": c})
	var tone := func(d: int) -> Array:
		var bar := _bar()
		bar[0] = texture.pattern[0][0].duplicate()
		bar[0].d = d
		return bar
	var x := int(texture.pattern[0][0].d)
	var length: int = next.call()
	put.call(texture, TEXTURE_LOOPS[length], {"x": tone.call(x), "y": tone.call(g.pick([0, 4, 7].filter(func(d): return d != x)))})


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
	if float(lead.level) <= 0.0 or float(pluck.level) <= 0.0 or lead.get("free", false):
		return
	var own_bars := {"pattern": pluck.pattern, "patternB": pluck.patternB, "patternLast": pluck.patternB}
	for k in own_bars:
		if not lead.has(k):
			continue
		var bars := []
		for b in lead[k].size():
			var tune: Array = lead[k][b]
			var own: Array = own_bars[k][b % own_bars[k].size()]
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
