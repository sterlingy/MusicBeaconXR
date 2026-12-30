// Which written notes each sound can play, and how a part's line is kept
// inside them. A sound's range (SOUND_RANGES in kitcatalog.js, measured by
// web/tools/preset_lab.mjs measureRange) is {short, held, high, up}:
//   short  the lowest note at any length. Many bass sounds play an octave or
//          two under the written note, where a short note is over in two or
//          three waves and is heard as a pop, and a riff as a stutter.
//   held   the lowest for a note that lasts long enough to be heard as a pitch
//   high   the highest before the sound stops working in its part or glares
//   up     dB that keep a line as loud an octave above where the part is
//          written, and two
// The generators choose sounds whose range a song's line fits, and the players
// move a line by octaves to the range of the sound that's loaded. Only the
// bass has ranges so far; a part without one plays as before. The app's twin
// is scripts/beacon/note_ranges.gd.

import { chordTone } from "./song.js";
import { SOUND_RANGES } from "./kitcatalog.js";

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

/** The range of the sound a part plays ("" and unknown names = its base sound), or null when the part has none measured. */
export const soundRange = (role, sound) => SOUND_RANGES[role]?.[sound] ?? SOUND_RANGES[role]?.[""] ?? null;

/** Whether a note this long (seconds) is too low for the range. */
export function tooLow(range, midi, seconds) {
  if (midi >= range.short) return false;
  return midi < range.held || seconds * Math.max(FLOOR_HZ, LOW_HZ * Math.pow(2, (midi - range.short) / 12)) < LOW_WAVES;
}
export const inRange = (range, midi, seconds) => midi <= range.high && !tooLow(range, midi, seconds);

/**
 * Every note a line plays, as [midi, seconds]: `pattern` and `progression` from
 * bars `at` and `chordAt` until both come round together. `stepSec` is a 16th's length.
 */
export function lineNotes(pattern, progression, key, octave, stepSec, at = 0, chordAt = 0) {
  const out = [];
  for (let b = 0; b < pattern.length * progression.length; b++) {
    if (b && b % pattern.length === 0 && b % progression.length === 0) break;
    const chord = progression[(chordAt + b) % progression.length];
    for (const ev of pattern[(at + b) % pattern.length] || []) if (ev) out.push([chordTone(key, chord, ev.d, octave + (ev.o || 0)), ev.g * 0.95 * stepSec]);
  }
  return out;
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
  return lines.map(([pat, prog]) => everyStage(song.tracks.bass, pat).flatMap((p) => lineNotes(p, prog, song.key, 2, 15 / song.bpm)));
}
/** Whether every line (bassLines) fits a bass sound's range without splitting. */
export function linesFit(lines, sound) {
  const range = soundRange("bass", sound);
  return !range || lines.every((l) => placeLine(l, range).out === 0);
}
