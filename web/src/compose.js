// How a song's parts are written: the tune, and (as the generator grows) the
// parts that answer it. The generator (song.js) picks the family, chords, form
// and sounds first; this then writes the notes, each part from its own random
// stream (seed + "|lead" and so on), so changing how one part is written
// leaves the others, the form and the sounds as they were.
//
// General songwriting practice, not taken from any song. The app has the same
// rules in scripts/beacon/song_compose.gd; tests/fixtures/song_gen.json keeps
// the two equal.

import { degreeToMidi } from "./song.js";

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const round2 = (v) => Math.round(v * 100) / 100;
const mod7 = (x) => ((x % 7) + 7) % 7;
/** A chord's scale degree (a borrowed chord keeps its own). */
const chordDeg = (c) => (c && typeof c === "object" ? c.d : c) | 0;

/** Writes the notes of every part this module knows. `stream(name)` returns a seeded random generator. */
export function compose(song, stream) {
  composeLead(stream("lead"), song);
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
 * Four-bar plans: "a" the motif, "s" the motif moved up to the phrase's high
 * point, "c" a closing bar, "" a rest. A verse leaves gaps for the other
 * parts; a chorus sings every bar.
 */
const VERSE_PLANS = [["a", "", "s", "c"], ["a", "s", "", "c"], ["", "a", "s", "c"]];
const CHORUS_PLANS = [["a", "s", "a", "c"], ["a", "a", "s", "c"]];
const AMBIENT_PLANS = [["a", "", "s", "c"], ["a", "s", "c", ""], ["s", "", "c", ""]];
const CLOSINGS = [[0, 4, 8], [0, 2, 4], [4, 8], [0, 6, 8]];

function composeLead(r, song) {
  const t = song.tracks.lead, fam = LEAD_RHYTHMS[song.family] ? song.family : "song";
  const verse = leadMotif(r, fam, song.energy);
  const chorus = leadMotif(r, fam, song.energy + 0.2);
  if (r() < 0.5) chorus.at = verse.at; // the chorus answers the verse in the same rhythm...
  if (chorus.at.length !== chorus.steps.length) chorus.steps = leadContour(r, chorus.at.length);
  const short = fam !== "ambient" && r() < 0.25; // ...and some tunes are played short
  const hold = short ? 2 : LEAD_HOLD[fam];
  const verseTop = 76 + Math.floor(r() * 4), chorusTop = verseTop + 2 + Math.floor(r() * 3);
  t.pattern = leadPhrase(r, song.key, song.progression, pick(r, fam === "ambient" ? AMBIENT_PLANS : VERSE_PLANS), verse, verseTop, hold, false);
  t.patternB = leadPhrase(r, song.key, song.sections.chorus.progression, pick(r, CHORUS_PLANS), chorus, chorusTop, hold, true);
  t.lift = 0; // the chorus already sits as high as stays mellow; an octave more would fold its top notes back down
}

/** A short idea: when its notes start (`at`), and how it moves from its first note (`steps`, in scale steps). */
function leadMotif(r, fam, energy) {
  const at = pick(r, LEAD_RHYTHMS[fam][energy < 0.5 ? 0 : 1]);
  return { at, steps: leadContour(r, at.length) };
}

/** A shape with a direction: mostly steps, now and then a small leap. */
function leadContour(r, n) {
  const shape = pick(r, ["arch", "arch", "rise", "fall", "dip"]);
  const out = [0];
  for (let i = 1; i < n; i++) {
    const early = i <= n / 2;
    const dir = shape === "rise" ? 1 : shape === "fall" ? -1 : (shape === "arch") === early ? 1 : -1;
    out.push(out[i - 1] + dir * (r() < 0.12 ? 0 : r() < 0.7 ? 1 : 2));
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

/**
 * One four-bar phrase. Notes on the beat, and long ones, are chord notes; the
 * ones between step from one to the next. One note is the highest, in the "s"
 * bar, and the closing bar comes down from there to a long chord note: the
 * tonic or the root in a chorus (`closed`), a third or fifth in a verse.
 */
function leadPhrase(r, key, progression, plan, motif, topMidi, hold, closed) {
  const chord = plan.map((_, b) => chordDeg(progression[b % progression.length]));
  const peakBar = plan.indexOf("s"), steps = motif.steps, high = Math.max(...steps);
  let peak = 14;
  while (degreeToMidi(key, peak, 4) > topMidi || !isChordTone(peak, chord[peakBar])) peak--;
  const under = pick(r, [2, 3]);
  const bars = [];
  let last = peak - under - 1;
  plan.forEach((what, b) => {
    if (!what) return bars.push(Array(16).fill(null));
    const c = chord[b];
    let at, notes, top = -1;
    if (what === "c") {
      at = pick(r, CLOSINGS);
      let end = nearestChordTone(last - 2, c);
      if (closed) end = nearestDegree(last - 1, isChordTone(0, c) ? 0 : c);
      else if (mod7(end - c) === 0) end = end + 2 < peak ? end + 2 : end - 3;
      notes = at.map((_, i) => (i === at.length - 1 ? end : last + Math.trunc(((end - last) * (i + 1)) / at.length)));
    } else {
      at = motif.at;
      const base = peak - high - (what === "s" ? 0 : under);
      notes = steps.map((s) => base + s);
      if (what === "s") top = steps.indexOf(high);
    }
    const n = at.length;
    const gate = at.map((s, i) => Math.min(i === n - 1 && what === "c" ? Math.max(8, hold) : hold, (i === n - 1 ? 16 : at[i + 1]) - s));
    const firm = at.map((s, i) => s % 8 === 0 || i === n - 1 || (what !== "c" && (s % 4 === 0 || gate[i] >= 4)));
    const drawn = notes.slice();
    for (let i = 0; i < n; i++) {
      if (i === top) { notes[i] = peak; continue; }
      if (!firm[i]) continue;
      notes[i] = nearestChordTone(notes[i], c);
      // A move the chord would flatten into a repeated note goes on to the next chord note instead.
      if (i && what !== "c" && notes[i] === notes[i - 1] && drawn[i] !== drawn[i - 1]) notes[i] = drawn[i] > drawn[i - 1] ? chordToneAbove(notes[i], c) : chordToneBelow(notes[i], c);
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
      if (Math.abs(notes[i] - from) > 2 || Math.abs(notes[i] - to) > 2 || (notes[i] === from && from === to)) notes[i] = to === from ? from - 1 : from + Math.sign(to - from);
      notes[i] = Math.max(peak - 8, Math.min(peak - 1, notes[i]));
    }
    const bar = Array(16).fill(null);
    at.forEach((s, i) => {
      const height = Math.max(0, Math.min(1, 1 - (peak - notes[i]) / 8));
      bar[s] = { d: notes[i] - c, o: 1, v: round2(0.6 + (s % 8 === 0 ? 0.1 : s % 4 === 0 ? 0.05 : 0) + 0.2 * height), g: gate[i] };
    });
    last = notes[n - 1];
    bars.push(bar);
  });
  return bars;
}

/** The note on scale degree `d` (in any octave) nearest to `x`. */
function nearestDegree(x, d) {
  const up = mod7(d - x);
  return up <= 3 ? x + up : x + up - 7;
}
