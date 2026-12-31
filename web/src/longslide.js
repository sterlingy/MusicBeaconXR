// A long bass slide that punctuates a phrase. The parts that are playing hit once
// together and stop, the bass slides alone for two beats to a bar, and everything
// comes back on the next downbeat. It's one bar of a section, `solo` in the form:
//
//   solo: { bar,                      // which bar of the section
//           at, start,                // the 16th the others hit on, and the one the bass starts on
//           d, o, v, bend,            // the bass's note, as in a pattern: it holds to the end of the bar
//           hits: { drums?: { kick, snare }, keys?: { v }, <role>?: { d, o, v } },
//           pad?: 0..1,               // how much of the pad stays under it (0)
//           join?: { part, level },   // a resting part that comes in for the hit alone
//           pickup?: true }           // two soft snares lead back in
//
// Written last (song.js) from a stream of its own, seed + "|solo". stepEvents and
// drumHit in mixer.js and songPosition in form.js play it. Only the website does:
// the app loops the verse, where the same surprise would come round every few bars.
//
// General playing practice, not taken from any song. The app's twin, which writes
// the same songs, is scripts/beacon/song_long_slide.gd.

import { bendReach } from "./bends.js";
import { kitInstrument } from "./kitsounds.js";
import { bendFloor, foldIntoRange, inRange, noteInRange, partLine, partOctave, placeLine, sampled, settle, soundRange } from "./ranges.js";
import { chordsFor } from "./lastchord.js";
import { chordTone } from "./song.js";

// ---------- the rules to change by ear

/** How many songs of a family have one, of those with a bass and a place for it (which leaves about two in five grooves and a quarter of the others), and how many of those have a second (journeys keep to one). Ambient pieces never do. */
const ODDS = { song: 0.85, groove: 0.8, journey: 0.4 }, AGAIN = 0.25;
/** Where: the last bar before the next section, the end of a phrase halfway, or a surprise. */
const PLACES = { edge: 1, half: 0.6, surprise: 0.2 };
/** The 16th the hit lands on (so the slide lasts a bar, three beats or two), and how likely each is. */
const LENGTHS = [[0, 0.6], [4, 0.35], [8, 0.3]];
/** How often it goes up, and how often it runs into the next downbeat's note where it can (else it lands on a note of the chord). */
const UP = 0.55, RUN_ON = 0.4;
/** How far it goes, in semitones: a fifth to an octave. */
const FAR = [7, 12];
/** How often a resting part joins for the hit, where one can (about one moment in five or fewer); some of the pad stays; snares lead back in; the tune may have one more note after the hit. */
const JOIN = 0.4, BED = 0.25, PICKUP = 0.35, TALK_OVER = 0.1;
/** Bass sounds that have died away before a long slide is over (more than 6 dB down after a second). */
const SHORT = ["Riptide Pluck", "Ashen Pluck", "Reef Pluck", "Lantern Pluck", "sample:tuba", "sample:contrabass_pizz"];

const TUNES = ["lead", "pluck", "texture"], OTHERS = ["drums", "keys", ...TUNES], CHORD = [0, 2, 4];
const r4 = (x) => Math.round(x * 10000) / 10000;
/** The item of `list` ([item, weight] each) that `x` (0 to 1) lands on. */
function choose(x, list) {
  let left = x * list.reduce((n, e) => n + e[1], 0), i = 0;
  while (i < list.length - 1 && left >= list[i][1]) left -= list[i++][1];
  return list[i][0];
}

export function longSlides(r, song) {
  const first = r(), second = r(), rolls = [0, 1].map(() => Array.from({ length: 9 }, () => r()));
  const bass = song.tracks.bass, form = song.form, count = first < (ODDS[song.family] ?? 0) ? (second < AGAIN && song.family !== "journey" ? 2 : 1) : 0;
  const soundsOf = (t) => [t.kit?.preset || "", ...(t.sample ? [sampled(t.sample)] : [])], basses = soundsOf(bass);
  if (!count || !(bass.level > 0) || basses.some((s) => SHORT.includes(s) || bendReach("bass", s) < FAR[0])) return;
  const sec = 15 / song.bpm;
  const level = (f, p) => (p === "pad" ? f.pad ?? 1 : f.layers[p] || 0), from = (f, p) => Math.round((f.enter?.[p] ?? 0) * f.bars), to = (f, p) => Math.round((f.leave?.[p] ?? 1) * f.bars);
  const inBar = (f, p, b) => (p === "pad" || song.tracks[p].level > 0) && level(f, p) > 0 && b >= from(f, p) && b < to(f, p);
  const chords = (f) => chordsFor(f, song.sections?.[f.section]?.progression || song.progression); // as it's played, so lines sit where they will
  const isB = (f) => (song.sections?.[f.section]?.material || (f.section === "chorus" ? "B" : "A")) === "B";
  const lastChorus = (i) => form[i].section === "chorus" && form.findLastIndex((g) => g.section === "chorus") === i && form.findIndex((g) => g.section === "chorus") < i;
  const notes = (i, p) => { const t = song.tracks[p], B = isB(form[i]) && t.patternB; return B ? (lastChorus(i) && t.patternLast) || t.patternB : t.pattern; };
  const barOf = (i, p, b) => { const pat = notes(i, p); return pat[b % pat.length]; };

  /** The slides the bass can play there: [{d, x: scale steps it goes, run, semis}]. */
  const slides = (i, b, start) => {
    const f = form[i], prog = chords(f), chord = prog[b % prog.length], at = (x) => chordTone(song.key, chord, x, 2);
    const next = b + 1 < f.bars ? [i, b + 1] : [i + 1, 0], then = form[next[0]], thenChord = chords(then)[next[1] % chords(then).length], note = inBar(then, "bass", next[1]) ? barOf(next[0], "bass", next[1])[0] : null;
    const target = note && typeof thenChord === "number" ? thenChord + note.d + 7 * (note.o || 0) - chord : null;
    const out = [], ways = basses.map((sound) => { const range = soundRange("bass", sound); return { range, reach: bendReach("bass", sound), low: bendFloor(range), up: placeLine(partLine("bass", bass, notes(i, "bass"), prog, song.key, 2, sec), range).up }; });
    for (const d of [-3, 0, 2, 4, 7, 9, 11]) for (const [end, run] of [...[-3, 0, 2, 4, 7, 9, 11].map((e) => [e, false]), ...(target === null ? [] : [[target, true]])]) {
      const semis = at(end) - at(d);
      if (Math.abs(semis) < FAR[0] || Math.abs(semis) > FAR[1]) continue;
      if (ways.every(({ range, reach, low, up }) => {
        const n = at(d) + 12 * up;
        return Math.abs(semis) <= reach && noteInRange(range, n, (16 - start) * 0.95 * sec) === n && Math.min(n, n + semis) >= low && Math.max(n, n + semis) <= range.high;
      })) out.push({ d, x: end - d, run, semis, home: [0, 7].includes(d) || [0, 7].includes(end) });
    }
    return out;
  };
  /** Whether a part's note fits its sounds where its line sits, and where that is. */
  const placeOf = (i, b, p, e) => {
    const t = song.tracks[p], prog = chords(form[i]), octave = partOctave(song, p) + (p === "lead" && (t.lift ?? 1) && lastChorus(i) ? 1 : 0), line = partLine(p, t, notes(i, p), prog, song.key, octave, sec);
    const heard = foldIntoRange(p, chordTone(song.key, prog[b % prog.length], e.d, octave + (e.o || 0)));
    const places = soundsOf(t).map((sound) => { const range = soundRange(p, sound), up = range ? settle(p, line, range).up : 0; return !range || inRange(range, heard + 12 * up, 2 * sec) ? heard + 12 * up : null; });
    return places.includes(null) ? null : places.at(-1);
  };

  // Where it can go: the bass and another part playing, nobody on the way in or out, and the tune not in the middle of something.
  const spots = [];
  form.forEach((f, i) => {
    const next = form[i + 1];
    if (!next || ["intro", "break", "outro"].includes(f.section)) return;
    for (let b = 3; b < f.bars; b += 4) {
      const place = b === f.bars - 1 ? "edge" : f.bars >= 16 && b === 7 ? "half" : "surprise";
      if (place === "edge" && ["break", "outro"].includes(next.section)) continue;
      if (place !== "edge" && (f.bars < 16 || (f.section === "chorus" && !lastChorus(i) && form.findIndex((g) => g.section === "chorus") === i))) continue; // the first chorus is heard through
      const others = OTHERS.filter((p) => inBar(f, p, b)), prog = chords(f);
      if (!inBar(f, "bass", b) || !others.length || typeof prog[b % prog.length] !== "number" || (f.last != null && b === f.bars - 1)) continue;
      const still = ["bass", ...others, "pad"].every((p) => !inBar(f, p, b) || (from(f, p) < b - 1 && !(b < from(f, p) + (f.fadeIn?.[p] || 0)) && (p !== "bass" || b + 1 <= to(f, p) - (f.fadeOut?.[p] || 0))));
      if (!still) continue;
      for (const [at, w] of LENGTHS) {
        const start = at + (others.includes("drums") ? (at < 8 ? 2 : 1) : 0), // just after a kick, so it starts in the clear
           after = TUNES.filter((p) => p !== "texture" && others.includes(p) && (p === "lead" || !others.includes("lead"))).reduce((n, p) => n + barOf(i, p, b).filter((e, s) => e && s > at + 1).length, 0);
        spots.push({ i, b, at, start, after, others, w: w * PLACES[place] });
      }
    }
  });

  const used = [];
  for (let k = 0; k < count; k++) {
    const [where, which, way, run, joins, who, bed, pick, talk] = rolls[k];
    const free = spots.filter((s) => !used.includes(s.i) && s.after <= (talk < TALK_OVER ? 1 : 0)).map((s) => ({ ...s, slides: slides(s.i, s.b, s.start) })).filter((s) => s.slides.length);
    if (!free.length) return;
    const s = choose(where, free.map((x) => [x, x.w])), { i, b, at, start } = s, f = form[i];
    used.push(i);
    const narrow = (list, test) => (list.some(test) ? list.filter(test) : list);
    const slide = choose(which, narrow(narrow(s.slides, (x) => x.semis > 0 === way < UP), (x) => x.run === run < RUN_ON).map((x) => [x, x.home ? 2 : 1]));
    // It holds, then moves: late and quick, or early and slowly. On a note of the chord it arrives in time to be heard there.
    const g = 16 - start, wait = r4(g * (0.15 + 0.3 * talk)), there = slide.run ? r4(g * 0.95) : r4(g * 0.8);
    const solo = { bar: b, at, start, d: slide.d, o: 0, v: 0.95, bend: [[0, 0], [wait, 0], [there, slide.x]], hits: {} };

    const hit = (p) => {
      if (p === "drums") return { kick: 0.95, snare: 0.8 };
      if (p === "keys") return { v: 0.85 };
      const here = barOf(i, p, b), all = [here[at], ...here, ...notes(i, p).flat()].filter((e) => e && CHORD.includes(((e.d % 7) + 7) % 7));
      for (const e of all) {
        const heard = placeOf(i, b, p, e);
        if (heard !== null && !taken.includes(heard)) { taken.push(heard); return { d: e.d, o: e.o || 0, v: 0.85 }; }
      }
      return null; // it just stops
    };
    const taken = [];
    for (const p of s.others) { const h = hit(p); if (h) solo.hits[p] = h; }
    // Now and then a resting part joins: a high one, so it's clear of the rest.
    const resting = ["lead", "pluck", "keys"].filter((p) => song.tracks[p].level > 0 && !(level(f, p) > 0) && soundsOf(song.tracks[p]).every((x) => x));
    if (joins < JOIN && resting.length) {
      const part = resting[Math.floor(who * resting.length)], h = hit(part);
      if (h && (part === "keys" || placeOf(i, b, part, h) >= 60)) { solo.hits[part] = { ...h, v: 0.7 }; solo.join = { part, level: 0.8 }; }
    }
    if (inBar(f, "pad", b) && bed < BED) solo.pad = 0.3;
    if (s.others.includes("drums") && pick < PICKUP) solo.pickup = true;
    f.solo = solo;
    // It's the lead-in there: nothing else builds over the whole mix, and no echo is thrown.
    if (f.moves) f.moves = f.moves.filter((m) => !(m.points.at(-1)[0] > b && m.points[0][0] <= b + 1 && (!m.part || m.what === "echo" || m.part === "bass")));
    if (!bass.sample && ["Undertow", "Prism"].includes(kitInstrument("bass", bass.kit?.preset))) (f.moves ||= []).push({ what: "filter", part: "bass", points: [[r4(b + start / 16), 0], [b + 1, 0.6]] });
    if (f.moves && !f.moves.length) delete f.moves;
  }
}

// ---------- playing it

/** What a part plays at `step` of the bar of a solo, given `ev`, what its pattern has there. */
export function soloNote(solo, role, step, ev) {
  if (step < solo.at) {
    if (!ev || solo.join?.part === role) return null;
    return step + ev.g > solo.at ? { d: ev.d, o: ev.o, v: ev.v, g: solo.at - step } : ev; // it stops for the hit
  }
  if (role === "bass") return step === solo.start ? { d: solo.d, o: solo.o, v: solo.v, g: 16 - step, bend: solo.bend } : null;
  return step === solo.at && solo.hits[role] ? { ...solo.hits[role], g: 2 } : null;
}
/** The drums from the hit on. */
export function soloDrum(solo, voice, step) {
  if (step === solo.at) return solo.hits.drums?.[voice] || 0;
  return solo.pickup && voice === "snare" && step >= 14 ? (step === 14 ? 0.3 : 0.45) : 0;
}

/** What's wrong with a form entry's `solo` (empty when it's fine). */
export function checkSolo(s, name, bars) {
  if (s == null) return [];
  const whole = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi, part = (x) => typeof x === "number" && x >= 0 && x <= 1, note = (n) => n && whole(n.d, -14, 21) && whole(n.o ?? 0, -2, 2) && part(n.v);
  if (typeof s !== "object" || !whole(s.bar, 0, bars - 1) || !whole(s.at, 0, 12) || !whole(s.start, s.at, 14)) return [`${name} needs a bar of the section, and the 16ths it starts on`];
  const errs = [];
  if (!note(s) || !Array.isArray(s.bend) || !s.bend.length || s.bend.length > 16 || !s.bend.every((p, i) => Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && p[0] >= (i ? s.bend[i - 1][0] : 0) && p[0] <= 16 && typeof p[1] === "number" && Math.abs(p[1]) <= 14)) errs.push(`${name} must have a note (d, o, v) and a bend like a note's`);
  if (!s.hits || typeof s.hits !== "object" || !Object.entries(s.hits).every(([p, h]) => (p === "drums" ? h && [h.kick ?? 0, h.snare ?? 0].every(part) : p === "keys" ? h && part(h.v) : TUNES.includes(p) && note(h)))) errs.push(`${name}.hits must say what each part hits`);
  if (s.pad != null && !part(s.pad)) errs.push(`${name}.pad must be 0-1`);
  if (s.join != null && !(OTHERS.includes(s.join?.part) && part(s.join.level))) errs.push(`${name}.join must be a part and a level`);
  return errs;
}
