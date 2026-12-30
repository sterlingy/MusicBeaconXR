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
## Four-bar plans: "a" the motif, "s" the motif moved up to the phrase's high
## point, "c" a closing bar, "" a rest.
const VERSE_PLANS := [["a", "", "s", "c"], ["a", "s", "", "c"], ["", "a", "s", "c"]]
const CHORUS_PLANS := [["a", "s", "a", "c"], ["a", "a", "s", "c"]]
const AMBIENT_PLANS := [["a", "", "s", "c"], ["a", "s", "c", ""], ["s", "", "c", ""]]
const CLOSINGS := [[0, 4, 8], [0, 2, 4], [4, 8], [0, 6, 8]]


## Writes the notes of every part this script knows. `stream` is func(name) -> SongGen.
static func compose(song: Dictionary, stream: Callable) -> void:
	_compose_lead(stream.call("lead"), song)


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
	t.pattern = _lead_phrase(g, song.key, song.progression, g.pick(AMBIENT_PLANS if fam == "ambient" else VERSE_PLANS), verse, verse_top, hold, false)
	t.patternB = _lead_phrase(g, song.key, song.sections.chorus.progression, g.pick(CHORUS_PLANS), chorus, chorus_top, hold, true)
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


static func _lead_phrase(g: SongGen, key: Dictionary, progression: Array, plan: Array, motif: Dictionary, top_midi: int, hold: int, closed: bool) -> Array:
	var chord := []
	for b in plan.size():
		chord.append(_chord_deg(progression[b % progression.size()]))
	var peak_bar := plan.find("s")
	var steps: Array = motif.steps
	var high: int = steps.max()
	var peak := 14
	while BeaconMixer.degree_to_midi(key, peak, 4) > top_midi or not _is_chord_tone(peak, chord[peak_bar]):
		peak -= 1
	var under: int = g.pick([2, 3])
	var bars := []
	var last := peak - under - 1
	for b in plan.size():
		var what: String = plan[b]
		if what == "":
			bars.append(_bar())
			continue
		var c: int = chord[b]
		var at: Array
		var notes := []
		var top := -1
		if what == "c":
			at = g.pick(CLOSINGS)
			var end := nearest_chord_tone(last - 2, c)
			if closed:
				end = _nearest_degree(last - 1, 0 if _is_chord_tone(0, c) else c)
			elif posmod(end - c, 7) == 0:
				end = end + 2 if end + 2 < peak else end - 3
			for i in at.size():
				notes.append(end if i == at.size() - 1 else last + int(float((end - last) * (i + 1)) / at.size()))
		else:
			at = motif.at
			var base := peak - high - (0 if what == "s" else under)
			for s in steps:
				notes.append(base + int(s))
			if what == "s":
				top = steps.find(high)
		var n := at.size()
		var gate := []
		var firm := []
		for i in n:
			var longest := maxi(8, hold) if i == n - 1 and what == "c" else hold
			gate.append(mini(longest, (16 if i == n - 1 else int(at[i + 1])) - int(at[i])))
			firm.append(at[i] % 8 == 0 or i == n - 1 or (what != "c" and (at[i] % 4 == 0 or gate[i] >= 4)))
		var drawn := notes.duplicate()
		for i in n:
			if i == top:
				notes[i] = peak
				continue
			if not firm[i]:
				continue
			notes[i] = nearest_chord_tone(notes[i], c)
			if i > 0 and what != "c" and notes[i] == notes[i - 1] and drawn[i] != drawn[i - 1]:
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
		var bar := _bar()
		for i in n:
			var s: int = at[i]
			var height := clampf(1.0 - (peak - notes[i]) / 8.0, 0.0, 1.0)
			bar[s] = {"d": notes[i] - c, "o": 1, "v": SongGen.rnd(0.6 + (0.1 if s % 8 == 0 else (0.05 if s % 4 == 0 else 0.0)) + 0.2 * height), "g": gate[i]}
		last = notes[n - 1]
		bars.append(bar)
	return bars
