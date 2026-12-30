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
			bar[s] = {"d": notes[i] - c, "o": 0, "v": SongGen.rnd(0.6 + (0.1 if s % 8 == 0 else (0.05 if s % 4 == 0 else 0.0)) + 0.2 * height), "g": gate[i]}
		last = notes[n - 1]
		bars.append(bar)
	return bars


# ---------------------------------------------------------------- the bass

## Journeys: which 16ths of each beat the bass takes. The kick has the first.
const ROLLS := [[1, 2, 3], [2, 3], [2]]


static func _compose_bass(g: SongGen, song: Dictionary) -> void:
	var t: Dictionary = song.tracks.bass
	var drums: Dictionary = song.tracks.drums
	var e := float(song.energy)
	var colour: int = g.pick([4, 7, 7, -3])
	var roll: Array = g.pick(ROLLS)
	t.pattern = _bass_line(g, song, song.progression, drums.pattern.kick, e, colour, roll)
	t.patternB = _bass_line(g, song, song.sections.chorus.progression, drums.patternB.kick, minf(1.0, e + 0.15), colour, ROLLS[0])


## Four bars of bass, written against the song's own kick (see compose.js bassLine).
static func _bass_line(g: SongGen, song: Dictionary, progression: Array, kick: Array, e: float, colour: int, roll: Array) -> Array:
	var fam: String = song.family
	var hits := [] # [step, scale steps above the root, velocity, longest gate]
	var kicks := range(16).filter(func(i): return float(kick[i]) >= 0.5)
	if fam == "ambient":
		hits.append([0, 0, 0.7, 16])
	elif fam == "journey":
		for i in 16:
			if i % 4 in roll:
				hits.append([i, 7 if i == 14 and colour == 7 else 0, 0.85 if i % 4 == roll[0] else 0.7, 2 if roll.size() == 1 else 1])
	elif fam == "groove":
		hits.append([0, 0, 0.9, 8])
		var late := kicks.filter(func(i): return i >= 8)
		if late.is_empty():
			late = [10]
		for k in late.size():
			hits.append([late[k], colour if k > 0 and g.r() < 0.4 else 0, 0.8, 4])
	else:
		var hold := 8 if e < 0.4 else (4 if e < 0.65 else 3)
		var four := kicks.size() == 4 and kicks.all(func(i): return i % 4 == 0)
		var on: Array
		if four:
			on = [0, 6, 8, 14] if e < 0.65 else [0, 2, 6, 10, 14]
		else:
			on = [0] + kicks.filter(func(i): return i > 0)
		var free := [6, 10, 14].filter(func(i): return not on.any(func(s): return absi(s - i) < 2))
		if not free.is_empty() and g.r() < 0.3 + e * 0.5:
			on.append(g.pick(free))
		on.sort()
		for k in on.size():
			var i: int = on[k]
			hits.append([i, colour if k > 0 and g.r() < 0.35 else 0, 0.9 if i == 0 else (0.85 if i % 4 == 0 else 0.75), hold])
	var at := 44
	var bars := []
	for b in 4:
		var c = progression[b % progression.size()]
		var next = progression[(b + 1) % progression.size()]
		var o := 0
		for k in [-1, 1]:
			if _bass_reach(song.key, c, k, at) < _bass_reach(song.key, c, o, at):
				o = k
		at = BeaconMixer.chord_tone(song.key, c, 0, 2 + o)
		var line := hits.duplicate(true)
		if b == 3 and fam != "ambient":
			var away := _nearest_degree(0, _chord_deg(next) - _chord_deg(c))
			var step := -3 if away == 0 else (away - 1 if away > 0 else away + 1)
			if line[-1][0] >= 13:
				line[-1][1] = step
			else:
				line.append([14, step, 0.7, 2])
		var bar := _bar()
		for i in line.size():
			var s: int = line[i][0]
			var until: int = line[i + 1][0] if i + 1 < line.size() else 16
			bar[s] = {"d": line[i][1], "o": o, "v": line[i][2], "g": mini(line[i][3], until - s)}
		bars.append(bar)
	return bars


static func _bass_reach(key: Dictionary, c: Variant, o: int, last: int) -> int:
	var m := BeaconMixer.chord_tone(key, c, 0, 2 + o)
	return absi(m - last) + absi(m - 45) + (100 if m < 33 else 0)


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


## How often a song opens fuller. Journeys never do: they build slowly from almost nothing.
const FULL_OPENING_ODDS := 0.4


## Lets some songs open with three or more parts, all from the first bar. The
## extra ones come from the section that follows, so the opening leads into it
## and never empties out. Has its own random stream, so the rest of the song
## stays as it was.
static func _fill_opening(g: SongGen, song: Dictionary) -> void:
	var intro: Dictionary = song.form[0]
	var next: Dictionary = song.form[1]
	if song.family == "journey" or intro.section != "intro" or g.r() >= FULL_OPENING_ODDS:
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
