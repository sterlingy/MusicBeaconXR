// SynthKit-native song sounds: the presets a song's parts choose from, and how
// a song's small "tune" offsets move the loaded preset. Songs store
// `track.kit = {preset, tune: {bright, space, grit, width}}` (and `song.pad.kit`);
// the players load that SynthKit preset and apply kitParams() on top. Songs
// without a kit (planted or shared before kits) play the part's base preset
// through parammap.js as before. The app's twin is scripts/beacon/kit_sounds.gd
// (tests/kit_sound_check.gd keeps them identical).
//
// What there is to choose from is src/kitcatalog.js (written by
// web/tools/design_presets.mjs): SynthKit factory presets that suit beacon
// music, and presets designed from the reference songs
// (data/beacon_presets.json), grouped in families of one kind of sound. Every
// one stays under the parts' "never shrill" limits (web/tests/kit.test.mjs),
// and the tune can darken a part more than it can brighten it.

import { KIT_CATALOG } from "./kitcatalog.js";
import { partLines, linesFit, sampled } from "./ranges.js";
import { inSet, holds } from "./soundsets.js";

/** The synth each part plays unless its preset says otherwise (as kitplayer.js INSTRUMENT). */
export const KIT_INSTRUMENT = { drums: "Pulsar", bass: "Undertow", keys: "Prism", lead: "Prism", pluck: "Driftwood", texture: "Tangle", pad: "Prism" };
export const KIT_PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
/** [preset name, energy it suits] per part. */
export const KIT_SOUNDS = Object.fromEntries(KIT_PARTS.map((p) => [p, KIT_CATALOG[p].map(([name, , energy]) => [name, energy])]));
/** Each part's families, in catalog order: [{family, sounds: [[name, energy]]}]. */
export const KIT_FAMILIES = Object.fromEntries(KIT_PARTS.map((p) => {
  const fams = [];
  for (const [name, family, energy] of KIT_CATALOG[p]) {
    let f = fams.find((x) => x.family === family);
    if (!f) fams.push((f = { family, sounds: [] }));
    f.sounds.push([name, energy]);
  }
  return [p, fams];
}));
/** preset name -> its synth, for the presets that don't play on their part's usual one. */
export const OTHER_SYNTH = Object.fromEntries(KIT_PARTS.flatMap((p) => KIT_CATALOG[p].filter((e) => e[5] && e[5] !== KIT_INSTRUMENT[p]).map((e) => [e[0], e[5]])));
/** The synth a part plays `preset` on ("" = its base preset). */
export const kitInstrument = (role, preset) => OTHER_SYNTH[preset] ?? KIT_INSTRUMENT[role];
/** Families added after the first set, per part: Remix lists them last, so saved Swap choices keep their places. */
export const LATER_FAMILIES = Object.fromEntries(KIT_PARTS.map((p) => [p, [...new Set(KIT_CATALOG[p].filter((e) => e[6]).map((e) => e[1]))]]));
/** Presets that live in data/beacon_presets.json (the rest are SynthKit's factory presets). */
export const BEACON_PRESETS = new Set(KIT_PARTS.flatMap((p) => KIT_CATALOG[p].filter((e) => e[4] === "beacon").map((e) => e[0])));
export const TUNES = ["bright", "space", "grit", "width"];
/** A drum kit's tune may also set its kick (src/lowend.js): the pitch it settles on (Hz), and how long it rings against the preset's. */
export const KICK_TUNES = { kick: [24, 96], ring: [0.25, 1] };
/** How far a song's tune can go (-TUNE_MAX..TUNE_MAX); Remix can push it to -1..1. */
export const TUNE_MAX = 0.4;

/**
 * Level trims (dB) that put each preset at its part's base preset's loudness,
 * so a song's part levels (song.js MIX) hold whichever preset it plays.
 * Measured on SynthKit's engine by web/tools/design_presets.mjs.
 */
export const KIT_TRIM = Object.fromEntries(KIT_PARTS.flatMap((p) => KIT_CATALOG[p].filter((e) => e[3]).map((e) => [e[0], e[3]])));

/** The trim for a part's preset (0 for unknown presets). */
export function kitTrim(preset) {
  return KIT_TRIM[preset] ?? 0;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r4 = (v) => Math.round(v * 10000) / 10000;
/** Octaves to move a cutoff: up to half an octave brighter, a whole octave darker. */
const oct = (t) => (t > 0 ? t * 0.5 : t);

/**
 * The SynthKit settings a tune puts on a preset: `base(id)` is the loaded
 * preset's value of a parameter (the synth's getParam after applyPreset).
 * `bright` multiplies the cutoffs too (a song section's brightness; 1 in the
 * app, which doesn't shape brightness by section). Returns {id: value}.
 */
export function kitParams(instrument, base, tune = {}, bright = 1) {
  const t = (k) => clamp(Number(tune[k]) || 0, -1, 1);
  const out = {};
  const add = (id, v, lo, hi) => { out[id] = r4(clamp(v, lo, hi)); };
  if (instrument === "Prism") {
    // Brighter stops at 3 kHz (or the preset's own cutoff, if that's higher): Prism's filter envelope opens it further.
    add("f1.cutoff", base("f1.cutoff") * Math.pow(2, oct(t("bright"))) * bright, 60, Math.max(3000, base("f1.cutoff")));
    add("f1.resonance", base("f1.resonance") + t("grit") * 1.5, 0, Math.max(3, base("f1.resonance")));
    add("send.space", base("send.space") + t("space") * 2, 0, 9);
    if (base("send.echo") > 0) add("send.echo", base("send.echo") + t("space") * 1.5, 0, 8);
    add("fx1.amount", base("fx1.amount") + t("width") * 2, 0, 10);
  } else if (instrument === "Undertow") {
    add("filter.cutoff", base("filter.cutoff") * Math.pow(2, oct(t("bright"))) * bright, 40, 6000);
    add("filter.emphasis", base("filter.emphasis") + t("grit") * 2, 0, Math.max(8, base("filter.emphasis")));
  } else if (instrument === "Pulsar") {
    add("chat.tone", base("chat.tone") + t("bright") * 1.5, 0, 9);
    add("ohat.tone", base("ohat.tone") + t("bright") * 1.5, 0, 9);
    add("master.drive", base("master.drive") + t("grit") * 2, 0, Math.max(6, base("master.drive")));
    // Always sent, so a kick that another song tuned goes back to the preset's own.
    const of = (k, own) => (typeof tune[k] === "number" ? clamp(tune[k], ...KICK_TUNES[k]) : own);
    add("kick.tune", tune.kick != null ? 12 * Math.log2(of("kick", 48) / 48) : base("kick.tune"), -12, 12);
    add("kick.decay", base("kick.decay") + 2.5 * Math.log2(of("ring", 1)), 0, 10);
  } else if (instrument === "Driftwood") {
    add("model.brightness", (base("model.brightness") + t("bright") * 1.5) * Math.sqrt(bright), 0, 9);
    add("reverb.mix", base("reverb.mix") + t("space") * 2, 0, 9);
  } else if (instrument === "Lumen") {
    add("filter.cutoff", base("filter.cutoff") * Math.pow(2, oct(t("bright"))) * bright, 60, Math.max(3000, base("filter.cutoff")));
    add("filter.resonance", base("filter.resonance") + t("grit") * 1.5, 0, Math.max(4, base("filter.resonance")));
    add("reverb.mix", base("reverb.mix") + t("space") * 2, 0, 9);
    add("chorus.mix", base("chorus.mix") + t("width") * 2, 0, 10);
  }
  return out;
}

/** The parameters kitParams reads from the loaded preset, per instrument. */
export const KIT_READS = {
  Prism: ["f1.cutoff", "f1.resonance", "send.space", "send.echo", "fx1.amount"],
  Undertow: ["filter.cutoff", "filter.emphasis"],
  Pulsar: ["chat.tone", "ohat.tone", "master.drive", "kick.tune", "kick.decay"],
  Driftwood: ["model.brightness", "reverb.mix"],
  Lumen: ["filter.cutoff", "filter.resonance", "reverb.mix", "chorus.mix"],
  Tangle: [],
};

/**
 * How busy a line each bass family suits, from 0 (a held note a bar) to 1 (six
 * notes a bar or more): short, quick sounds take busy riffs, thick ones slower
 * lines, and ones that swell or ring the sparse ones. SynthKit's own six vary,
 * so each has its own place. Judged from how the sounds are built.
 */
const BASS_PACE = {
  Pluck: 0.9, Rubber: 0.9, Octave: 0.9, Engine: 0.9, Reed: 0.9, Sub: 0.5, Felt: 0.5, Warmth: 0.5, Tar: 0.5, Dub: 0.2, Breath: 0.2, Swell: 0.2,
  "Riptide Pluck": 0.9, "Acid Tide": 0.9, "Deep Current": 0.6, "Sub Floor": 0.5, "Hollow Reed": 0.4, "Wobble Deep": 0.2,
};

/** The same for the recorded basses: a plucked string takes quick lines, a bowed one held notes. */
const SAMPLED_PACE = { contrabass_pizz: 0.9, tuba: 0.7, bassoon: 0.5, contrabass: 0.2 };

/** How well a sound that suits lines as busy as `centre` suits a song's bass line: 3 at best, never less than 0.5, so any sound can still turn up. */
function suitsLine(song, centre) {
  const { pattern, patternB } = song.tracks.bass, bars = [...pattern, ...(patternB || [])];
  const pace = Math.min(1, bars.reduce((n, b) => n + b.filter(Boolean).length, 0) / bars.length / 6);
  return 0.5 + 2.5 * Math.max(0, 1 - Math.abs(pace - centre) / 0.5);
}
const bassSuits = (song, family, preset) => suitsLine(song, BASS_PACE[preset] ?? BASS_PACE[family] ?? 0.5);
/** The recorded instrument a roll of 0..1 lands on for a part, a bass leaning towards those that suit the song's line; one whose range the part's lines don't fit gives way to one they do, or to the synth (null). */
export function pickSampled(role, roll, song, ids) {
  const suits = ids.map((id) => (role === "bass" ? suitsLine(song, SAMPLED_PACE[id] ?? 0.5) : 1)), lines = role === "drums" ? [] : partLines(song, role), fits = (id) => linesFit(role, lines, sampled(id));
  const id = ids[weighted(roll, suits)];
  if (fits(id)) return id;
  return !ids.some(fits) ? null : ids[weighted(roll, suits.map((s, i) => (fits(ids[i]) ? s : 0)))];
}

/**
 * Families a part leans towards, against 1 for the others: the warm pads are
 * the usual synth pad (the user found many of the older ones harsh), and the
 * others still turn up. The app's twin is KitSounds.FAMILY_LEAN.
 */
export const FAMILY_LEAN = { pad: { "Warm Pad": 9 } };

/**
 * Sounds new songs no longer choose: the user found these pads harsh. They stay
 * in the catalog, so songs that already name one play as they did. The app's
 * twin is KitSounds.RETIRED.
 */
export const RETIRED = { pad: ["Glimmer Choir", "Quay Choir", "Lilac Veil", "Sway Bloom", "Silver Veil", "Rain Strings", "Scale Bloom"] };

/**
 * Sounds a new song plays another of the same family instead of. Amber Hum is a
 * steady tone that is mostly reverb, so on some notes its two sides nearly cancel
 * when both speakers play the same (over 6 dB lost); Slate Hum has less reverb.
 * Songs that already name one play as they did. The app's twin is KitSounds.STAND_INS.
 */
export const STAND_INS = { "Amber Hum": "Slate Hum" };

/** Which of `weights` a roll of 0..1 lands on. */
function weighted(roll, weights) {
  let x = roll * weights.reduce((a, b) => a + b, 0), i = 0;
  while (i < weights.length - 1 && x >= weights[i]) x -= weights[i++];
  return i;
}

/**
 * Chooses a SynthKit sound for each part with its own random stream (`r`), so
 * a song's notes are the same with or without kits, from the song's sound set
 * (src/soundsets.js) if it has one: first a family of sounds
 * that suits the song's energy (each weighted by the square root of how many
 * it has, so a big family doesn't crowd out a small one), then one of its
 * presets that suits it. The pad leans towards the warm family (FAMILY_LEAN), the
 * bass towards sounds that suit its line, and a sound whose range the part's
 * lines don't fit (src/ranges.js) gives way to one they do: from the set at that
 * energy, else at any, else from outside the set (never one that holds like a pad).
 * Ambient songs keep their hats dark, as the generator always has.
 */
export function chooseKits(r, song, pick, range, set = null) {
  const e = Number(song.energy ?? 0.5);
  const tune = () => {
    const out = {};
    for (const k of TUNES) out[k] = Math.round(range(r, -TUNE_MAX, TUNE_MAX) * 100) / 100;
    return out;
  };
  for (const role of KIT_PARTS) {
    const offered = KIT_FAMILIES[role].map((f) => ({ family: f.family, sounds: f.sounds.filter(([n]) => !RETIRED[role]?.includes(n) && (!set || inSet(set, role, f.family, n))) }));
    const near = (list) => list.map((f) => ({ family: f.family, sounds: f.sounds.filter(([, en]) => Math.abs(en - e) <= 0.3) })).filter((f) => f.sounds.length);
    const any = offered.filter((f) => f.sounds.length), close = near(offered), fams = close.length ? close : any;
    const suit = (list) => list.map((f) => f.sounds.map(([n]) => (role === "bass" ? bassSuits(song, f.family, n) : FAMILY_LEAN[role]?.[f.family] ?? 1)));
    const rolls = [r(), r()];
    const draw = (fams, by) => {
      const fi = weighted(rolls[0], fams.map((f, i) => Math.sqrt(f.sounds.length) * by[i].reduce((a, b) => a + b, 0) / f.sounds.length));
      return fams[fi].sounds[weighted(rolls[1], by[fi])][0];
    };
    let preset = draw(fams, suit(fams));
    if (role !== "drums") {
      const lines = partLines(song, role);
      if (!linesFit(role, lines, preset)) {
        for (const list of [fams, any, ...(set ? [near(KIT_FAMILIES[role])] : [])]) {
          const suits = suit(list), fit = list.map((f, i) => f.sounds.map(([n], j) => (linesFit(role, lines, n) && !RETIRED[role]?.includes(n) && !(list !== fams && list !== any && holds(role, n)) ? suits[i][j] : 0)));
          if (!fit.some((f) => f.some(Boolean))) continue;
          preset = draw(list, fit);
          break;
        }
      }
    }
    const kit = { preset: STAND_INS[preset] ?? preset, tune: tune() };
    if (role === "drums" && song.family === "ambient") kit.tune.bright = Math.min(kit.tune.bright, -0.3);
    if (role === "pad") song.pad = { ...(song.pad || {}), kit };
    else if (song.tracks[role]) song.tracks[role].kit = kit;
  }
}

/** A kit is {preset: a name from KIT_SOUNDS[role], tune?: {bright, space, grit, width} in -1..1}. */
export function checkKit(role, kit) {
  if (!kit || typeof kit !== "object") return "kit must be an object";
  if (!KIT_SOUNDS[role]?.some(([n]) => n === kit.preset)) return `unknown ${role} kit preset ${kit.preset}`;
  for (const [k, v] of Object.entries(kit.tune || {})) {
    if (role === "drums" && KICK_TUNES[k]) { if (typeof v !== "number" || v < KICK_TUNES[k][0] || v > KICK_TUNES[k][1]) return `kit tune ${k} must be ${KICK_TUNES[k].join(" to ")}`; continue; }
    if (!TUNES.includes(k)) return `unknown kit tune ${k}`;
    if (typeof v !== "number" || v < -1 || v > 1) return `kit tune ${k} must be -1..1`;
  }
  return null;
}
