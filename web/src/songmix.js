// Each song's own mix, chosen when the song is made and stored in it: which part
// is in front, how much bass, how the drums and bass are compressed, the room, the
// echo, the pumping and the tone. It follows the song's style and its sound set
// (`warmth` in soundsets.js), and comes from its own stream, so a seed's notes and
// sounds don't depend on it. src/mixfx.js plays it (its songFx() explains the
// fields); a song without one plays as songs always did.
//
// The rules to change by ear are MIX_RULES and TARGETS. After changing them, run
// node web/tools/export_songs.mjs and export_mix_fx.mjs, which also give the app
// its copy (songs/gen_tables.json). The code's twin is scripts/beacon/song_mix.gd.

import { SOUND_LEVELS } from "./soundlevels.js";
import { checkMoves } from "./moves.js";
import { checkEq } from "./clarity.js";
import { checkLows } from "./lowend.js";

const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"], TUNED = ["lead", "pluck", "keys", "texture", "pad"];

/**
 * How a song's drums and bass can be compressed, checked against the built-in songs
 * for no added treble. `under` is where the compressor starts, in dB under the part's
 * usual peaks, so it works the same however loud the part is. `mix` under 1 lets the
 * untouched sound through beside it. `drive` is how hard those peaks push the warmth.
 */
export const STYLES = {
  drums: {
    glue: { under: 6, ratio: 2, attack: 25, release: 120, makeup: 1.8, mix: 1, drive: 0 },
    dense: { under: 18, ratio: 6, attack: 3, release: 120, makeup: 9, mix: 0.35, drive: 0 },
  },
  bass: {
    even: { under: 6, ratio: 3, attack: 12, release: 180, makeup: 2.8, mix: 1, drive: 0 },
    firm: { under: 10, ratio: 4, attack: 8, release: 200, makeup: 6.1, mix: 1, drive: 0.6 },
    warm: { under: 6, ratio: 3, attack: 12, release: 180, makeup: 0, mix: 0, drive: 0.6 },
  },
};

/**
 * Per style: how often a song is bass-heavy; how often it pumps and by how much
 * (dB); its room (seconds); how often it has no echo; and how its drums and bass
 * are compressed (STYLES, "" = not at all).
 */
export const MIX_RULES = {
  song: { heavy: 1 / 8, pump: 0, duck: [0, 0], room: [1.4, 2.6], dry: 1 / 8, drums: "glue", bass: "warm" },
  groove: { heavy: 1 / 3, pump: 2 / 3, duck: [2, 4], room: [0.7, 1.3], dry: 1 / 8, drums: "dense", bass: "firm" },
  journey: { heavy: 1 / 5, pump: 1 / 2, duck: [2, 3], room: [1.8, 3], dry: 0, drums: "dense", bass: "even" },
  ambient: { heavy: 0, pump: 0, duck: [0, 0], room: [4.5, 6.5], dry: 0, drums: "", bass: "warm" },
};
/** A bass-heavy song's bass comes up this much (dB); the whole song then comes down to match the others. */
export const HEAVY_DB = 3;
/** Tone of the whole mix (dB): the low shelf either way, the high shelf only down (parts are already near the never-shrill limit). */
export const TONE = { low: 1.5, high: 2 };

/**
 * How loud each part should be (LUFS, before the master), by style. `front` is the
 * main idea: the lead, or without one the pluck, or the keys. A song's own levels
 * still count for KEEP of their distance from it, so songs aren't all alike, and
 * the main idea stays at least CLEAR dB over every other tuned part. No part is
 * turned up past PEAKS (dB, its usual peaks): a short, sharp pluck sounds quiet by
 * loudness long after its peaks fill the mix. One held back like that isn't the main
 * idea when the song has keys.
 */
export const TARGETS = {
  song: { drums: -22.8, bass: -23.7, front: -25, keys: -28, pluck: -30.5, texture: -35, pad: -33, total: -19.4 },
  groove: { drums: -21.9, bass: -23.7, front: -25, keys: -27.5, pluck: -30, texture: -35, pad: -34.5, total: -18.1 },
  journey: { drums: -21.6, bass: -23.9, front: -25, keys: -27.5, pluck: -29.5, texture: -35, pad: -36.5, total: -18.3 },
  ambient: { drums: -34, bass: -31.5, front: -27.5, keys: -30, pluck: -33, texture: -36, pad: -32, total: -21.5 },
};
export const PEAKS = { drums: -11.5, bass: -11.5, lead: -12, pluck: -14.5, keys: -11.5, texture: -14, pad: -14 };
export const KEEP = 0.3, CLEAR = 2, MAX_TRIM = 12, MAX_OUT = 2;

/**
 * How a part's loudness follows its notes: this many dB for each dB of note energy
 * (velocity squared times length, up to `tail` seconds). Measured over the built-in
 * songs (web/tools/measure_sounds.mjs, which also writes src/soundlevels.js).
 */
export const DENSITY = { drums: 0.57, bass: 0.5, keys: 0.66, lead: 0.5, pluck: 0.6, texture: 0.65, pad: 1 };
const TAIL = { lead: 1 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), round = (v, d) => { const k = 10 ** d; return Math.round(v * k) / k; };
const db = (x) => 10 * Math.log10(Math.max(x, 1e-9)), sq = (p) => (p || []).reduce((a, v) => a + v * v, 0);

/** A pattern's note energy per second. */
function energy(role, p, bpm) {
  const step = 15 / bpm;
  if (role === "drums") return (sq(p.kick) + sq(p.snare) + sq(p.clap)) / (16 * step);
  let e = 0;
  for (const bar of p) for (const s of bar || []) if (s) e += s.v * s.v * Math.min(s.g * step, TAIL[role] || 0.3);
  return e / (p.length * 16 * step);
}

/** A part's note energy over the sections it plays in, in dB. */
export function density(song, role) {
  let e = 0, bars = 0;
  const t = song.tracks[role], a = role === "pad" ? 1 : energy(role, t.pattern, song.bpm), b = t?.patternB ? energy(role, t.patternB, song.bpm) : a;
  for (const f of song.form) {
    const on = role === "pad" ? f.pad ?? 1 : f.layers?.[role] ?? 0;
    if (!(on > 0)) continue;
    e += f.bars * on * on * (f.section === "chorus" ? b : a);
    bars += f.bars;
  }
  return bars ? db(e / bars) : null;
}

const PAD_MOODS = ["Drift", "Glow", "Tide"];
/** The pad's share of the mix (kitplayer.js). */
export const PAD_MIX = 0.379;
/** How much pad a song wants: calm, low-energy songs lean on it (SongMix.pad_level in the app). */
export function padLevel(song) {
  const energy = Number(song.energy ?? 0.5), moodK = PAD_MOODS.includes(song.mood) ? 1 : 0.6;
  // A remixed song may carry its own pad level (Remix's pad slider, src/remix.js).
  return Math.max(0.12, Math.min(0.7, 0.75 - energy * 0.6)) * moodK * PAD_MIX * Number(song.padLevel ?? 1);
}

const finite = (v, lim) => (typeof v === "number" && Number.isFinite(v) ? clamp(v, -lim, lim) : 0);
/** The gain a song's mix gives a part (1 without one). */
export const partGain = (song, role) => 10 ** (finite(song.fx?.parts?.[role]?.trim, 24) / 20);
/** What a part's recorded instrument needs on top, in dB, to be as loud as the synth it stands in for. */
export const sampledTrim = (song, role) => finite(song?.fx?.parts?.[role]?.sampled, 24);

/**
 * How much of a part's own send reaches the shared reverb and echo. The synths
 * have a space of their own already, the recorded instruments don't, and the
 * bass stays dry so the low end stays clear.
 */
export const REVERB_SEND = { synth: 0.25, sampled: 0.6, drums: 0.35, bass: 0 };
export const ECHO_SEND = { synth: 0.5, sampled: 0.6, drums: 0, bass: 0 };

/** About how loud a part plays in a song with a mix (LUFS, before the master), over the sections it's in; null when it never plays. */
export function loudnessOf(song, role) {
  const level = role === "pad" ? padLevel(song) : song.tracks[role].level, d = level > 0 ? density(song, role) : null;
  return d === null ? null : 2 * db(level) + soundOf(role, (role === "pad" ? song.pad || {} : song.tracks[role]).kit?.preset || "")[0] + DENSITY[role] * d + finite(song.fx?.parts?.[role]?.trim, 24);
}

const soundOf = (role, id) => SOUND_LEVELS[role]?.[id] ?? SOUND_LEVELS[role]?.[""];

/**
 * The song's mix (song.fx). `r` is the song's "|mix" stream and `set` its sound set.
 */
export function chooseMix(r, song, set) {
  const rules = MIX_RULES[song.family] || MIX_RULES.song, want = TARGETS[song.family] || TARGETS.song, warm = set.warmth || 0;
  // Every roll is drawn whether it's used or not, so changing one rule leaves the rest of each song's mix alone.
  const roll = Array.from({ length: 9 }, () => r());
  const lean = (x, by = 0.35) => clamp(0.5 + by * warm + (x - 0.5) * 0.7, 0, 1), between = ([lo, hi], t) => lo + (hi - lo) * t;
  const trackOf = (role) => (role === "pad" ? song.pad || {} : song.tracks[role]);
  const heavy = roll[0] < rules.heavy, pumps = roll[1] < rules.pump * (1 - 0.3 * warm);

  // Where each part is now, as the synth plays it.
  const now = {}, peak = {};
  for (const role of PARTS) {
    const level = role === "pad" ? padLevel(song) : song.tracks[role].level, d = level > 0 ? density(song, role) : null;
    if (d === null) continue;
    const [loud, top] = soundOf(role, trackOf(role).kit?.preset || "");
    now[role] = 2 * db(level) + loud + DENSITY[role] * d;
    peak[role] = 2 * db(level) + top;
  }
  const aim = (role, to) => now[role] + Math.min(clamp((1 - KEEP) * (to - now[role]), -MAX_TRIM, MAX_TRIM), PEAKS[role] - peak[role]);
  let front = ["lead", "pluck", "keys", "texture", "pad"].find((role) => role in now);
  if (front === "pluck" && "keys" in now && aim("pluck", want.front) < want.keys) front = "keys";
  const goal = {};
  for (const role of PARTS) if (role in now) goal[role] = aim(role, role === front ? want.front : want[role]);
  for (const role of TUNED) if (role in goal && role !== front) goal[role] = Math.min(goal[role], goal[front] - CLEAR);
  if (heavy && "bass" in goal) goal.bass += HEAVY_DB;

  const parts = {};
  let total = 0;
  for (const role of PARTS) if (role in goal) {
    const t = trackOf(role), synth = soundOf(role, t.kit?.preset || ""), p = { trim: round(goal[role] - now[role], 1) };
    const rec = t.sample ? soundOf(role, `sample:${t.sample}`) : null;
    if (rec) p.sampled = round(synth[0] - rec[0], 1); // the recorded sound, brought to the synth's loudness
    if (role === "drums" || role === "bass") {
      p.peak = synth[1];
      if (rec) p.sampledPeak = rec[1];
    }
    parts[role] = p;
    total += 10 ** (goal[role] / 10);
  }

  const fx = {
    front, bass: heavy && "bass" in goal ? "heavy" : "normal", out: round(clamp(want.total - db(total), -MAX_OUT, MAX_OUT), 1),
    duck: pumps ? round(between(rules.duck, roll[2]), 1) : 0,
    reverb: { time: round(Math.exp(between(rules.room.map(Math.log), lean(roll[3]))), 2), amount: round(0.8 + 0.4 * lean(roll[4]), 2) },
    echo: { amount: roll[5] < rules.dry ? 0 : round(0.8 + 0.4 * lean(roll[6], 0.2), 2) },
    tone: { low: round(TONE.low * (2 * lean(roll[7], 0.2) - 1), 1), high: round(-TONE.high * lean(roll[8]), 1) },
    parts,
  };
  // Tight, dry sets get denser drums; warm, dark ones a warmer bass.
  if ("drums" in goal && rules.drums) fx.drums = { style: rules.drums, amount: round(clamp(0.85 - 0.15 * warm, 0, 1), 2) };
  if ("bass" in goal && rules.bass) fx.bassComp = { style: rules.bass, amount: round(clamp(0.85 + 0.15 * warm, 0, 1), 2) };
  return fx;
}

const some = (x) => x !== null && typeof x === "object" && !Array.isArray(x), number = (v, lo, hi) => v == null || (typeof v === "number" && v >= lo && v <= hi);
/** What's wrong with a song's `fx`, as a list (empty when it's fine). */
export function checkMix(fx) {
  const errs = [], bad = (what) => errs.push(`fx.${what}`);
  if (!some(fx)) return ["fx must be an object"];
  for (const k of ["reverb", "echo", "tone", "drums", "bassComp", "parts"]) if (fx[k] != null && !some(fx[k])) return [`fx.${k} must be an object`];
  if (fx.bass != null && !["normal", "heavy"].includes(fx.bass)) bad("bass must be normal or heavy");
  if (fx.front != null && !PARTS.includes(fx.front)) bad("front must be a part");
  if (!number(fx.out, -12, 6)) bad("out must be -12 to 6 dB");
  if (!number(fx.reverb?.predelay, 0, 100)) bad("reverb.predelay must be 0 to 100 ms");
  for (const k of ["low", "high"]) if (!number(fx.tone?.[k], -6, 3)) bad(`tone.${k} must be -6 to 3 dB`);
  for (const k of ["drums", "bassComp"]) if (fx[k] && (!Object.hasOwn(STYLES[k === "drums" ? "drums" : "bass"], fx[k].style) || !number(fx[k].amount, 0, 1))) bad(`${k} needs a known style and an amount 0-1`);
  for (const [role, p] of Object.entries(fx.parts || {})) {
    if (!PARTS.includes(role) || !some(p)) bad(`parts.${role} isn't a part`);
    else if (checkEq(p.eq, "").length) errs.push(...checkEq(p.eq, `fx.parts.${role}.eq`));
    else if (!number(p.trim, -24, 24) || !number(p.sampled, -24, 24) || !number(p.peak, -40, 40) || !number(p.sampledPeak, -40, 40)) bad(`parts.${role} has a level out of range`);
  }
  errs.push(...checkLows(fx), ...checkMoves(fx.moves, "fx.moves"));
  return errs;
}
