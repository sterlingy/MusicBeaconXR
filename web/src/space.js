// How much space a new song's parts are given: the lead is never dry, one other
// sound may echo, the last note of a phrase is thrown into the echo now and then or
// blooms in the reverb, and an ambient piece's room breathes. The bass and the drums
// stay as they are, so the low end stays dry.
//
// It only sets the parts' own sends (track.params "reverb.send" and "delay.send") and
// adds moves (src/moves.js) to the finished form, from a stream of its own (seed +
// "|space"), so nothing else about a song depends on it. The amounts were set from
// measurements (web/tools/space_check.mjs), against the first pilot's songs: the user
// found leads with their reverb 20 to 30 dB under them too dry.
//
// General mixing practice, not taken from any song. The app's twin is
// scripts/beacon/song_space.gd (tests/fixtures/song_gen.json keeps them equal).

import { REVERB_SEND, ECHO_SEND } from "./songmix.js";

// ---------- the rules to change by ear

/**
 * How wet a lead is, by style: what it sends to the reverb and the echo, in dB (the
 * reverb that comes back is about 1 dB louder than that, the echo 2 to 3 dB quieter).
 * A warm sound set leans to the wet end. A song's own sends only ever come up, by PULL
 * of the way.
 */
export const LEAD_SPACE = {
  song: { room: [-18.5, -14.5], echo: [-16, -11.5] }, groove: { room: [-21, -16.5], echo: [-15.5, -11.5] },
  journey: { room: [-20, -15.5], echo: [-15.5, -11.5] }, ambient: { room: [-17, -13], echo: [-17, -13] },
};
const PULL = 0.8;
/** Now and then a lead stays closer: this often, by this many dB. And a busy tune gets less, so its notes stay clear: dB for each note a bar over BUSY, 3 at most. */
const CLOSE = 0.15, CLOSER = 3, BUSY = 5, PER_NOTE = 0.6;
/** When there's no lead, the pluck or the keys carry the tune: they get this much less room than a lead would (dB). */
const BEHIND = 3;
/** The least reverb the keys, the pluck and the texture send (dB). */
const FLOOR = { song: -25, groove: -27, journey: -25, ambient: -17 };
/** How often one of them echoes too, and what it sends then (dB). */
const ALSO = { song: 0.4, groove: 0.8, journey: 0.8, ambient: 0.5 }, ALSO_ECHO = [-20, -16];
/** The most a part's own setting goes to (Remix's Space dial stops there too). */
const MOST = { "reverb.send": 0.7, "delay.send": 0.5 };
/** How often the end of a phrase is thrown into the echo (half as often in the middle of an eight-bar tune), never twice running; and what the last note sends then (dB). */
const THROW = { song: 0.65, groove: 0.6, journey: 0.55, ambient: 0.7 }, THROWN = [-8.5, -5.5];
/** Effects that already move a part at a section change (changes.js) started from a drier part: they reach what they did, or this much (dB), but no more. */
const LOUDEST = -5;
/** How often a long last note (half a bar or more) blooms in the reverb instead, and how many times over. */
const BLOOM = 0.4, BLOOMS = [1.8, 2.8];
/** How often the pluck or the keys end a section without a lead on an echo. */
const OTHERS = 0.3;
/** An ambient piece's room: how often it slowly grows and shrinks, over how many bars, how many times over. */
const BREATHES = 0.7, BREATH = [12, 16, 20, 24], DEEPER = [1.15, 1.3];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), between = ([lo, hi], t) => lo + (hi - lo) * t;
const r3 = (x) => Math.round(x * 1000) / 1000, r4 = (x) => Math.round(x * 10000) / 10000;
const dB = (x) => 20 * Math.log10(Math.max(x, 1e-6)), gain = (x) => 10 ** (x / 20);

export function giveSpace(r, song, set) {
  const warm = set.warmth || 0, calm = song.family === "ambient", rules = LEAD_SPACE[song.family] || LEAD_SPACE.song, { lead } = song.tracks;
  const rolls = Array.from({ length: 10 }, () => r()), lean = (x) => clamp(0.5 + 0.35 * warm + (x - 0.5) * 0.7, 0, 1);
  const plays = (p) => song.tracks[p].level > 0 && song.form.some((f) => f.layers[p] > 0);
  const wasRoom = song.fx.reverb.amount, given = Object.fromEntries(["lead", "pluck", "keys", "texture"].map((p) => [p, { ...song.tracks[p].params }]));
  if (calm) song.fx.reverb.amount = r3(Math.max(song.fx.reverb.amount, 0.95 + 0.15 * rolls[0]));
  /** What a part sends to the shared reverb or echo now, before its own setting. */
  const share = (p, id) => (id === "reverb.send" ? REVERB_SEND : ECHO_SEND)[song.tracks[p].sample ? "sampled" : "synth"] * song.fx[id === "reverb.send" ? "reverb" : "echo"].amount;
  const sent = (p, id) => dB((song.tracks[p].params[id] || 0) * share(p, id));
  const raise = (p, id, to, pull = 1) => {
    const now = sent(p, id), k = share(p, id);
    if (k > 0 && to > now) song.tracks[p].params[id] = r3(Math.max(song.tracks[p].params[id] || 0, Math.min(MOST[id], gain(Math.max(now, -40) + pull * (to - Math.max(now, -40))) / k)));
  };

  if (plays("lead")) {
    const bars = [...lead.pattern, ...(lead.patternB || [])], busy = bars.reduce((n, b) => n + b.filter(Boolean).length, 0) / bars.length;
    const less = (rolls[1] < CLOSE ? CLOSER : 0) + clamp((busy - BUSY) * PER_NOTE, 0, 3);
    raise("lead", "reverb.send", between(rules.room, lean(rolls[2])) - less, PULL);
    raise("lead", "delay.send", between(rules.echo, lean(rolls[3])) - less, PULL);
  }
  // Without a lead, the part in front gets most of a lead's room.
  else if (song.fx.front in song.tracks && plays(song.fx.front)) raise(song.fx.front, "reverb.send", between(rules.room, lean(rolls[2])) - BEHIND, PULL);
  const others = ["pluck", "keys", "texture"].filter(plays);
  for (const p of others) raise(p, "reverb.send", FLOOR[song.family] ?? FLOOR.song);
  // The pluck most often, then the keys, then the texture.
  const may = others, also = rolls[4] < (ALSO[song.family] ?? ALSO.song) && may.length ? may[Math.min(may.length - 1, Math.floor(rolls[5] * rolls[5] * may.length))] : null;
  if (also) raise(also, "delay.send", between(ALSO_ECHO, rolls[6]));
  // The moves that were there: no louder than they were, or LOUDEST.
  for (const f of song.form) for (const m of f.moves || []) {
    const id = { reverb: "reverb.send", echo: "delay.send" }[m.what], now = id && given[m.part] ? (song.tracks[m.part].params[id] || 0) * share(m.part, id) : 0;
    if (!(now > 0)) continue;
    const before = (given[m.part][id] || 0) * share(m.part, id) * (m.what === "reverb" && song.fx.reverb.amount > 0 ? wasRoom / song.fx.reverb.amount : 1), most = Math.max(...m.points.map(([, v]) => v));
    const less = Math.min(1, Math.max(before * most, gain(LOUDEST)) / (now * most));
    if (most > 1 && less < 1) for (const q of m.points) if (q[1] > 1) q[1] = r3(Math.max(1, q[1] * less));
  }

  if (calm && rolls[7] < BREATHES) {
    const n = BREATH[Math.floor(rolls[8] * BREATH.length)];
    (song.fx.moves ||= []).push({ what: "reverb", points: [[0, 1], [n / 2, r3(between(DEEPER, rolls[9]))], [n, 1]], every: n });
  }

  const echoes = song.fx.echo.amount > 0;
  /** The move for a last note from bar `from` to bar `to`: into the echo, or up in the reverb; null when there's nothing to raise. */
  const thrown = (p, from, to, x, y) => {
    const long = to - from >= 0.5;
    if (long && (y < BLOOM || !echoes)) return { what: "reverb", part: p, points: [[r4(from), 1], [r4((from + to) / 2), r3(between(BLOOMS, x))], [r4(to), r3(between(BLOOMS, x))]] };
    if (!echoes || !(song.tracks[p].params["delay.send"] >= 0.05)) return null;
    const times = Math.min(4, gain(between(THROWN, x) - sent(p, "delay.send")));
    return times < 1.4 ? null : { what: "echo", part: p, points: [[r4(Math.max(0, from - 0.0625)), 1], [r4(from), r3(times)], [r4(to), r3(times)]] };
  };
  /** The last note of bars `a` to `b` of a pattern that goes round: [start, end] in bars, or null when the next one follows too soon for an echo to be heard. */
  const lastNote = (pattern, a, b) => {
    const at = (n) => pattern[(n >> 4) % pattern.length][n % 16];
    for (let n = 16 * b - 1; n >= 16 * a; n--) if (at(n)) {
      let next = 1;
      while (next < 32 && !at(n + next)) next++;
      return next < 5 ? null : [n / 16, (n + Math.min(next, at(n).g)) / 16];
    }
    return null;
  };

  // A tune on a loop of its own: the last note before each silence, every time it comes round.
  if (lead.free) {
    if (!plays("lead")) return;
    const L = lead.pattern.length, sings = (b) => lead.pattern[b % L].some(Boolean);
    for (let b = 0; b < L; b++) if (sings(b) && !sings(b + 1)) {
      const roll = r(), x = r(), y = r(), note = lastNote(lead.pattern, b, b + 1);
      const m = roll < THROW.ambient && note && thrown("lead", note[0], Math.min(note[1], L), x, y);
      if (m) (song.fx.moves ||= []).push({ ...m, every: L });
    }
    return;
  }

  const first = song.form.findIndex((f) => f.section === "chorus"), last = song.form.findLastIndex((f) => f.section === "chorus");
  /** What a part plays in section `i`. */
  const notes = (i, p) => {
    const t = song.tracks[p], f = song.form[i], B = (song.sections?.[f.section]?.material || (["chorus", "outro"].includes(f.section) ? "B" : "A")) === "B" && t.patternB;
    return B ? (i === last && first < last && t.patternLast) || t.patternB : t.pattern;
  };
  let was = false;
  song.form.forEach((f, i) => {
    const from = (p) => Math.round((f.enter?.[p] ?? 0) * f.bars) + (f.fadeIn?.[p] || 0), to = (p) => Math.round((f.leave?.[p] ?? 1) * f.bars) - (f.fadeOut?.[p] || 0);
    /** Nothing else moves this then, and the bass isn't about to slide alone. */
    const free = (m) => {
      const a = m.points[0][0], b = m.points.at(-1)[0];
      return !(f.solo && b > f.solo.bar - 1 && a < f.solo.bar + 1) && !(f.moves || []).some((x) => x.what === m.what && (!x.part || x.part === m.part) && x.points[0][0] < b + 0.5 && x.points.at(-1)[0] > a - 0.5);
    };
    const add = (m) => { if (m && free(m)) { (f.moves ||= []).push(m); return true; } return false; };
    if (plays("lead") && f.layers.lead > 0) {
      const pattern = notes(i, "lead");
      for (let b = 0; b + 4 <= f.bars; b += 4) {
        const roll = r(), x = r(), y = r(), odds = (THROW[song.family] ?? THROW.song) * (pattern.length > 4 && (b + 4) % 8 ? 0.5 : 1), note = lastNote(pattern, b, b + 4);
        was = !was && roll < odds && !!note && note[0] >= from("lead") && note[1] <= to("lead") && add(thrown("lead", note[0], Math.min(note[1], f.bars), x, y));
      }
    } else {
      const roll = r(), x = r(), y = r(), p = ["pluck", "keys"].find((q) => plays(q) && f.layers[q] > 0 && !song.tracks[q].free && song.tracks[q].params["delay.send"] >= 0.05 && to(q) === f.bars);
      const note = p && lastNote(notes(i, p), f.bars - 1, f.bars);
      was = roll < OTHERS && !!note && note[0] >= from(p) && add(thrown(p, note[0], Math.min(note[1], f.bars), x, y));
    }
  });
}
