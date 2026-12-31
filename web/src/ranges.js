// Which written notes each sound can play, and how a part's line is kept
// inside them. A sound's range (SOUND_RANGES in kitcatalog.js, measured by
// web/tools/preset_lab.mjs) is {short, held, high, up}. The bass's:
//   short  the lowest note at any length. Many bass sounds play an octave or
//          two under the written note, where a short note is over in two or
//          three waves and is heard as a pop, and a riff as a stutter.
//   held   the lowest for a note that lasts long enough to be heard as a pitch
//   high   the highest before the sound stops working in its part or glares
//   up     dB that keep a line as loud an octave above where the part is
//          written, and two
// The other parts' limits don't depend on a note's length (short = held) and
// need no level change (up is 0). A part playing its base sound has none.
// The generators choose sounds whose range a song's lines fit, and the players
// move a line by octaves to the range of the sound that's loaded: a bass line
// always, note by note if it must; another part's only whole, and only if it
// then fits (settle). The app's twin is scripts/beacon/note_ranges.gd.

import { chordTone, voicedChord } from "./song.js";
import { SOUND_RANGES } from "./kitcatalog.js";
import { chordsFor } from "./lastchord.js";

/** At `short`, a sound's lowest strong tone is LOW_HZ (E1) or higher; at `held`, FLOOR_HZ. A tone between them must last LOW_WAVES waves. */
export const LOW_HZ = 41, FLOOR_HZ = 27, LOW_WAVES = 3.5;
/** How a recorded instrument is named among a part's sounds. */
export const sampled = (id) => `sample:${id}`;

// Lowest and highest MIDI note a part may play whatever its sound; notes
// outside fold in by octaves. A bass above G3 stops sounding like a bass, and a
// lead above D6 turns piercing. Parts with measured ranges use those instead.
const ROLE_RANGE = { bass: [28, 55], lead: [52, 86], pluck: [48, 91] };
export function foldIntoRange(role, midi) {
  const r = ROLE_RANGE[role];
  if (!r) return midi;
  while (midi > r[1]) midi -= 12;
  while (midi < r[0]) midi += 12;
  return midi;
}

/** The octave each part's notes count from. */
const ROLE_OCTAVE = { bass: 2, lead: 4, pluck: 4, texture: 3 };
/** A song's octave for a part: older songs (no realOctaves) wrote lead and pluck notes one octave high. */
export const partOctave = (song, role) => ROLE_OCTAVE[role] - (!song.realOctaves && (role === "lead" || role === "pluck") ? 1 : 0);
/** The pad's chords: the octave they're voiced in and how many notes. */
export const PAD_VOICING = [3, 4];

/** The range of the sound a part plays ("" and unknown names = its base sound), or null when it has none measured. */
export const soundRange = (role, sound) => SOUND_RANGES[role]?.[sound] ?? SOUND_RANGES[role]?.[""] ?? null;

/** Whether a note this long (seconds) is too low for the range. */
export function tooLow(range, midi, seconds) {
  if (midi >= range.short) return false;
  return midi < range.held || seconds * Math.max(FLOOR_HZ, LOW_HZ * Math.pow(2, (midi - range.short) / 12)) < LOW_WAVES;
}
/** The lowest note a bass may slide or bend through on a sound with this range: its lowest strong tone stays at about 55 Hz (A1) or above. Lower, a bend is a slow wobble that small speakers lose. */
export const bendFloor = (range) => range.short + 5;
export const inRange = (range, midi, seconds) => midi <= range.high && !tooLow(range, midi, seconds);

/**
 * Every note a line plays, as [midi, seconds]: `pattern` and `progression` from
 * bars `at` and `chordAt` until both come round together. `stepSec` is a 16th's length.
 */
export function lineNotes(pattern, progression, key, octave, stepSec, at = 0, chordAt = 0, free = false) {
  const out = [];
  for (let b = 0; b < pattern.length * progression.length; b++) {
    if (b && b % pattern.length === 0 && b % progression.length === 0) break;
    const chord = progression[(chordAt + b) % progression.length];
    for (const ev of pattern[(at + b) % pattern.length] || []) if (ev) out.push([chordTone(key, chord, free ? homeStep(ev.d, chord) : ev.d, octave + (ev.o || 0)), ev.g * 0.95 * stepSec]);
  }
  return out;
}

/** A free part's note (scale steps from the key's home note) as steps from the chord's root, moved to the nearest note of that chord: a step at most. */
export function homeStep(d, chord) {
  const x = d - (chord && typeof chord === "object" ? chord.d : chord);
  return x + [0, -1, 0, -1, 0, -1, 1][((x % 7) + 7) % 7];
}

/** The changes a part has made `bar` bars into its song (track.evolve), as [[at, d], ...], or null while it plays as written. */
export function changesAt(track, bar) {
  if (!track.evolve) return null;
  const { bars, sets } = track.evolve, n = Math.floor(bar / bars) % (sets.length + 1);
  return n > 0 ? sets[n - 1] : null;
}
/** The scale step such a part plays instead of `d`, in bar `b` of its pattern. */
export const changedStep = (changes, b, step, d) => changes?.find((c) => c[0] === (b % 2) * 16 + step)?.[1] ?? d;
/** A pattern as written and after each set of changes, so a line keeps its octave through all of them. */
export function everyStage(track, pattern) {
  return [null, ...(track.evolve?.sets || [])].map((set) => (set ? pattern.map((bar, b) => bar && bar.map((ev, s) => ev && { ...ev, d: changedStep(set, b, s, ev.d) })) : pattern));
}

/**
 * How many octaves to move a whole line so it sits in the range: the fewest
 * that fit every note, up before down. When none does, the one that leaves the
 * fewest notes outside (noteInRange brings those in): {up, out: notes outside}.
 */
export function placeLine(notes, range) {
  let best = null;
  for (const up of [0, 1, -1, 2, -2, 3, -3]) {
    const out = notes.filter(([m, sec]) => !inRange(range, m + 12 * up, sec)).length;
    if (!best || out < best.out) best = { up, out };
    if (!out) break;
  }
  return best;
}

/** One note of a line that doesn't fit whole, brought into the range by octaves. */
export function noteInRange(range, midi, seconds) {
  while (tooLow(range, midi, seconds)) midi += 12;
  while (midi > range.high && !tooLow(range, midi - 12, seconds)) midi -= 12;
  return midi;
}

/** dB that keep a line as loud as it would be where its part is written, from how far its notes sit above that on average. */
export function lineTrim(notes, up, range) {
  if (!notes.length) return 0;
  let was = 0, now = 0;
  for (const [m, sec] of notes) { was += foldIntoRange("bass", m); now += noteInRange(range, m + 12 * up, sec); }
  const level = (x) => { const o = Math.max(0, Math.min(2, (x - LEVEL_FROM) / 12)); return o < 1 ? o * range.up[0] : range.up[0] + (o - 1) * (range.up[1] - range.up[0]); };
  return Math.round((level(now / notes.length) - level(was / notes.length)) * 100) / 100;
}
/** The average note of the riff `up` is measured on (preset_lab.mjs riffLoudness). */
const LEVEL_FROM = 38.5;

/**
 * The bass lines a song's sound has to fit, as lineNotes(): the verse loop, and
 * each section of its form where the bass is heard. Not the outro: it fades out
 * on the chorus's riff over the verse's chords, and a stray note there comes
 * into range by itself (noteInRange).
 */
export function bassLines(song) {
  const { pattern, patternB } = song.tracks.bass, lines = [[pattern, song.progression]];
  for (const type of new Set((song.form || []).filter((f) => f.section !== "outro" && (f.layers?.bass ?? 1) > 0).map((f) => f.section))) {
    const s = song.sections?.[type] || {}, material = s.material || (type === "chorus" ? "B" : "A");
    lines.push([material === "B" && patternB ? patternB : pattern, s.progression || song.progression]);
  }
  for (const f of endings(song, "bass")) {
    const s = song.sections?.[f.section] || {}, material = s.material || (f.section === "chorus" ? "B" : "A");
    lines.push([material === "B" && patternB ? patternB : pattern, chordsFor(f, s.progression || song.progression)]);
  }
  return lines.map(([pat, prog]) => everyStage(song.tracks.bass, pat).flatMap((p) => lineNotes(p, prog, song.key, 2, 15 / song.bpm)));
}
/** The form entries a part plays in that end on a chord of their own (`last`), which its line has to fit too. The pad follows the chords even while it rests (another song's pad may be playing). */
const endings = (song, role) => (song.form || []).filter((f) => f.last != null && f.section !== "outro" && (role === "pad" || (f.layers?.[role] ?? 1) > 0));
/** The notes a lead, pluck or texture line plays (lineNotes), each where it's heard before the line is placed; the bass's as written. */
export function partLine(role, track, pattern, progression, key, octave, stepSec, at = 0, chordAt = 0) {
  const line = everyStage(track, pattern).flatMap((p) => lineNotes(p, progression, key, octave, stepSec, at, chordAt, !!track.free));
  return role === "bass" ? line : line.map(([m, sec]) => [foldIntoRange(role, m), sec]);
}
/** Every note of a progression's chords as they're voiced (song.js voicedChord), as lineNotes(). */
export const chordLine = (key, progression, octave, size) => progression.flatMap((_, i) => voicedChord(key, progression, i, octave, size).map((m) => [m, 1]));

/**
 * The lines a song's sound has to fit, for any part: the verse loop the app
 * plays, and each section of the form where the part is heard (not the outro,
 * as bassLines). The keys' and the pad's are the notes of their chords.
 */
export function partLines(song, role) {
  if (role === "bass") return bassLines(song);
  const heard = [...new Set((song.form || []).filter((f) => f.section !== "outro" && ((role === "pad" ? f.pad : f.layers?.[role]) ?? 1) > 0).map((f) => f.section))], own = (type) => song.sections?.[type]?.progression || song.progression;
  const t = song.tracks[role];
  if (role === "pad" || role === "keys") {
    const [octave, size] = role === "pad" ? PAD_VOICING : [Math.round(t.params?.octave ?? 4), Math.round(t.params?.voicing ?? 3)];
    return [...new Set([song.progression, ...heard.map(own), ...endings(song, role).map((f) => chordsFor(f, own(f.section)))])].map((p) => chordLine(song.key, p, octave, size));
  }
  const lines = [[t.pattern, song.progression, 0]];
  for (const type of heard) {
    const B = (song.sections?.[type]?.material || (type === "chorus" ? "B" : "A")) === "B" && t.patternB && !t.free;
    lines.push([B ? t.patternB : t.pattern, own(type), 0]);
    if (type === "chorus" && song.form.filter((f) => f.section === type).length > 1) lines.push([(B && t.patternLast) || lines.at(-1)[0], own(type), role === "lead" && (t.lift ?? 1) ? 1 : 0]);
  }
  for (const f of endings(song, role)) {
    const B = (song.sections?.[f.section]?.material || (f.section === "chorus" ? "B" : "A")) === "B" && t.patternB && !t.free;
    lines.push([B ? t.patternB : t.pattern, chordsFor(f, own(f.section)), 0]);
  }
  return lines.map(([pattern, progression, lift]) => {
    // A free part's loop can meet the chords from any bar of either.
    const turns = t.free ? gcd(pattern.length, progression.length) : 1;
    return Array.from({ length: turns }, (_, at) => partLine(role, t, pattern, progression, song.key, partOctave(song, role) + lift, 15 / song.bpm, at)).flat();
  });
}
export const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/**
 * The octaves a part's line may move by, nearest first. Tunes and chords only
 * go up: a lead an octave down is in among the chords, and a chord down there
 * is mud. The drums have no line, and the bass has its own rule (placeLine).
 */
const MOVES = { keys: [0, 1], lead: [0, 1], pad: [0, 1], pluck: [0, 1, -1], texture: [0, 1, -1] };
/** Where a part's line goes on a sound, as placeLine(). One that fits nowhere whole stays as it's written, so its tune keeps its shape. */
export function settle(role, notes, range) {
  if (role === "bass") return placeLine(notes, range);
  const outside = (up) => notes.filter(([m, sec]) => !inRange(range, m + 12 * up, sec)).length, up = MOVES[role].find((u) => !outside(u));
  return up === undefined ? { up: 0, out: outside(0) } : { up, out: 0 };
}
/** Whether every line of a part (partLines) fits a sound's range whole. */
export function linesFit(role, lines, sound) {
  const range = soundRange(role, sound);
  return !range || lines.every((l) => settle(role, l, range).out === 0);
}
