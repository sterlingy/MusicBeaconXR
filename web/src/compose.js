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
      bar[s] = { d: notes[i] - c, o: 0, v: round2(0.6 + (s % 8 === 0 ? 0.1 : s % 4 === 0 ? 0.05 : 0) + 0.2 * height), g: gate[i] };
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

// ---------- the bass

/** Journeys: which 16ths of each beat the bass takes. The kick has the first. */
const ROLLS = [[1, 2, 3], [2, 3], [2]];

function composeBass(r, song) {
  const t = song.tracks.bass, drums = song.tracks.drums, e = song.energy;
  const colour = pick(r, [4, 7, 7, -3]); // what it plays besides the root: a fifth, an octave, the fifth below
  const roll = pick(r, ROLLS);
  t.pattern = bassLine(r, song, song.progression, drums.pattern.kick, e, colour, roll);
  t.patternB = bassLine(r, song, song.sections.chorus.progression, drums.patternB.kick, Math.min(1, e + 0.15), colour, ROLLS[0]);
}

/**
 * Four bars of bass, written against the song's own kick: with it in songs and
 * grooves, between its beats in journeys, one held root a bar in ambient
 * pieces. Three bars repeat; the fourth ends on a step into the next chord.
 */
function bassLine(r, song, progression, kick, e, colour, roll) {
  const fam = song.family, hits = []; // [step, scale steps above the root, velocity, longest gate]
  const kicks = kick.flatMap((v, i) => (v >= 0.5 ? [i] : []));
  if (fam === "ambient") hits.push([0, 0, 0.7, 16]);
  else if (fam === "journey") {
    for (let i = 0; i < 16; i++) if (roll.includes(i % 4)) hits.push([i, i === 14 && colour === 7 ? 7 : 0, i % 4 === roll[0] ? 0.85 : 0.7, roll.length === 1 ? 2 : 1]);
  } else if (fam === "groove") {
    // A held root, then the second half answers with the kick.
    hits.push([0, 0, 0.9, 8]);
    const late = kicks.filter((i) => i >= 8);
    (late.length ? late : [10]).forEach((i, k) => hits.push([i, k && r() < 0.4 ? colour : 0, 0.8, 4]));
  } else {
    const hold = e < 0.4 ? 8 : e < 0.65 ? 4 : 3;
    const four = kicks.length === 4 && kicks.every((i) => i % 4 === 0);
    // Under a kick on every beat a busy bass takes the off-beats; otherwise it lands with the kick.
    const at = four ? (e < 0.65 ? [0, 6, 8, 14] : [0, 2, 6, 10, 14]) : [0, ...kicks.filter((i) => i > 0)];
    const free = [6, 10, 14].filter((i) => !at.some((s) => Math.abs(s - i) < 2));
    if (free.length && r() < 0.3 + e * 0.5) at.push(pick(r, free)); // one note of its own
    at.sort((a, b) => a - b).forEach((i, k) => hits.push([i, k && r() < 0.35 ? colour : 0, i === 0 ? 0.9 : i % 4 === 0 ? 0.85 : 0.75, hold]));
  }
  let at = 44; // stay low and move little: each root goes in the octave nearest the last
  return [0, 1, 2, 3].map((b) => {
    const c = progression[b % progression.length], next = progression[(b + 1) % progression.length];
    let o = 0;
    for (const k of [-1, 1]) if (bassReach(song.key, c, k, at) < bassReach(song.key, c, o, at)) o = k;
    at = chordTone(song.key, c, 0, 2 + o);
    const line = hits.map((h) => h.slice());
    if (b === 3 && fam !== "ambient") {
      const away = nearestDegree(0, chordDeg(next) - chordDeg(c)); // the next root, from this one
      const step = away === 0 ? -3 : away > 0 ? away - 1 : away + 1; // one step short of it, or the fifth below when the chord stays
      const end = line.at(-1);
      if (end[0] >= 13) end[1] = step;
      else line.push([14, step, 0.7, 2]);
    }
    const bar = Array(16).fill(null);
    line.forEach(([s, d, v, hold], i) => { bar[s] = { d, o, v, g: Math.min(hold, (i + 1 < line.length ? line[i + 1][0] : 16) - s) }; });
    return bar;
  });
}

/** How far a root in octave 2 + `o` is from the last one and from the middle of the bass's range (far too low costs most). */
function bassReach(key, c, o, last) {
  const m = chordTone(key, c, 0, 2 + o);
  return Math.abs(m - last) + Math.abs(m - 45) + (m < 33 ? 100 : 0);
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
  if (!(lead.level > 0 && pluck.level > 0)) return;
  for (const k of ["pattern", "patternB"]) {
    pluck[k] = lead[k].map((tune, b) => {
      const own = pluck[k][b % pluck[k].length];
      if (!tune.some(Boolean)) return own;
      return own.map((e, i) => {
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
 * (fillOpening then lets some songs open fuller);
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

/** How often a song opens fuller. Journeys never do: they build slowly from almost nothing. */
const FULL_OPENING_ODDS = 0.4;

/**
 * Lets some songs open with three or more parts, all from the first bar. The
 * extra ones come from the section that follows, so the opening leads into it
 * and never empties out. Has its own random stream, so the rest of the song
 * stays as it was.
 */
function fillOpening(r, song) {
  const [intro, next] = song.form;
  if (song.family === "journey" || intro.section !== "intro" || r() >= FULL_OPENING_ODDS) return;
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
