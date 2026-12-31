class_name SongMoves
extends RefCounted
## Values that move over bars: reverb, echo, tone, EQ and filters that swell,
## thin out or open, and come back to normal by themselves. The twin of
## web/src/moves.js, which explains the format. The app has no sections yet, so
## it plays only a song's own moves (fx.moves), counted from the music's first bar.

const PARTS := ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]
const WHOLE := ["reverb", "echo", "low", "high"]
## what: [least, most, normal].
const MOVES := {
	"reverb": [0.0, 8.0, 1.0], "echo": [0.0, 8.0, 1.0],
	"low": [-12.0, 3.0, 0.0], "mid": [-12.0, 3.0, 0.0], "high": [-12.0, 0.0, 0.0],
	"cut": [20.0, 1000.0, 20.0], "filter": [-3.0, 1.0, 0.0],
}


static func _of(song: Dictionary) -> Array:
	var fx = song.get("fx")
	return fx.moves if fx is Dictionary and fx.get("moves") is Array else []


static func _bars(song: Dictionary) -> float:
	var n := 0.0
	for f in song.get("form") if song.get("form") is Array else []:
		n += float(f.bars)
	return n if n > 0.0 else float(song.get("bars", 4))


## A move's value at `at` bars, or null when it's normal.
static func point_at(points: Array, at: float) -> Variant:
	if at < points[0][0] or at > points[-1][0]:
		return null
	for i in range(1, points.size()):
		var a := float(points[i - 1][0])
		var b := float(points[i][0])
		if at <= b and b > a:
			var from := float(points[i - 1][1])
			return from + (float(points[i][1]) - from) * ((at - a) / (b - a))
	return float(points[-1][1])


## What is moved in `song` at `bar` (with its fraction): {part, or "all": {what: value}}, empty when nothing is.
static func at(song: Dictionary, bar: float) -> Dictionary:
	var out := {}
	for m in _of(song):
		if not well_formed(m):
			continue
		var every := float(m.get("every", 0)) if float(m.get("every", 0)) > 0.0 else _bars(song)
		var v = point_at(m.points, fmod(bar, every))
		if v == null:
			continue
		var key: String = str(m.get("part", "all"))
		if not out.has(key):
			out[key] = {}
		var was: float = out[key].get(m.what, MOVES[m.what][2])
		out[key][m.what] = was * v if m.what in ["reverb", "echo"] else maxf(was, v) if m.what == "cut" else was + v
	return out


## Whether a move can be played: the website checks songs on the way in, this only keeps a bad one from stopping the music.
static func well_formed(m: Variant) -> bool:
	if not m is Dictionary or not MOVES.has(m.get("what")) or not m.get("points") is Array or m.points.size() < 2:
		return false
	return PARTS.has(m.part) if m.has("part") else WHOLE.has(m.what)


## One blended value for a part (or "all"): each song's by `shares` ([one per active song]), `cut` on a log scale.
static func moved_by(moved: Array, shares: Array, key: String, what: String) -> float:
	var normal: float = MOVES[what][2]
	var acc := 0.0
	var w := 0.0
	for i in moved.size():
		var v: float = moved[i].get(key, {}).get(what, normal)
		acc += float(shares[i]) * (log(v) if what == "cut" else v)
		w += float(shares[i])
	if not w > 0.0:
		return normal
	return clampf(exp(acc / w) if what == "cut" else acc / w, MOVES[what][0], MOVES[what][1])


## How many times brighter the songs' moves make a part's filter right now.
static func bright(active: Array, sources: Array, role: String) -> float:
	var moved := active.map(func(a): return at(a.song, float(a.get("bar", 0.0))))
	if moved.all(func(m): return m.is_empty()) or sources.size() != active.size():
		return 1.0
	return pow(2.0, moved_by(moved, sources.map(func(s): return s.share), role, "filter"))
