// How a song's parts are written: the tune, and (as the generator grows) the
// parts that answer it. The generator (song.js) picks the family, chords, form
// and sounds first; this then writes the notes, each part from its own random
// stream (seed + "|lead" and so on), so changing how one part is written
// leaves the others, the form and the sounds as they were.
//
// General songwriting practice, not taken from any song. The app has the same
// rules in scripts/beacon/song_compose.gd; tests/fixtures/song_gen.json keeps
// the two equal.

import { chordTone, degreeToMidi } from "./song.js";

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const round2 = (v) => Math.round(v * 100) / 100;
const mod7 = (x) => ((x % 7) + 7) % 7;
/** A chord's scale degree (a borrowed chord keeps its own). */
const chordDeg = (c) => (c && typeof c === "object" ? c.d : c) | 0;

/** Writes the notes of every part this module knows. `stream(name)` returns a seeded random generator. */
export function compose(song, stream) {
  composeLead(stream("lead"), song);
  composeBass(stream("bass"), song);
  composeLast(stream("last"), song);
  if (song.family === "journey") evolveJourney(stream("evolve"), song);
  if (song.family === "ambient") freeLoops(stream("loops"), song);
  makeRoom(song);
  shapeForm(stream("form"), song);
  fillOpening(stream("opening"), song);
  // A groove leans: its off-beat 16ths come a little late (8 to 16% of a 16th, about 10 to 20 ms). The other families stay straight.
  if (song.family === "groove") song.swing = round2(0.08 + stream("swing")() * 0.08);
}

// ---------- the tune

/** Where a motif's notes start in its bar, calm and busy. */
const LEAD_RHYTHMS = {
  song: [[[0, 4, 8], [0, 6, 8], [4, 8, 12], [0, 8, 12]], [[0, 3, 6, 8, 12], [0, 2, 4, 8, 10], [2, 4, 6, 8, 12], [0, 4, 6, 8, 14], [0, 3, 4, 8, 11]]],
  groove: [[[0, 3, 8], [0, 6, 10], [4, 7, 10]], [[0, 3, 6, 10], [2, 3, 6, 8, 11], [0, 3, 6, 8, 11], [0, 2, 6, 8, 14]]],
  journey: [[[0, 8], [0, 6], [0, 12]], [[0, 6, 12], [0, 3, 6, 12], [0, 6, 8, 12]]],
  ambient: [[[0, 8], [0, 6], [4, 12], [0, 10]], [[0, 8], [0, 6], [4, 12], [0, 10]]],
};
/** Longest note, in steps. */
const LEAD_HOLD = { song: 5, groove: 3, journey: 8, ambient: 14 };
/**
 * What each bar of a tune does: "a" the idea, "m" the idea changed in one way
 * (changedIdea), "^" the idea moved up to the tune's high point, "h" and "H"
 * its first half, the second time higher, "2" that half twice in one bar, up to
 * the high point, "o" an open ending, "c" a firm one, a number that bar again,
 * note for note, "" a rest. A verse leaves a bar free for the other parts; a
 * chorus sings every bar.
 *
 * An answer is four bars that end open, then the same start with a firm ending.
 * A build is a short idea, the idea again changed, then its first half alone,
 * faster and faster up to an ending.
 */
const TUNES = {
  answer: {
    verse: [["a", "", "m", "o", 0, 1, "^", "c"], ["a", "m", "", "o", 0, 1, "^", "c"], ["", "a", "m", "o", 0, 1, "^", "c"], ["a", "", "^", "o", 0, 1, "m", "c"]],
    chorus: [["a", "m", "a", "o", 0, 1, "^", "c"], ["a", "a", "m", "o", 0, 1, "^", "c"], ["a", "m", "^", "o", 0, 1, "m", "c"]],
  },
  build: {
    verse: [["a", "", "m", "", "h", "H", "2", "c"]],
    chorus: [["a", "o", "m", "o", "h", "H", "2", "c"]],
  },
};
/** How often a family's songs build; the others answer. Journeys sing long, slow notes. */
const BUILD_ODDS = { song: 0.4, groove: 0.4, journey: 0 };
const AMBIENT_PLANS = [
  ["a", "", "^", "o", ""],
  ["a", "", "m", "", "^", "o", ""], ["a", "m", "", "", "^", "o", ""],
  ["a", "m", "", "", "^", "", "o", "", ""], ["a", "", "", "m", "^", "o", "", "", ""],
  ["a", "", "m", "", "", "^", "o", "", "", "", ""], ["a", "m", "", "", "m", "", "^", "o", "", "", ""],
];
const CLOSINGS = [[0, 4, 8], [0, 2, 4], [4, 8], [0, 6, 8]];

/**
 * What a tune is made of: "moving" steps about, "repeated" stays on a note
 * before it moves on, "held" has a few long notes. A chorus is as its verse or moves.
 */
const TUNE_KINDS = {
  song: ["moving", "moving", "moving", "moving", "repeated", "held"],
  groove: ["moving", "moving", "moving", "repeated"],
  journey: ["moving", "moving", "held"],
  ambient: ["moving"],
};
const HELD_RHYTHMS = [[0, 8], [0, 12], [0, 10], [0, 6]], HELD_CLOSINGS = [[0], [4], [0, 8]];
/** The one unusual thing in each tune: a wide leap up to its high point, a note struck four times, or a quick run into a note. */
const SURPRISES = { moving: ["leap", "repeats", "run"], repeated: ["leap", "run"], held: ["leap", "run", "repeats"] };

function composeLead(r, song) {
  const t = song.tracks.lead, fam = LEAD_RHYTHMS[song.family] ? song.family : "song";
  const kind = pick(r, TUNE_KINDS[fam]);
  const verse = leadMotif(r, fam, song.energy, kind);
  const chorus = leadMotif(r, fam, song.energy + 0.2, r() < 0.5 ? kind : "moving");
  if (r() < 0.5 && chorus.kind === kind) chorus.at = verse.at; // the chorus answers the verse in the same rhythm...
  if (chorus.at.length !== chorus.steps.length) chorus.steps = leadContour(r, chorus.at.length, chorus.kind);
  const short = fam !== "ambient" && r() < 0.25; // ...and some tunes are played short
  const hold = short ? 2 : LEAD_HOLD[fam];
  const verseTop = 76 + Math.floor(r() * 4), chorusTop = verseTop + 2 + Math.floor(r() * 3);
  t.lift = 0; // the chorus already sits as high as stays mellow; an octave more would fold its top notes back down
  if (fam === "ambient") {
    t.pattern = leadTune(r, song.key, [0], pick(r, AMBIENT_PLANS), verse, verseTop, hold);
    t.free = true;
    delete t.patternB;
    return;
  }
  const plans = TUNES[r() < BUILD_ODDS[fam] && kind !== "held" ? "build" : "answer"];
  t.pattern = leadTune(r, song.key, song.progression, pick(r, plans.verse), verse, verseTop, hold);
  t.patternB = leadTune(r, song.key, song.sections.chorus.progression, pick(r, plans.chorus), chorus, chorusTop, hold);
}

/** A short idea: when its notes start (`at`), and how it moves from its first note (`steps`, in scale steps). */
function leadMotif(r, fam, energy, kind) {
  const at = pick(r, kind === "held" ? HELD_RHYTHMS : LEAD_RHYTHMS[fam][energy < 0.5 && kind !== "repeated" ? 0 : 1]);
  return { kind, at, steps: leadContour(r, at.length, kind) };
}

/** A shape with a direction: mostly steps, now and then a small leap; or mostly the same note. */
function leadContour(r, n, kind) {
  const stay = kind === "repeated" ? 0.8 : 0.12;
  const shape = pick(r, ["arch", "arch", "rise", "fall", "dip"]);
  const out = [0];
  for (let i = 1; i < n; i++) {
    const early = i <= n / 2;
    const dir = shape === "rise" ? 1 : shape === "fall" ? -1 : (shape === "arch") === early ? 1 : -1;
    out.push(out[i - 1] + dir * (r() < stay ? 0 : r() < 0.7 ? 1 : 2));
  }
  return out;
}

const isChordTone = (x, c) => [0, 2, 4].includes(mod7(x - c));
/** The nearest root, third or fifth of the chord on degree `c` (the lower one when two are as near). */
export function nearestChordTone(x, c) {
  for (const k of [0, -1, 1, -2, 2]) if (isChordTone(x + k, c)) return x + k;
  return x;
}
function chordToneBelow(x, c) {
  do x--; while (!isChordTone(x, c));
  return x;
}
function chordToneAbove(x, c) {
  do x++; while (!isChordTone(x, c));
  return x;
}

/** The idea's first half: its notes before the middle of the bar, two at least unless they're held. */
function firstHalf({ kind, at, steps }) {
  const n = at.filter((s) => s < 8).length;
  return n > 1 || kind === "held" ? { at: at.slice(0, n), steps: steps.slice(0, n) } : { at: [at[0], at[0] + 2], steps: steps.slice(0, 2) };
}

/** An idea coming back with one thing changed, its rhythm still recognizable: {at, steps, up: scale steps to move it}. */
function changedIdea(r, motif) {
  const { at, steps } = motif, n = at.length, half = firstHalf(motif);
  switch (pick(r, ["move", "move", "end", "end", "half", "stretch", "shift"])) {
    case "end": { // a new ending: its last note, or last two, go the other way
      const from = n > 3 ? n - 2 : n - 1, way = steps[n - 1] > steps[from - 1] ? -1 : 1;
      return { at, steps: steps.map((s, i) => (i < from ? s : steps[from - 1] + way * (i - from + 1))), up: 0 };
    }
    case "half": return { ...half, up: 0 };
    case "stretch": return { at: half.at.map((s) => 2 * s), steps: half.steps, up: 0 };
    case "shift": { // half a beat late
      const on = at.filter((s) => s < 14);
      return { at: on.map((s) => s + 2), steps: steps.slice(0, on.length), up: 0 };
    }
    default: return { at, steps, up: r() < 0.6 ? 1 : -1 };
  }
}

/**
 * A tune, one bar for each entry of its plan. Notes on the beat, and long ones,
 * are chord notes; the ones between step from one to the next. One note is the
 * highest. An ending comes down to a long chord note: a third or fifth when it's
 * open, the tonic (or the chord's root) when it's firm. Then the line is smoothed
 * (settle) and gets its one surprise.
 */
function leadTune(r, key, progression, plan, motif, topMidi, hold) {
  const chord = plan.map((_, b) => chordDeg(progression[b % progression.length]));
  const peakBar = plan.findIndex((w) => w === "^" || w === "2"), high = Math.max(...motif.steps), half = firstHalf(motif);
  let peak = 14;
  while (degreeToMidi(key, peak, 4) > topMidi || !isChordTone(peak, chord[peakBar])) peak--;
  const under = pick(r, [2, 3]), low = peak - high - under, closings = motif.kind === "held" ? HELD_CLOSINGS : CLOSINGS, ends = { o: pick(r, closings), c: pick(r, closings) };
  if (motif.kind === "held") hold = Math.max(hold, 12);
  const bars = [];
  let last = peak - under - 1;
  plan.forEach((what, b) => {
    const c = chord[b];
    if (typeof what === "number") {
      const same = bars[what];
      if (same.at.length) last = same.notes.at(-1);
      return bars.push(same);
    }
    if (!what) return bars.push({ c, at: [], notes: [], gate: [], firm: [], top: -1, end: -1 });
    const ending = what === "o" || what === "c";
    let at, notes, top = -1;
    if (ending) {
      at = ends[what];
      let end = nearestChordTone(last - 2, c);
      if (what === "c") end = nearestDegree(last - 1, isChordTone(0, c) ? 0 : c);
      else if (mod7(end - c) === 0) end = end + 2 < peak ? end + 2 : end - 3;
      end += end >= peak ? -7 : end < peak - 8 ? 7 : 0;
      notes = at.map((_, i) => (i === at.length - 1 ? end : motif.kind === "repeated" ? last : last + Math.trunc(((end - last) * (i + 1)) / at.length)));
    } else if (what === "2") {
      const h = Math.max(...half.steps), to = half.steps.map((s) => peak - h + s);
      at = [...half.at, ...half.at.map((s) => s + 8)];
      notes = [...to.map((x) => x - 2), ...to];
      top = to.length + half.steps.indexOf(h);
    } else if (what === "^") {
      at = motif.at;
      notes = motif.steps.map((s) => peak - high + s);
      top = motif.steps.indexOf(high);
    } else {
      const idea = what === "m" ? changedIdea(r, motif) : what === "a" ? { ...motif, up: 0 } : { ...half, up: what === "H" ? 1 : 0 };
      at = idea.at;
      notes = idea.steps.map((s) => low + s + idea.up);
    }
    const n = at.length;
    const gate = at.map((s, i) => Math.min(i === n - 1 && ending ? Math.max(8, hold) : hold, (i === n - 1 ? 16 : at[i + 1]) - s));
    const firm = at.map((s, i) => s % 8 === 0 || i === n - 1 || (!ending && (s % 4 === 0 || gate[i] >= 4)));
    const drawn = notes.slice();
    for (let i = 0; i < n; i++) {
      if (i === top) { notes[i] = peak; continue; }
      if (!firm[i] || (ending && i === n - 1)) continue; // (an ending is already where it belongs)
      notes[i] = nearestChordTone(notes[i], c);
      // A move the chord would flatten into a repeated note goes on to the next chord note instead.
      if (i && !ending && notes[i] === notes[i - 1] && drawn[i] !== drawn[i - 1]) notes[i] = drawn[i] > drawn[i - 1] ? chordToneAbove(notes[i], c) : chordToneBelow(notes[i], c);
      if (notes[i] >= peak) notes[i] = chordToneBelow(peak, c);
      const from = i ? notes[i - 1] : last;
      while (from - notes[i] > 5) notes[i] = chordToneAbove(notes[i], c); // no leap over a sixth
      while (notes[i] - from > 5) notes[i] = chordToneBelow(notes[i], c);
      if (notes[i] >= peak) notes[i] = chordToneBelow(peak, c);
      while (notes[i] < peak - 8) notes[i] = chordToneAbove(notes[i], c); // the whole tune fits in a ninth
    }
    for (let i = 0; i < n; i++) {
      if (firm[i] || i === top) continue;
      const from = i ? notes[i - 1] : last, to = notes[i + 1];
      if (Math.abs(notes[i] - from) > 2 || Math.abs(notes[i] - to) > 2 || (motif.kind !== "repeated" && notes[i] === from && from === to)) notes[i] = to === from ? from - 1 : from + Math.sign(to - from);
      notes[i] = Math.max(peak - 8, Math.min(peak - 1, notes[i]));
    }
    last = notes[n - 1];
    bars.push({ c, at: at.slice(), notes, gate, firm, top, end: ending ? n - 1 : -1 });
  });
  settle(bars, peak, motif.kind);
  if (plan.length === 8) surprise(r, bars, plan, peak, motif.kind);
  return bars.map(({ at, notes, gate }, b) => {
    const bar = Array(16).fill(null);
    at.forEach((s, i) => {
      const height = Math.max(0, Math.min(1, 1 - (peak - notes[i]) / 8));
      bar[s] = { d: notes[i] - chord[b], o: 0, v: round2(0.6 + (s % 8 === 0 ? 0.1 : s % 4 === 0 ? 0.05 : 0) + 0.2 * height), g: gate[i] };
    });
    return bar;
  });
}

/** Every note of a tune in the order it's heard, as [bar, index]. A bar that comes back is the same object. */
const inOrder = (bars) => bars.flatMap((bar) => bar.at.map((_, i) => [bar, i]));
/** The note nearest to `x` that `ok` allows, in a tune's range (a chord note where it's firm), or `x` when there's none. */
function nearestAllowed(x, c, firm, peak, ok) {
  for (let k = 1; k <= 8; k++) for (const y of [x - k, x + k]) if (y >= peak - 8 && y < peak && (!firm || isChordTone(y, c)) && ok(y)) return y;
  return x;
}

/**
 * Smooths a tune as a whole: no jump over a sixth; a jump that lands near the
 * top or bottom of its range turns back towards the middle; and only a
 * repeated-note tune plays a note three times running. The high point and the
 * endings' last notes stay where they are, so the note before gives way.
 */
function settle(bars, peak, kind) {
  const seq = inOrder(bars), middle = peak - 4, at = (k) => seq[k][0].notes[seq[k][1]];
  const fixed = (k) => seq[k][1] === seq[k][0].top || seq[k][1] === seq[k][0].end;
  const move = (k, ok) => { const [bar, i] = seq[k]; bar.notes[i] = nearestAllowed(bar.notes[i], bar.c, bar.firm[i], peak, ok); };
  for (let pass = 0; pass < 4; pass++) {
    let jump = 0; // the last jump, while the tune still has to turn back from it
    for (let k = 1; k < seq.length; k++) {
      if (Math.abs(at(k) - at(k - 1)) > 5) {
        if (!fixed(k)) move(k, (y) => Math.abs(y - at(k - 1)) <= 5);
        else if (!fixed(k - 1)) move(k - 1, (y) => Math.abs(at(k) - y) <= 5);
      }
      if (kind !== "repeated" && k > 1 && at(k) === at(k - 1) && at(k) === at(k - 2)) {
        const mid = fixed(k - 1) ? k : k - 1;
        if (!fixed(mid)) move(mid, (y) => Math.abs(y - at(k - 2)) <= 3);
      }
      if (at(k) === at(k - 1)) continue;
      if (jump && (at(k) - at(k - 1)) * jump > 0) {
        const from = at(k - 1);
        if (!fixed(k)) move(k, (y) => (y - from) * jump < 0 && Math.abs(y - from) <= 5);
        else if (!fixed(k - 1)) move(k - 1, (y) => Math.abs(y - middle) < 2 && Math.abs(at(k) - y) <= 5);
      }
      const by = at(k) - at(k - 1);
      jump = Math.abs(by) >= 3 && Math.abs(at(k) - middle) >= 2 && (at(k) - middle) * by > 0 ? by : 0;
    }
  }
}

/** Puts one surprise in a tune, in a bar that's heard only once in it. The later bars come first: a surprise works best once the idea is known. */
function surprise(r, bars, plan, peak, kind) {
  const once = [6, 5, 4, 2, 3, 7].filter((b) => plan[b] && typeof plan[b] !== "number" && !plan.includes(b)), first = pick(r, SURPRISES[kind]);
  for (const what of [first, ...SURPRISES[kind].filter((x) => x !== first)]) {
    if (what === "leap" ? leapToTop(bars, peak) : once.some((b) => (what === "run" ? runInto(bars[b], peak) : strikeAgain(bars[b])))) return;
  }
}

/** Drops the note before the high point as low as it goes, so the tune leaps up a seventh or more. */
function leapToTop(bars, peak) {
  const seq = inOrder(bars), k = seq.findIndex(([bar, i]) => i === bar.top);
  if (k < 2 || seq[k - 1][0].end === seq[k - 1][1]) return false;
  let [bar, i] = seq[k - 1];
  const before = seq[k - 2][0].notes[seq[k - 2][1]];
  for (let y = peak - 8; y <= peak - 6; y++) {
    if (!isChordTone(y, bar.c) || Math.abs(y - before) > 5) continue;
    if (bars.indexOf(bar) !== bars.lastIndexOf(bar)) { // a bar heard twice: only this time
      bar = { ...bar, notes: bar.notes.slice() };
      bars[bars.lastIndexOf(seq[k - 1][0], bars.indexOf(seq[k][0]))] = bar;
    }
    bar.notes[i] = y;
    return true;
  }
  return false;
}

/** Leads into a note with three quick ones, from the side the tune comes from. */
function runInto(bar, peak) {
  for (let i = bar.at.length - 1; i > 0; i--) {
    const s = bar.at[i], to = bar.notes[i], from = s - 3;
    if (from - bar.at[i - 1] < 1 || from % 8 === 0 || from % 8 > 5) continue;
    let way = bar.notes[i - 1] < to ? -1 : 1;
    if (to + 3 * way >= peak || to + 3 * way < peak - 8) way = -way;
    if (to + 3 * way >= peak || to + 3 * way < peak - 8 || Math.abs(to + 3 * way - bar.notes[i - 1]) > 5) continue;
    bar.gate[i - 1] = Math.min(bar.gate[i - 1], from - bar.at[i - 1]);
    bar.at.splice(i, 0, from, from + 1, from + 2);
    bar.notes.splice(i, 0, to + 3 * way, to + 2 * way, to + way);
    bar.gate.splice(i, 0, 1, 1, 1);
    return true;
  }
  return false;
}

/** Strikes a chord note four times in place of holding it. */
function strikeAgain(bar) {
  for (let i = bar.at.length - 1; i >= 0; i--) {
    const s = bar.at[i], room = (i + 1 < bar.at.length ? bar.at[i + 1] : 16) - s, gap = room >= 8 ? 2 : 1;
    if (room < 4 || i === bar.top || i === bar.end || !isChordTone(bar.notes[i], bar.c)) continue;
    bar.at.splice(i, 1, s, s + gap, s + 2 * gap, s + 3 * gap);
    bar.notes.splice(i, 1, ...Array(4).fill(bar.notes[i]));
    bar.gate.splice(i, 1, ...Array(4).fill(gap));
    return true;
  }
  return false;
}

/** The note on scale degree `d` (in any octave) nearest to `x`. */
function nearestDegree(x, d) {
  const up = mod7(d - x);
  return up <= 3 ? x + up : x + up - 7;
}

/**
 * The last chorus isn't a copy: the tune gets a new ending, a few more notes
 * between its long ones, or both (the lead's optional patternLast). It stays
 * under the chorus's high point.
 */
function composeLast(r, song) {
  const { lead } = song.tracks, progression = song.sections.chorus.progression;
  if (song.family === "ambient" || !(lead.level > 0)) return;
  const how = r(), bars = lead.patternB.map((bar) => bar.slice()), chord = bars.map((_, b) => chordDeg(progression[b % progression.length]));
  const seq = lead.patternB.flatMap((bar, b) => bar.flatMap((e, s) => (e ? [{ b, s, x: chord[b] + e.d, e }] : []))), top = Math.max(...seq.map((n) => n.x));
  const put = (b, s, x, v, g) => { bars[b][s] = { d: x - chord[b], o: 0, v, g }; };
  let added = 0;
  if (how >= 0.4) {
    for (let k = 0; k < seq.length - 1 && added < 6; k++) {
      const { b, s, x, e } = seq[k], next = seq[k + 1], gap = (next.b - b) * 16 + next.s - s, at = s + (gap >= 8 ? 6 : gap - 2);
      if (gap < 4 || gap > 16 || at > 14 || at % 4 !== 2 || (gap < 6 && r() < 0.5)) continue; // room for one more, off the beat
      const way = next.x - x, y = Math.abs(way) >= 2 ? next.x - Math.sign(way) : next.x + 1 < top && r() < 0.5 ? next.x + 1 : next.x - 1;
      if (y >= top || y < top - 8) continue;
      bars[b][s] = { ...e, g: Math.min(e.g, at - s) };
      put(b, at, y, round2(e.v * 0.9), 2);
      added++;
    }
  }
  if (how < 0.4 || how >= 0.8 || added < 2) {
    // A walk into the home note, an octave higher when the tune has room for it.
    const b = bars.length - 1, c = chord[b], was = seq.at(-1).x, end = was + 7 <= top ? was + 7 : was, way = end + 3 < top && end === was ? 1 : -1;
    let from = nearestChordTone(end + 4 * way, c);
    if (from >= top || from < top - 8) from = nearestChordTone(end + 2 * way, c);
    bars[b] = Array(16).fill(null);
    [0, 4, 6].forEach((s, i) => put(b, s, from + Math.trunc(((end - from) * i) / 3), 0.75, i ? 2 : 4));
    put(b, 8, end, 0.8, 8);
  }
  lead.patternLast = bars;
}

// ---------- the bass

/** Two-bar rhythms, [first bar, its answer]: calm, middling and busy songs, and grooves that hold or move. The one that sits best with the song's kick is the likeliest. */
const BASS_RHYTHMS = {
  song: [
    [[[0, 8], [0, 10]], [[0, 6, 8], [0, 8, 14]], [[0, 10], [0, 8, 12]], [[0, 6], [0, 10, 14]], [[0, 12], [0, 8, 14]], [[0, 8, 10], [0, 6]]],
    [[[0, 3, 8], [0, 3, 8, 14]], [[0, 6, 8, 14], [0, 6, 10]], [[0, 4, 6, 8], [0, 8, 10, 14]], [[0, 6, 10], [0, 6, 10, 12]], [[0, 3, 6, 10], [0, 3, 10, 14]], [[0, 2, 8, 10], [0, 2, 8, 14]], [[0, 8, 11], [0, 3, 8, 11, 14]]],
    [[[0, 2, 6, 8, 10, 14], [0, 2, 6, 10, 11, 14]], [[0, 3, 6, 8, 11, 14], [0, 3, 6, 10, 12]], [[0, 2, 4, 6, 8, 10, 12, 14], [0, 2, 4, 6, 8, 10, 14]], [[0, 3, 6, 10, 11], [0, 3, 6, 10, 14]], [[0, 2, 3, 8, 10, 14], [0, 2, 3, 6, 8, 11, 14]], [[0, 6, 7, 10, 14], [0, 6, 7, 12, 14]]],
  ],
  groove: [
    [[[0, 8, 10], [0, 8, 14]], [[0, 10], [0, 7, 10, 14]], [[0, 6, 10], [0, 6, 8, 14]], [[0, 10, 11], [0, 10, 14]], [[0, 7, 10], [0, 7, 8, 11]]],
    [[[0, 3, 6, 10], [0, 3, 10, 14]], [[0, 3, 8, 11], [0, 3, 8, 14]], [[0, 2, 7, 10], [0, 2, 10, 11, 14]], [[0, 6, 7, 10], [0, 6, 10, 13]], [[0, 3, 4, 10], [0, 3, 4, 8, 11, 14]]],
  ],
};
/** Which 16ths of each beat a journey's sequence takes. The kick has the first. */
const ROLLS = [[1, 2, 3], [2, 3], [2], [1, 2], [1, 3]];
/** What a riff plays besides the root, in scale steps from it: the octave, fifth, seventh and third, and the fifth and seventh below. */
const BASS_COLOURS = [[7], [4], [4, 7], [6, 7], [4, 6], [-3], [-1], [2, 4], [-1, 4]];
/** The lowest and highest bass notes: small speakers lose anything lower, and higher ones fold back down (mixer.js). */
const BASS_LOW = 33, BASS_HIGH = 55;

/** Verse and chorus: often one riff, busier in the chorus; otherwise the chorus gets its own. */
function composeBass(r, song) {
  const { bass, drums, lead } = song.tracks, e = song.energy, up = Math.min(1, e + 0.15);
  const riff = bassRiff(r, song.family, e);
  const chorus = r() < 0.6 ? riff : bassRiff(r, song.family, up);
  const tune = (k) => (lead.level > 0 && !lead.free ? lead[k] : null);
  bass.pattern = bassLine(r, song, song.progression, drums.pattern.kick, tune("pattern"), e, riff);
  bass.patternB = bassLine(r, song, song.sections.chorus.progression, drums.patternB.kick, tune("patternB"), up, chorus);
}

/**
 * A riff's own character: for every 16th of its two bars, which note it would
 * play there and how long. The rhythm then decides which of them are heard, so
 * a riff keeps its notes when the chorus plays it to a busier rhythm.
 */
function bassRiff(r, fam, e) {
  const colour = pick(r, BASS_COLOURS), rooted = fam === "journey" ? 0.72 : 0.45 + 0.2 * r();
  const clipped = 0.15 + 0.5 * r(), hold = fam === "groove" ? 8 : e < 0.4 ? 8 : e < 0.65 ? 5 : 3;
  const moves = r() < 0.45, roll = pick(r, ROLLS), notes = [];
  for (let i = 0; i < 32; i++) {
    let d = r() < rooted ? 0 : pick(r, colour);
    if (i % 4 === 0 && (d === 6 || d === -1)) d = 0; // a seventh passes by; it doesn't sit on a beat
    notes.push({ d, g: r() < clipped ? pick(r, [1, 2]) : hold });
  }
  // A journey's sequence always has a note that moves.
  const last = 4 + roll.at(-1);
  if (fam === "journey" && !roll.some((k) => notes[4 + k].d !== 0)) notes[last].d = colour[0];
  return { colour, notes, moves, roll };
}

/**
 * The bass line, as many bars as the tune: the riff's two bars, then the same
 * again with a small change and a last step into the next chord, and all of it
 * once more with another change. It works with the song's kick,
 * lands on each chord's root, fills in where the tune rests and keeps out of
 * its way where it's busy. Ambient pieces hold long notes instead.
 */
function bassLine(r, song, progression, kick, tune, e, riff) {
  const fam = song.family, key = song.key, chord = (b) => progression[b % progression.length];
  const kicks = kick.flatMap((v, i) => (v >= 0.5 ? [i] : []));
  const long = tune ? tune.length : 8;
  const bars = fam === "ambient" ? heldBass(r) : fam === "journey" ? rolledBass(r, riff) : riffBass(r, fam, kicks, e, riff);
  // Each root goes in the octave nearest the last one, away from where the tune goes when there's a choice.
  const middle = riff.colour.includes(7) ? 40 : 43, octave = [], roots = [], sung = [];
  for (let b = 0; b < long; b++) {
    const c = chord(b), first = tune ? tune[b].find(Boolean) : null, last = b ? roots[b - 1] : middle;
    sung.push(first ? chordTone(key, c, first.d, 4 + first.o) : null);
    let best = 0, least = Infinity;
    for (const o of [0, -1, 1]) {
      const m = chordTone(key, c, 0, 2 + o);
      let cost = Math.abs(m - last) + Math.abs(m - middle) + (m < BASS_LOW || m > BASS_HIGH ? 100 : 0);
      if (b && sung[b] !== null && sung[b - 1] !== null) {
        if ((sung[b] - sung[b - 1]) * (m - last) > 0) cost += 4;
        if (m !== last && (sung[b] - m) % 12 === 0 && (sung[b - 1] - last) % 12 === 0) cost += 6;
      }
      if (cost < least) { least = cost; best = o; }
    }
    octave.push(best);
    roots.push(chordTone(key, c, 0, 2 + best));
  }
  return octave.map((o, b) => {
    const c = chord(b), b2 = (b + 1) % long, half = b % 4;
    let line = bars[b % bars.length].map((h) => h.slice());
    if (fam === "song" || fam === "groove") {
      const starts = tune ? tune[b].flatMap((n, i) => (n ? [i] : [])) : [];
      // A busy tune: the bass drops the notes in its second half that the kick doesn't share.
      if (starts.length > 3) line = line.filter(([s]) => s < 9 || kicks.includes(s) || r() < 0.5);
      const free = tune ? !starts.some((s) => s >= 8) : b % 2 === 1;
      const runs = free && r() < (tune ? 0.8 : 0.45);
      if (half === 3 || runs || (half === 1 && r() < 0.35)) line = stepInto(line, bassWay(chordDeg(chord(b2)) - chordDeg(c) + 7 * (octave[b2] - o)), runs);
    } else if (fam === "journey" && half === 3) {
      line.at(-1)[1] = bassWay(chordDeg(chord(b2)) - chordDeg(c) + 7 * (octave[b2] - o))[1];
    }
    const bar = Array(16).fill(null);
    line.forEach(([s, d, v, g], i) => { bar[s] = { d: bassFit(key, c, o, d), o, v, g: Math.min(g, (i + 1 < line.length ? line[i + 1][0] : 16) - s) }; });
    return bar;
  });
}

const bassHit = (s, d, g) => [s, d, s === 0 ? 0.9 : s % 4 === 0 ? 0.85 : s % 2 === 0 ? 0.78 : 0.72, g];

/** Songs and grooves: the rhythm, with the riff's notes on it. Returns eight bars of [step, scale steps from the root, velocity, longest gate]. */
function riffBass(r, fam, kicks, e, riff) {
  const choices = BASS_RHYTHMS[fam === "groove" ? "groove" : "song"][fam === "groove" ? (riff.moves ? 1 : 0) : e < 0.4 ? 0 : e < 0.65 ? 1 : 2];
  let pair = choices[0], best = -1;
  for (const p of choices) {
    const all = [...p[0], ...p[1]], score = all.filter((s) => kicks.includes(s)).length / all.length + 0.6 * r();
    if (score > best) { best = score; pair = p; }
  }
  // A note right beside an off-beat kick joins it.
  const lock = (at) => [...new Set(at.map((s) => (s === 0 || kicks.includes(s) ? s : [s - 1, s + 1].find((k) => k % 4 !== 0 && kicks.includes(k)) ?? s)))].sort((a, b) => a - b);
  const bar = (at, from) => lock(at).map((s) => {
    const n = riff.notes[s < 8 ? s : from + s]; // the answer starts like the first bar and ends its own way
    return bassHit(s, s === 0 ? 0 : n.d, n.g);
  });
  const one = bar(pair[0], 0), two = bar(pair[1], 16);
  if (fam === "groove" && !riff.moves) for (const b of [one, two]) b[0][3] = 8;
  const changed = (change) => {
    const out = one.map((h) => h.slice()), end = out.at(-1);
    if (change === 0 && out.length > 2) out.splice(1 + Math.floor(r() * (out.length - 1)), 1);
    else if (change === 1) end[1] = end[1] === 0 ? pick(r, riff.colour) : 0;
    else if (change === 2 && end[0] < 13) out.push(bassHit(14, pick(r, riff.colour), 2));
    return out;
  };
  const change = Math.floor(r() * 4), three = changed(change), seven = changed((change + 1 + Math.floor(r() * 2)) % 3);
  return [one, two, three, two, one, two, seven, two];
}

/** Journeys: a running sequence between the kick's beats. One or two of its notes move, and the second bar moves them differently. */
function rolledBass(r, riff) {
  const full = r() < 0.5; // the answer's last beat runs through
  return [0, 1, 2, 3].map((b) => {
    const line = [];
    for (let i = 0; i < 16; i++) {
      const roll = full && b % 2 === 1 && i >= 12 ? ROLLS[0] : riff.roll;
      if (!roll.includes(i % 4)) continue;
      const n = riff.notes[(b % 2 === 1 && i >= 8 ? 16 : 0) + (i % 8)];
      line.push([i, i < 4 ? 0 : n.d, i % 4 === roll[0] ? 0.85 : 0.7, roll.length === 1 ? 2 : 1]);
    }
    return line;
  });
}

/** Scale steps a journey's sequence can move a note to: the drone's chord notes and its seventh, and below it for the bass. */
const BASS_MOVES = [0, 2, 4, 4, 6, 7, 7, -1, -3], PLUCK_MOVES = [0, 2, 4, 6, 7];

/**
 * Journeys: the bass's sequence and the arpeggio change slowly, a note or two
 * at a time (track.evolve). One changes every 8 bars and the other every 16, so
 * they don't turn together. Each change joins the ones before it, then they
 * leave again in the same order until the part is back where it started.
 */
function evolveJourney(r, song) {
  const { bass, pluck } = song.tracks, quick = r() < 0.5, key = song.key, chorus = song.sections.chorus.progression;
  const inRange = (bar, prog, b, s, d) => { const m = chordTone(key, prog[b % prog.length], d, 2 + bar[s].o); return m >= BASS_LOW && m <= BASS_HIGH; };
  const uses = [[bass.pattern, song.progression], [bass.patternB, chorus]];
  for (const s of Object.values(song.sections)) if (s.progression && s.progression !== chorus) uses.push([bass.pattern, s.progression]);
  const fits = (at, d) => uses.every(([pat, prog]) => pat.every((bar, b) => b % 2 !== at >> 4 || !bar[at % 16] || inRange(bar, prog, b, at % 16, d)));
  // The last note of the second bar leads into the next chord, so it stays.
  const leads = (at) => at >= 16 && bass.pattern.some((bar, b) => b % 2 === 1 && bar.findLastIndex(Boolean) === at - 16);
  bass.evolve = evolution(r, bass, quick ? 8 : 16, BASS_MOVES, (at, d) => !leads(at) && fits(at, d));
  if (pluck.level > 0) pluck.evolve = evolution(r, pluck, quick ? 16 : 8, PLUCK_MOVES, (at, d) => pluck.pattern.every((bar, b) => b % 2 !== at >> 4 || !bar[at % 16] || (bar[at % 16].d - d) % 7 !== 0)); // (an octave may fold back onto the same note)
}

/** A part's slow changes: three when they come quickly, otherwise two. Each moves one place in the bar, in both bars of a pair where it can. */
function evolution(r, track, bars, moves, ok) {
  const changes = [], used = new Set();
  const has = (at) => track.pattern.some((bar, b) => b % 2 === at >> 4 && bar[at % 16]);
  const same = (at, d) => track.pattern.some((bar, b) => b % 2 === at >> 4 && bar[at % 16]?.d === d);
  while (changes.length < (bars === 8 ? 3 : 2)) {
    const choices = [];
    for (let s = 4; s < 16; s++) if (!used.has(s)) for (const d of moves) {
      const at = [s, 16 + s].filter((x) => has(x) && ok(x, d));
      if (at.length && !at.some((x) => same(x, d))) choices.push(at.map((x) => [x, d]));
    }
    if (!choices.length) break;
    const change = pick(r, choices);
    used.add(change[0][0] % 16);
    changes.push(change);
  }
  const n = changes.length, sets = [];
  for (let k = 1; k <= n; k++) sets.push(changes.slice(0, k).flat());
  for (let k = 1; k < n; k++) sets.push(changes.slice(k).flat());
  return n ? { bars, sets } : undefined;
}

/** Ambient pluck and texture loops by length: which figure or tone each bar has, "" for silence. */
const PLUCK_LOOPS = { 5: ["a", "", "b", "", ""], 7: ["a", "", "", "b", "", "c", ""], 9: ["a", "", "b", "", "", "a", "c", "", ""], 11: ["a", "b", "", "", "", "c", "", "", "b", "", ""] };
const TEXTURE_LOOPS = { 5: ["x", "x", "", "y", "y"], 7: ["x", "x", "x", "", "y", "y", ""], 9: ["x", "x", "", "y", "y", "y", "", "x", ""], 11: ["x", "x", "x", "", "", "y", "y", "", "x", "x", ""] };

/**
 * Ambient pieces: the tune, the pluck and the texture each go round on a loop
 * of their own (track.free), 5, 7, 9 or 11 bars long and never the same, with
 * silence in all of them, so they line up differently every time. The keys, the
 * pad and the bass keep the chords going underneath.
 */
function freeLoops(r, song) {
  const { lead, pluck, texture } = song.tracks, lengths = [5, 7, 9, 11].filter((n) => n !== lead.pattern.length), rest = () => Array(16).fill(null);
  const next = () => lengths.splice(Math.floor(r() * lengths.length), 1)[0];
  const set = (t, loop, bars) => { t.pattern = loop.map((k) => bars[k] || rest()); t.free = true; delete t.patternB; };
  // The pluck's figure; its notes backwards and half a beat late; and only how it starts, on another note.
  const at = pluck.pattern[0].flatMap((e, s) => (e ? [s] : [])), notes = at.map((s) => pluck.pattern[0][s]);
  const a = pluck.pattern[0], b = rest(), c = rest();
  at.forEach((s, i) => { b[s + 2] = { ...a[s], d: notes[notes.length - 1 - i].d }; });
  at.slice(0, 2).forEach((s) => { c[s] = { ...a[s], d: a[s].d === 7 ? 4 : a[s].d + 2 }; });
  set(pluck, PLUCK_LOOPS[next()], { a, b, c });
  const tone = (d) => { const bar = rest(); bar[0] = { ...texture.pattern[0][0], d }; return bar; };
  const x = texture.pattern[0][0].d;
  set(texture, TEXTURE_LOOPS[next()], { x: tone(x), y: tone(pick(r, [0, 4, 7].filter((d) => d !== x))) });
}

/** Ambient: one held root a bar; or a second note low in the answer; or a shorter root with silence after it. */
function heldBass(r) {
  const kind = r(), at = pick(r, [8, 10, 12]), d = pick(r, [4, 7, -3]);
  return [0, 1, 2, 3].map((b) => {
    if (kind < 0.4 || (kind < 0.75 && b % 2 === 0)) return [[0, 0, 0.7, 16]];
    if (kind < 0.75) return [[0, 0, 0.7, 16], [at, d, 0.6, 16]];
    return b === 3 ? [[0, 0, 0.7, 10], [12, d, 0.55, 4]] : [[0, 0, 0.7, 12]];
  });
}

/** The last two notes on the way to a root `away` scale steps off: [two short of it, one short of it]. */
function bassWay(away) {
  if (away > 4) away -= 7;
  if (away < -4) away += 7;
  if (away === 0) return [-2, -1];
  return away > 0 ? [away - 2, away - 1] : [away + 2, away + 1];
}

/** Ends a bar with a step into the next chord, or with a short run of two. */
function stepInto(line, way, run) {
  const from = run ? 12 : 13, kept = line.filter(([s]) => s === 0 || s < from);
  if (run) kept.push(bassHit(12, way[0], 2));
  kept.push(bassHit(14, way[1], 2));
  return kept;
}

/** A riff note moved into the bass's range: by an octave, or to the fifth where the octave above would be too high. */
function bassFit(key, c, o, d) {
  for (const x of d === 7 ? [7, 4] : d > 0 ? [d, d - 7] : [d, d + 7]) {
    const m = chordTone(key, c, x, 2 + o);
    if (m >= BASS_LOW && m <= BASS_HIGH) return x;
  }
  return 0;
}

// ---------- lead and pluck

/**
 * Lead and pluck take turns. Where the lead sings, the pluck leaves out the
 * notes that would start with the lead's, plays the others softer and stays
 * out of the lead's octave above; where the lead rests, it plays in full.
 * A journey's running arpeggio never stops: it only gets quieter.
 */
function makeRoom(song) {
  const { lead, pluck } = song.tracks;
  if (!(lead.level > 0 && pluck.level > 0) || lead.free) return;
  const own = { ...pluck, patternLast: pluck.patternB };
  for (const k of ["pattern", "patternB", "patternLast"]) {
    if (lead[k]) pluck[k] = lead[k].map((tune, b) => {
      const bar = own[k][b % own[k].length];
      if (!tune.some(Boolean)) return bar;
      return bar.map((e, i) => {
        if (!e || (tune[i] && song.family !== "journey")) return null;
        return { ...e, o: 0, v: round2(e.v * (tune[i] ? 0.6 : 0.75)) };
      });
    });
  }
}

// ---------- contrast

/** How loud each section's parts and pad are, against a chorus. */
const SECTION_LEVEL = { intro: 0.55, verse: 0.75, pre: 0.85, chorus: 1, bridge: 0.7, break: 0.6, outro: 0.8 };
const SECTION_PAD = { intro: 0.6, verse: 0.7, pre: 0.85, chorus: 1, bridge: 0.7, break: 0.45, outro: 0.8 };
/** Grooves keep steadier, and journeys already build by adding parts. */
const STEADY_LEVEL = { ...SECTION_LEVEL, intro: 0.7, verse: 0.85, pre: 0.9, break: 0.7 };

/**
 * Gives a song somewhere to go. It opens with one part and a second one joins
 * (fillOpening then lets some song and ambient pieces open fuller);
 * the first verse adds the others one at a time; choruses play nearly
 * everything; and once in the song it all drops to one part over a quiet pad
 * before building back up. Uses the parts the arrangement already chose.
 */
function shapeForm(r, song) {
  const has = (role) => song.tracks[role].level > 0;
  const palette = Object.keys(song.tracks).filter(has), tuned = ["keys", "texture", "pluck", "lead"].filter(has);
  const form = song.form, level = song.family === "groove" || song.family === "journey" ? STEADY_LEVEL : SECTION_LEVEL;
  const drop = dropAt(form);
  const chorusOut = pick(r, palette), lastChorus = form.findLastIndex((f) => f.section === "chorus");
  const firstVerse = form.findIndex((f) => f.section === "verse");
  const opener = pick(r, tuned);
  form.forEach((f, i) => {
    const k = level[f.section];
    let on = palette.filter((role) => f.layers?.[role] > 0);
    f.pad = SECTION_PAD[i === drop ? "break" : f.section];
    if (i === drop) {
      const alone = pick(r, tuned), then = pick(r, [...tuned, ...(has("bass") ? ["bass"] : [])]); // sometimes the same one: it stays alone
      const long = f.bars >= 16; // a long bridge drops for its first half only
      on = [...new Set([alone, then, ...(long ? on : [])])];
      f.enter = {};
      for (const role of on) if (role !== alone) f.enter[role] = 0.5;
      if (has("drums") && f.bars >= 8 && song.family !== "ambient") { // the beat leads back in
        if (!on.includes("drums")) on.push("drums");
        f.enter.drums = 0.75;
      }
    } else if (f.section === "intro") {
      const next = pick(r, palette.filter((x) => x !== opener)); // a song has at least two parts
      on = [opener, next];
      f.enter = { [next]: 0.5 };
    } else if (i === firstVerse) {
      // One new part at a time, the tune last.
      if (!on.includes(opener)) on.unshift(opener);
      const late = on.filter((x) => x !== opener && x !== "lead" && !(form[0].layers[x] > 0));
      if (on.includes("lead") && opener !== "lead" && !(form[0].layers.lead > 0)) late.push("lead");
      const slots = f.bars >= 16 ? [0.25, 0.5, 0.5] : [0.5];
      f.enter = {};
      late.forEach((x, n) => { if (n > 0 || late.length === 1) f.enter[x] = slots[Math.min(Math.max(n - 1, 0), slots.length - 1)]; });
    } else if (f.section === "chorus") {
      on = palette.filter((x) => i === lastChorus || palette.length < 4 || x !== chorusOut || on.includes(x));
      delete f.enter;
    }
    f.layers = Object.fromEntries(Object.keys(song.tracks).map((x) => [x, on.includes(x) ? round2(k * (0.9 + 0.1 * r())) : 0]));
  });
}

/** How often a piece opens fuller, in the families that may. Journeys build slowly from almost nothing, and grooves are better opening thin. */
const FULL_OPENING_ODDS = 0.4, FULL_OPENERS = ["song", "ambient"];

/**
 * Lets some song and ambient pieces open with three or more parts, all from the first bar. The
 * extra ones come from the section that follows, so the opening leads into it
 * and never empties out. Has its own random stream, so the rest of the song
 * stays as it was.
 */
function fillOpening(r, song) {
  const [intro, next] = song.form;
  if (!FULL_OPENERS.includes(song.family) || intro.section !== "intro" || r() >= FULL_OPENING_ODDS) return;
  const spare = Object.keys(song.tracks).filter((x) => next.layers[x] > 0 && !(intro.layers[x] > 0));
  if (!spare.length) return;
  const level = Math.max(...Object.values(intro.layers));
  for (let n = 1 + Math.floor(r() * spare.length); n > 0; n--) {
    const [x] = spare.splice(Math.floor(r() * spare.length), 1);
    intro.layers[x] = round2(level * (0.9 + 0.1 * r()));
    if (next.enter) delete next.enter[x]; // it's already playing
  }
  delete intro.enter;
}

/** Which form entry is the drop: the last breakdown or bridge. A form without one gets a breakdown cut from the end of the section before the last chorus. */
function dropAt(form) {
  let i = form.findLastIndex((f) => f.section === "break");
  if (i < 0) i = form.findLastIndex((f) => f.section === "bridge");
  if (i >= 0) return i;
  i = form.findLastIndex((f) => f.section === "chorus");
  const before = form[i - 1], bars = before.bars >= 16 ? 8 : 4;
  before.bars -= bars;
  form.splice(i, 0, { section: "break", bars });
  return i;
}
