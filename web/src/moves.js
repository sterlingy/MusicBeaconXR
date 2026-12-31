// Values that move over bars: reverb, echo, tone, EQ and filters that swell,
// thin out or open, and come back to normal by themselves.
//
// A move is a line of points, written in the song in one of two places:
//   song.form[i].moves: [{ what, part?, points }]     bars counted from the section's start
//   song.fx.moves:      [{ what, part?, points, every? }]  bars counted from the song's start, going
//                                                     round every `every` bars (default: the whole song)
//   points: [[bar, value], ...]  in order; fractions of a bar are fine. Between two points the value
//                                goes straight from one to the other, and before the first and after
//                                the last it's normal. So a move that ends with its section on a far
//                                value is cut on the next downbeat, and one that should come back
//                                gently ends on the normal value.
//   part: a part or "pad"; without it, the whole mix (reverb, echo, low and high only)
//   what: see MOVES. Two moves on the same thing add up.
//
// Nothing is remembered from one moment to the next: the value follows from where
// the song is, so someone arriving in the middle of a move hears it right, and
// nothing can stay behind afterwards. Between beacons each song's moves count by
// its share of the part. The mixer uses `filter` and mixfx.js the rest. The app,
// which has no sections yet, plays only fx.moves (scripts/beacon/song_moves.gd).

/** what: [least, most, normal]. reverb and echo multiply what is sent there, the tone and EQ are in dB, cut takes the lows away under that many Hz, filter opens (or closes) the part's filter by octaves. */
export const MOVES = {
  reverb: [0, 8, 1], echo: [0, 8, 1],
  low: [-12, 3, 0], mid: [-12, 3, 0], high: [-12, 0, 0],
  cut: [20, 1000, 20], filter: [-3, 1, 0],
};
const WHOLE = ["reverb", "echo", "low", "high"], PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];

/** A move's value at `at` bars, or null when it's normal. */
export function pointAt(points, at) {
  if (at < points[0][0] || at > points.at(-1)[0]) return null;
  for (let i = 1; i < points.length; i++) {
    const [a, from] = points[i - 1], [b, to] = points[i];
    if (at <= b && b > a) return from + (to - from) * ((at - a) / (b - a));
  }
  return points.at(-1)[1];
}

/**
 * What is moved in `song` right now: {<part, or "all">: {<what>: value}}, or null.
 * `at` is {bar: the song's bar, with its fraction, index?, inSection?: the section
 * and the bar in it}.
 */
export function movesAt(song, { bar, index = -1, inSection = 0, total = 0 }) {
  let out = null;
  const add = (list, atOf) => {
    for (const m of list || []) {
      const v = pointAt(m.points, atOf(m));
      if (v === null) continue;
      const of = ((out ||= {})[m.part || "all"] ||= {}), was = of[m.what] ?? MOVES[m.what][2];
      of[m.what] = m.what === "reverb" || m.what === "echo" ? was * v : m.what === "cut" ? Math.max(was, v) : was + v;
    }
  };
  if (index >= 0) add(song.form[index].moves, () => inSection);
  add(song.fx?.moves, (m) => { const every = m.every || total; return every > 0 ? bar % every : bar; });
  return out;
}

/** Whether something moves during the bar that starts at `bar` (`inSection` in its section). */
export function movesIn(song, { bar, index = -1, inSection = 0, total = 0 }) {
  const over = (points, a) => points[0][0] < a + 1 && points.at(-1)[0] > a;
  return !!(index >= 0 && song.form[index].moves?.some((m) => over(m.points, inSection)))
    || !!song.fx?.moves?.some((m) => { const every = m.every || total; return over(m.points, every > 0 ? bar % every : bar); });
}

/** One blended value for a part (or "all"): each song's by `shares` ([one per active song]), `cut` on a log scale. */
export function movedBy(moved, shares, key, what) {
  const normal = MOVES[what][2];
  let acc = 0, w = 0;
  moved.forEach((m, i) => {
    const v = m?.[key]?.[what] ?? normal;
    acc += shares[i] * (what === "cut" ? Math.log(v) : v);
    w += shares[i];
  });
  if (!(w > 0)) return normal;
  return Math.max(MOVES[what][0], Math.min(MOVES[what][1], what === "cut" ? Math.exp(acc / w) : acc / w));
}

/** What's wrong with a list of moves (empty when it's fine). */
export function checkMoves(list, name, longest = 1024) {
  if (list == null) return [];
  if (!Array.isArray(list) || list.length > 64) return [`${name} must be a list of up to 64 moves`];
  const errs = [], number = (x, lo, hi) => typeof x === "number" && x >= lo && x <= hi;
  list.forEach((m, i) => {
    const known = m && Object.hasOwn(MOVES, m.what) ? MOVES[m.what] : null;
    if (!known) errs.push(`${name}[${i}].what must be one of ${Object.keys(MOVES).join(", ")}`);
    else if (m.part != null ? !PARTS.includes(m.part) : !WHOLE.includes(m.what)) errs.push(`${name}[${i}] needs a part (only ${WHOLE.join(", ")} can move the whole mix)`);
    else if (!Array.isArray(m.points) || m.points.length < 2 || m.points.length > 64 || !m.points.every((p, k) => Array.isArray(p) && p.length === 2 && number(p[0], k ? m.points[k - 1][0] : 0, longest) && number(p[1], known[0], known[1]))) errs.push(`${name}[${i}].points must be [[bar, value], ...] in order, ${m.what} from ${known[0]} to ${known[1]}`);
    else if (m.every != null && !(Number.isInteger(m.every) && m.every >= 1 && m.every <= longest)) errs.push(`${name}[${i}].every must be a whole number of bars`);
  });
  return errs;
}
