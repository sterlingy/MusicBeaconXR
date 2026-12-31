// Expression on single notes: slides, scoops, bends, falls and slow vibrato.
//
// A song writes them on a note in scale steps (the song format is in song.js:
// `slide`, `bend`, `turn`, `vib`, and `tone` and `to` for one note of a chord).
// mixer.js turns those into semitones for the chord, key and octave the note is
// heard in, so a move always starts and ends on notes of the scale. NoteBends
// here plays them: as the music runs it gives the bend of every moving note,
// every 5 ms, for SynthKit's noteBend. The app's twin is
// scripts/beacon/note_bends.gd (tests/fixtures/mixer.json keeps them equal).

import { KIT_CATALOG } from "./kitcatalog.js";

/**
 * Sounds whose notes stay where they're struck: by family or by name. Bars,
 * bells and the felt piano don't bend.
 */
const STILL = {
  bass: ["River Tar"], // a second tone ten semitones under its note, too low to bend
  keys: ["Felt Keys"],
  pluck: ["Mallet", "Bell", "Thumb", "Shimmer", "Drops", "Marimba", "Temple Bell", "Glass Drops"],
  texture: ["Echo Bell", "FM Bell"],
};
/**
 * Driftwood's strings that sound up to half a semitone flat, which a bend would
 * show up. They stay still too, except in a song whose strings are in tune
 * (song.js `inTune`) on a SynthKit that can tune them.
 */
const FLAT = { pluck: ["Palm", "Muted Pluck", "Hush Koto", "Scale Koto"] };
/** How far a recorded instrument's note may move, in semitones. The ones not listed never do: piano, harp, mallets, drums. */
const SAMPLED_REACH = {
  contrabass: 7, contrabass_pizz: 7, tuba: 4, bassoon: 5, horn: 4, flute: 3, clarinet: 5, oboe: 3, trumpet: 4, trombone: 5, strings: 3, strings_pizz: 4,
};
const SYNTH_REACH = 12;
const named = (lists) => Object.fromEntries(Object.entries(lists).map(([role, names]) => [role, new Set(KIT_CATALOG[role].filter(([name, family]) => names.includes(name) || names.includes(family)).map((e) => e[0]))]));
const still = named(STILL), flat = named(FLAT);

/** The furthest a part's note may move on `sound` (as mixer.js stepEvents' `sounds`), in semitones; 0 = its notes don't bend. `inTune`: its strings are tuned. */
export function bendReach(role, sound, inTune = false) {
  if (role === "drums") return 0;
  if (sound.startsWith("sample:")) return SAMPLED_REACH[sound.slice(7)] ?? 0;
  return still[role]?.has(sound) || (!inTune && flat[role]?.has(sound)) ? 0 : SYNTH_REACH;
}

/** Seconds between a moving note's bends; and how long before the same note is struck again they stop, so none lands on the new note. */
export const BEND_EVERY = 0.005, BEND_CLEAR = 0.006;
/** Slow vibrato: waves a second, how long a note is held before it starts, and how long it takes to grow. */
const VIB_RATE = 4.6, VIB_WAIT = 0.35, VIB_GROW = 0.6;
/** How long a pad note that is still held takes to come back to its own pitch. */
const SETTLE = 0.4;

/** The bend `t` seconds into a line of [seconds, semitones]: eased from each point to the next. */
export function bendAt(pts, t) {
  if (!pts.length || t <= pts[0][0]) return pts.length ? pts[0][1] : 0;
  for (let i = 1; i < pts.length; i++) {
    if (t >= pts[i][0]) continue;
    const [a, from] = pts[i - 1], [b, to] = pts[i], x = (t - a) / (b - a);
    return from + (to - from) * x * x * (3 - 2 * x);
  }
  return pts.at(-1)[1];
}

/** The notes that are moving. Players tell it every note they strike, and take() what to send as the music runs. */
export class NoteBends {
  constructor() { this.live = []; }

  /**
   * A part strikes `notes` at `at` seconds, held for `dur`. `bends` is the
   * event's [{note, pts: [[16ths, semitones], ...]}] and `vib` its vibrato's
   * depth. A note struck again drops what its last one was doing.
   */
  strike(role, notes, at, dur, stepDur, bends, vib = 0) {
    for (const b of this.live) if (b.role === role && (notes.includes(b.note) || role === "pad")) { // (the pad lets go of its whole chord)
      b.until = Math.min(b.until, at - BEND_CLEAR);
      b.over = true;
    }
    this.move(role, at, stepDur, bends);
    if (!vib) return;
    const has = this.live.find((b) => b.role === role && b.note === notes[0] && b.at === at), pts = has?.pts || [];
    const wait = Math.max(VIB_WAIT, pts.length ? pts.at(-1)[0] + 0.1 : 0);
    if (dur < wait + 0.3) return;
    const b = has || { role, note: notes[0], at, pts, k: 0, sent: 0 };
    b.vib = vib;
    b.wait = wait;
    b.until = at + dur;
    if (!has) this.live.push(b);
  }

  /** Moves notes that are already sounding (the pad's): `bends` as for strike(), from `at`. */
  move(role, at, stepDur, bends) {
    for (const { note, pts } of bends || []) {
      const p = pts.map(([s, x]) => [s * stepDur, x]);
      this.live.push({ role, note, at, pts: p, k: 0, sent: 0, until: at + p.at(-1)[0] });
    }
  }

  /** Brings a part's held notes back to their own pitch, for a chord that goes on longer than its move expected. */
  settle(role, at) {
    for (const b of this.live.slice()) {
      if (b.role !== role || b.until > at + 1e-6) continue;
      b.ended = true;
      if (b.sent && !b.over) this.live.push({ role, note: b.note, at, pts: [[0, b.sent], [SETTLE, 0]], k: 0, sent: b.sent, until: at + SETTLE });
    }
    this.live = this.live.filter((b) => !b.ended);
  }

  /** The bends to send before `to` seconds, as [[role, note, semitones, seconds], ...]. */
  take(to) {
    const out = [], until = to - BEND_CLEAR;
    for (const b of this.live) {
      while (!b.done) {
        const last = b.at + b.k * BEND_EVERY >= b.until - 1e-6, t = last ? b.until : b.at + b.k * BEND_EVERY;
        if (t > until || t < b.at) { b.done = t < b.at; break; } // (struck again before it began)
        let x = bendAt(b.pts, t - b.at);
        const v = b.vib ? t - b.at - b.wait : 0;
        if (v > 0) x += b.vib * Math.min(1, v / VIB_GROW) * Math.sin(2 * Math.PI * VIB_RATE * v);
        if (Math.abs(x - b.sent) > 0.002 || (last && x !== b.sent)) {
          out.push([b.role, b.note, x, t]);
          b.sent = x;
        }
        b.k++;
        b.done = last;
      }
    }
    // The pad's stay on the list: settle() may have to bring them back.
    this.live = this.live.filter((b) => !b.done || (b.role === "pad" && b.sent && !b.over));
    return out;
  }

  clear() { this.live = []; }
}
