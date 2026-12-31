// How a song's notes move: slides, scoops, bends, falls and slow vibrato,
// written onto the finished parts (compose.js) once their sounds are chosen,
// since what a note can do depends on what plays it (bends.js bendReach). Each
// part draws from its own random stream (seed + "|moves-bass" and so on), so
// the tunes, chords and sounds are what they'd be without it.
//
// Most notes stay plain. The bass moves most: a place or two in its riff that
// slides every time it comes round, longer notes at the ends of phrases to bend
// or let fall, and a swoop into a bigger section. Then the lead and the plucked
// strings, a few times in eight bars; and now and then one note of a chord,
// while the others hold. Choruses move more than verses.
//
// General playing practice, not taken from any song. The app's twin is
// scripts/beacon/song_express.gd (tests/fixtures/song_gen.json keeps them equal).

import { bendReach } from "./bends.js";
import { bendFloor, noteInRange, partLine, placeLine, sampled, soundRange } from "./ranges.js";
import { chordTone } from "./song.js";
import { KIT_CATALOG } from "./kitcatalog.js";

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const chordDeg = (c) => (c && typeof c === "object" ? c.d : c) | 0;
/** How freely a song's players bend: some hardly do. */
const FEELS = [0.6, 0.8, 1, 1, 1.2, 1.4];

export function expressNotes(song, stream) {
  const feel = pick(stream("moves"), FEELS);
  for (const [role, write] of [["bass", expressBass], ["lead", expressLead], ["pluck", expressPluck], ["texture", expressTexture], ["keys", expressKeys]]) {
    const t = song.tracks[role], sound = soundOf(t);
    if (t.level > 0 && bendReach(role, sound, song.inTune)) write(stream(`moves-${role}`), song, t, sound, feel);
  }
  if (song.pad && bendReach("pad", soundOf(song.pad))) expressPad(stream("moves-pad"), song, feel);
}

const soundOf = (t) => (t.sample ? sampled(t.sample) : t.kit?.preset || "");
const familyOf = (role, sound) => KIT_CATALOG[role].find((e) => e[0] === sound)?.[1] ?? "";
/** A pattern with every bar and note its own, `bars` long, so a move can be written on one of them. */
const ownNotes = (pattern, bars = pattern.length) => Array.from({ length: bars }, (_, b) => pattern[b % pattern.length].map((e) => (e ? { ...e } : null)));
const chorusOf = (song) => song.sections?.chorus?.progression || song.progression;

/**
 * A line's notes in order: {b, s, e, x: scale steps from the key's home note,
 * gap: 16ths to the next note, rest: 16ths of silence before it, by: scale steps
 * from the note before}. The pattern goes round, so the first follows the last.
 */
function lineOf(pattern, progression, free) {
  const out = [], long = 16 * pattern.length;
  pattern.forEach((bar, b) => bar.forEach((e, s) => { if (e) out.push({ b, s, e, x: (free ? 0 : chordDeg(progression[b % progression.length])) + e.d + 7 * (e.o || 0), gap: 0, rest: 0, by: 0 }); }));
  out.forEach((n, i) => {
    const was = out[(i + out.length - 1) % out.length], next = out[(i + 1) % out.length];
    n.gap = ((next.b - n.b) * 16 + next.s - n.s + long) % long || long;
    n.rest = (((n.b - was.b) * 16 + n.s - was.s + long) % long || long) - was.e.g;
    n.by = n.x - was.x;
  });
  return out;
}

/** Which of `weights` the next number of `r` lands on. */
function weighted(r, weights) {
  let x = r() * weights.reduce((a, b) => a + b, 0), i = 0;
  while (i < weights.length - 1 && x >= weights[i]) x -= weights[i++];
  return i;
}
const moves = (e) => !!(e.slide || e.bend || e.vib);
const canSlide = (n, most) => n.by !== 0 && Math.abs(n.by) <= most && n.rest <= 3 && n.e.g >= 2;

// ---------- the bass

/** How each bass likes to end a phrase: odds of a bend up and back, and of a fall; how far it falls; whether it swoops an octave into a bigger section. */
const BASS_WAYS = {
  string: { bend: 0.4, fall: 0.55, down: 3, swoop: true },
  synth: { bend: 0.6, fall: 0.35, down: 4, swoop: true },
  soft: { bend: 0.55, fall: 0.35, down: 2, swoop: true },
  wind: { bend: 0.3, fall: 0.55, down: 1, swoop: false },
};
const BASS_WAY = {
  Rubber: "string", Pluck: "string", "sample:contrabass": "string", "sample:contrabass_pizz": "string",
  Engine: "synth", Reed: "synth", Octave: "synth", Tar: "synth", SynthKit: "synth", "sample:tuba": "wind", "sample:bassoon": "wind",
};

/** The highest note a bass line is written on (G3, as in compose.js). */
const BASS_TOP = 55;

function expressBass(r, song, t, sound, feel) {
  const way = BASS_WAYS[BASS_WAY[sound] ?? BASS_WAY[familyOf("bass", sound)] ?? "soft"];
  const write = song.family === "ambient" ? slowBass : song.family === "journey" ? rolledMoves : riffMoves;
  // Where each note is heard on this sound, and the room it has to move: a bass bends only where it's still heard as a pitch.
  const range = soundRange("bass", sound), low = bendFloor(range), sec = 15 / song.bpm;
  const lined = (pattern, progression) => {
    const { up } = placeLine(partLine("bass", t, pattern, progression, song.key, 2, sec), range), line = lineOf(pattern, progression, false);
    for (const n of line) {
      const chord = progression[n.b % progression.length], octave = 2 + (n.e.o || 0), tone = (x) => chordTone(song.key, chord, n.e.d + x, octave), own = tone(0);
      n.at = noteInRange(range, own + 12 * up, n.e.g * 0.95 * sec);
      n.fits = (x) => { const m = n.at + tone(x) - own; return n.at >= low && m >= low && m <= range.high; }; // x scale steps from it (`at` alone moves when a phrase end lifts it an octave)
      n.lifts = own + 12 <= BASS_TOP && n.at + 12 >= low && n.at + 14 <= range.high; // an octave up, with room to bend
    }
    line.forEach((n, i) => { n.joins = n.at >= low && line[(i + line.length - 1) % line.length].at >= low; });
    return line;
  };
  t.pattern = write(r, ownNotes(t.pattern), lined, song.progression, way, feel, false);
  if (t.patternB) t.patternB = write(r, ownNotes(t.patternB), lined, chorusOf(song), way, feel, true);
}

/**
 * Songs and grooves. First the riff's own move: one place in its two bars (two
 * in a chorus, or when the song is played freely) that slides in from the note
 * before each time it comes round, or, where the line is too low for that,
 * scoops up from the step below every other time. Then the phrase ends, bars 4 and 8: a note
 * there is held longer if there's room, and bends or falls. Then the first
 * beats after them.
 */
function riffMoves(r, pattern, lined, progression, way, feel, chorus) {
  const line = lined(pattern, progression), most = way.swoop ? 7 : 3;
  let places = [];
  for (let p = 0; p < 32; p++) {
    const here = line.filter((n) => (n.b % 2) * 16 + n.s === p), slides = here.filter((n) => n.joins && canSlide(n, most)), scoops = here.filter((n) => n.e.g >= 2 && n.fits(-1));
    if (here.length < 3) continue;
    if (slides.length < 2) {
      if (scoops.some((n) => n.b % 4 >= 2)) places.push({ slides: [], scoops, w: p % 16 === 0 ? 0.5 : p % 8 === 0 ? 1 : 0.6 });
      continue;
    }
    const far = slides.reduce((a, n) => a + Math.abs(n.by), 0) / slides.length, long = slides.reduce((a, n) => a + n.e.g, 0) / slides.length;
    places.push({ slides, scoops: [], w: (p % 8 === 0 ? 2 : p % 4 === 0 ? 1.5 : 1) * (far >= 2.5 ? 2 : 1) * (long >= 3 ? 1.5 : 1) });
  }
  for (let n = chorus || feel > 1 ? 2 : 1; n > 0 && places.length; n--) {
    const [at] = places.splice(weighted(r, places.map((x) => x.w)), 1);
    for (const n of at.scoops) if (n.b % 4 >= 2) n.e.bend = [[0, -1], [1, 0]];
    if (at.scoops.length) places = places.filter((x) => !x.scoops.length); // (one such place is enough)
    for (const { e } of at.slides) e.slide = e.g >= 4 && r() < 0.5 ? 1.5 : 1;
  }
  for (const end of chorus && feel > 0.7 ? [1, 3, 5, 7] : [3, 7]) {
    if (end % 4 === 1 && r() < 0.5) continue; // (a chorus's shorter phrases too, half the time)
    // The phrase's longest note, or the one with the most room after it.
    const near = line.filter((n) => (n.b === end || (n.b === end - 1 && n.s >= 8)) && !(n.b === end && n.s >= 13));
    if (!near.length || r() >= Math.min(1, 0.85 * feel)) continue;
    const high = near.filter((x) => x.fits(1)), n = (high.length ? high : near).reduce((a, x) => (Math.min(8, x.gap) > Math.min(8, a.gap) ? x : a));
    if (n.gap < 4) {
      // A busy line leaves out a passing note to make the room.
      const k = line.indexOf(n) + 1, next = line[k];
      if (!next || next.b !== n.b || next.s % 4 === 0 || next.s >= 13 || moves(next.e) || n.gap + next.gap > 8) continue;
      pattern[next.b][next.s] = null;
      line.splice(k, 1);
      n.gap += next.gap;
      if (line[k]) line[k].by = line[k].x - n.x;
    }
    const room = Math.min(8, n.gap);
    // Too low to bend: the note jumps up an octave there instead, if it isn't the bar's first.
    if (!n.fits(1)) {
      if (n.s === 0 || !n.lifts) continue;
      n.e.o = (n.e.o || 0) + 1;
      n.at += 12;
    }
    n.e.g = Math.max(n.e.g, room);
    endPhrase(r, n, way, chorus);
  }
  for (const n of line) if (n.s === 0 && n.b % 4 === 0 && !moves(n.e) && n.joins && canSlide(n, most) && r() < 0.6 * feel) n.e.slide = 1;
  // The long first notes, if the line has hardly moved: a scoop from the step below.
  const plain = line.filter((n) => !moves(n.e) && n.s % 8 === 0 && n.e.g >= 3 && n.b % 4 === 2 && n.fits(-1));
  if (line.filter((n) => moves(n.e)).length < 3) for (const n of plain) n.e.bend = [[0, -1], [1, 0]];
  if (way.swoop) swoop(line);
  return pattern;
}

/** The end of a phrase: the note goes up a step (further, for a synth in a chorus) and comes back, or falls away. One with no room to fall goes up. */
function endPhrase(r, { e, fits }, way, chorus) {
  const roll = r(), far = r();
  if (roll >= way.bend + way.fall) return;
  const down = [chorus && far < 0.4 && way.down >= 3 ? 7 : way.down, way.down, 2, 1].find((x) => fits(-x)) || 0;
  if ((roll < way.bend || !down) && e.g >= 4) {
    const up = chorus && way.down >= 4 && far < 0.4 && fits(4) ? 4 : far < 0.75 || !fits(2) ? 1 : 2;
    if (e.slide) e.slide = 1;
    e.bend = [[1, 0], [2, up], [e.g - 1.5, up], [e.g - 0.5, 0]];
    if (e.g < 5) e.bend.splice(1, 2, [2.5, up]);
  } else if (down) {
    if (e.slide) e.slide = 1;
    e.bend = [[Math.max(1, e.g - 2), 0], [e.g, -down]];
  }
}

/** The last note before a bigger section goes up an octave as it sounds (`turn`; the players know when), or down one or up a fifth if there's no room. */
function swoop(line) {
  const n = line.at(-1), to = [7, -7, 4].find((x) => n.fits(x));
  if (n.b < 7 || n.e.g < 2 || !to) return;
  n.e.turn = [[Math.max(0, n.e.g - 3), 0], [n.e.g, to]];
}

/** Journeys: the sequence runs in short notes, so only one place in it slides, every other bar or every fourth: the last of them, or an earlier one where only that is high enough. Where nothing can slide, a high note scoops up from the step below. */
function rolledMoves(r, pattern, lined, progression, way, feel, chorus) {
  const line = lined(pattern, progression), every = chorus && feel > 0.7 ? 2 : 4;
  for (let at = every - 1; at >= 0; at--) {
    const spots = line.filter((n) => n.b % every === at && n.joins && n.by !== 0 && Math.abs(n.by) <= (way.swoop ? 7 : 3) && n.rest <= 3);
    if (!spots.length) continue;
    const { s } = spots[weighted(r, spots.map((n) => Math.abs(n.by) * (n.s >= 8 ? 2 : 1)))];
    for (const n of line) if (n.b % every === at && n.s === s && n.joins && n.by !== 0) n.e.slide = Math.min(1, n.e.g * 0.75);
    return pattern;
  }
  const high = line.filter((n) => n.fits(-1));
  if (high.length) {
    const { b, s } = high[Math.floor(r() * high.length)];
    for (const n of high) if (n.b % every === b % every && n.s === s) n.e.bend = [[0, -1], [Math.min(1, n.e.g * 0.75), 0]];
  }
  return pattern;
}

/** Ambient: held notes that arrive slowly from the one before, or from the step below where that one was too low, and a little vibrato. */
function slowBass(r, pattern, lined, progression, way, feel) {
  for (const n of lined(pattern, progression)) {
    if (n.e.g < 4) continue;
    if (n.joins && n.by !== 0 && Math.abs(n.by) <= (way.swoop ? 5 : 3) && n.rest <= 3 && r() < 0.45 * feel) n.e.slide = pick(r, [2, 3]);
    else if (!n.joins && n.fits(-1) && r() < 0.45 * feel) n.e.bend = [[0, -1], [2, 0]];
    else if (n.fits(0) && r() < 0.2 * feel) n.e.vib = 0.12;
  }
  return pattern;
}

// ---------- the lead

/** Synths that already have vibrato of their own: Prism's leads. The recorded players have theirs too. */
const OWN_VIBRATO = ["Flute", "Reed Lead", "Ribbon Lead", "Song Lead", "SynthKit"];

function expressLead(r, song, t, sound, feel) {
  const wind = sound.startsWith("sample:"), slow = song.family === "ambient" ? 2 : 1, still = !wind && !OWN_VIBRATO.includes(familyOf("lead", sound));
  const write = (pattern, progression, much) => {
    const line = lineOf(pattern, progression, !!t.free), top = Math.max(...line.map((n) => n.x));
    let left = Math.min(Math.round(much * feel), Math.max(1, Math.floor(line.length * 0.2)));
    const taken = new Set();
    while (left-- > 0) {
      const spots = line.map((n, i) => {
        if (taken.has(i) || taken.has(i - 1) || taken.has(i + 1) || n.e.g < 2) return 0;
        return (n.s % 8 === 0 ? 2 : n.s % 4 === 0 ? 1.5 : 1) * (n.e.g >= 4 ? 2 : 1) * (n.x === top ? 1.5 : 1) * (n.gap - n.e.g >= 2 ? 1.5 : 1);
      });
      if (!spots.some(Boolean)) break;
      const i = weighted(r, spots);
      taken.add(i);
      leadMove(r, line[i], { wind, slow, still, sec: 15 / song.bpm });
    }
    return pattern;
  };
  const ambient = song.family === "ambient";
  t.pattern = write(ownNotes(t.pattern), song.progression, ambient ? 2 : 2.5);
  const before = t.patternB;
  if (!before) return;
  t.patternB = write(ownNotes(before), chorusOf(song), 4);
  if (!t.patternLast) return;
  // The last chorus does what the others do where its notes are the same, and its own on the rest.
  const last = ownNotes(t.patternLast), fresh = [];
  last.forEach((bar, b) => bar.forEach((e, s) => {
    const same = e && before[b]?.[s];
    if (same && same.d === e.d && same.g === e.g) bar[s] = { ...t.patternB[b][s], v: e.v };
    else if (e && e.g >= 4) fresh.push([b, s]);
  }));
  for (const n of lineOf(last, chorusOf(song), false)) if (fresh.some(([b, s]) => b === n.b && s === n.s) && r() < 0.6 * feel) leadMove(r, n, { wind, slow, still, sec: 15 / song.bpm });
  t.patternLast = last;
}

/** One note of a tune: slides in from the note before, scoops up from the step below, bends up a step and back, falls away at the end of a phrase, or shakes slowly. */
function leadMove(r, n, { wind, slow, still, sec }) {
  const { e } = n, ends = n.gap - e.g >= 2;
  const odds = [
    n.by !== 0 && Math.abs(n.by) <= (wind ? 2 : 4) && n.rest <= 1 ? (wind ? 1 : 2) : 0,
    wind ? 3 : 2,
    e.g >= 5 && !wind ? 1.5 : 0,
    ends && e.g >= 3 ? 2 : 0,
    still && e.g * sec >= 0.9 ? 1.5 : 0,
  ];
  const len = Math.min(e.g / 2, (wind ? 0.75 : 1) * slow);
  switch (weighted(r, odds)) {
    case 0: e.slide = len; break;
    case 1: e.bend = [[0, -1], [len, 0]]; break;
    case 2: e.bend = [[1, 0], [1 + slow, 1], [2 + slow, 1], [Math.min(e.g, 2 + 2 * slow), 0]]; break;
    case 3: e.bend = [[e.g - 1.5, 0], [e.g, wind ? -1 : -2]]; break;
    default: e.vib = 0.18;
  }
}

// ---------- the pluck

/** Plucked strings: a string pulled up into its note, or pressed up a step after it and let go, where it has time to ring. */
function expressPluck(r, song, t, sound, feel) {
  const journey = song.family === "journey";
  const write = (pattern, progression, much) => {
    const line = lineOf(pattern, progression, !!t.free);
    for (let left = Math.round(much * feel); left > 0; left--) {
      const spots = line.map((n) => (moves(n.e) || n.gap < 2 ? 0 : (n.gap >= 4 ? 3 : 1) * (n.s % 4 === 0 ? 1.5 : 1)));
      if (!spots.some(Boolean)) break;
      const n = line[weighted(r, spots)];
      n.e.bend = n.gap >= 4 && r() < 0.45 ? [[1, 0], [1.75, 1], [2.75, 1], [3.5, 0]] : [[0, -1], [1, 0]];
    }
    return pattern;
  };
  t.pattern = write(ownNotes(t.pattern), song.progression, journey ? 1 : 1.5);
  if (t.patternB) t.patternB = write(ownNotes(t.patternB), chorusOf(song), journey ? 1 : 2.5);
}

// ---------- held sounds: one note at a time

/** The texture is one long line: it slides to a new note, or drifts up a step and back, once in eight bars or twice. */
function expressTexture(r, song, t, sound, feel) {
  const write = (pattern, progression, much) => {
    const line = lineOf(pattern, progression, !!t.free);
    for (const n of line) if (n.by !== 0 && Math.abs(n.by) <= 7 && n.rest <= 0 && n.e.g >= 6 && n.s === 8 && r() < 0.35 * feel) n.e.slide = 2;
    const long = line.filter((n) => n.e.g >= 12 && !moves(n.e));
    for (let left = much; left > 0 && long.length; left--) {
      const [n] = long.splice(Math.floor(r() * long.length), 1);
      if (r() < 0.7 * feel) n.e.bend = [[6, 0], [8, 1], [12, 1], [15, 0]];
    }
    return pattern;
  };
  t.pattern = write(ownNotes(t.pattern, t.free ? t.pattern.length : 8), song.progression, 1);
  if (t.patternB) t.patternB = write(ownNotes(t.patternB, 8), chorusOf(song), 2);
}

/**
 * The keys: in a bar or two of eight, a held chord comes in with one note a step
 * high that then resolves, or lets one note slide into the next chord. Short
 * chords just lean into their third.
 */
function expressKeys(r, song, t, sound, feel) {
  const slow = song.family === "ambient" ? 2 : 1;
  const write = (pattern, progression, much) => {
    const hits = [];
    pattern.forEach((bar, b) => bar.forEach((e, s) => { if (e && e.g >= 2) hits.push({ b, s, e }); }));
    for (let left = Math.round(much * feel); left > 0 && hits.length; left--) {
      const [{ b, s, e }] = hits.splice(Math.floor(r() * hits.length), 1), roll = r();
      const on = progression[b % progression.length], next = progression[(b + 1) % progression.length];
      if (s + e.g >= 15 && e.g >= 4 && roll < 0.5 && JSON.stringify(on) !== JSON.stringify(next)) e.to = 2 * slow;
      else {
        e.tone = roll < 0.7 ? 1 : 0;
        e.bend = e.g >= 6 ? [[0, 1], [2 * slow, 1], [3.5 * slow, 0]] : [[0, -1], [0.75, 0]];
      }
    }
    return pattern;
  };
  t.pattern = write(ownNotes(t.pattern, 8), song.progression, 1.5);
  if (t.patternB) t.patternB = write(ownNotes(t.patternB, 8), chorusOf(song), 2.5);
}

/** The pad: two or three bars in eight, one note glides into the next chord before it comes; or, where the chord stays, drifts up a step and back. */
function expressPad(r, song, feel) {
  const { progression } = song, bars = Array(8).fill(null), open = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let left = Math.round(1.7 * feel); left > 0; left--) {
    const [b] = open.splice(Math.floor(r() * open.length), 1), on = progression[b % progression.length], next = progression[(b + 1) % progression.length];
    if (JSON.stringify(on) !== JSON.stringify(next)) bars[b] = { to: pick(r, [3, 4, 6]) };
    else bars[b] = { tone: pick(r, [1, 2, 0]), bend: [[2, 0], [6, 1], [11, 1], [15, 0]] };
  }
  song.pad.moves = bars;
}
