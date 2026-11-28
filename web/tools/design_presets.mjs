// Designs the beacon presets: new SynthKit sounds inspired by the reference
// songs (analysis/stems/*/report.json, which stay on this PC and never ship),
// for the five synths the songs play. Each synth has ten sound families; each
// song shapes one preset per family from what was measured in it (how bright
// its parts are, their attack and decay, their low end and stereo width).
//
// Every candidate is played on SynthKit's own engine (the WebAssembly build
// the website and the app share) and:
//   - must stay under its part's "never shrill" limit at the brightest tune a
//     song can give it (the limits of web/tests/kit.test.mjs, with a margin),
//   - must not sound like a near-copy of a preset already kept (a timbre
//     fingerprint: the spectrum in 18 bands, how the note dies away, and the
//     attack), or it is redrawn a few times and then turned away,
//   - gets a level trim to its part's base preset's loudness.
// The factory presets the songs keep go through the same fingerprint, so a
// new preset can't copy one of them either.
//
// Writes data/beacon_presets.json (every preset, for the players),
// data/kit_catalog.json and web/src/kitcatalog.js (what songs choose from:
// part, family, name, energy, level trim; the same list for the app and the
// website), and prints what was kept and turned away.
//
//   node web/tools/design_presets.mjs            # design, measure, write
//   node web/tools/design_presets.mjs --dry      # report only

import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { kitParams, KIT_READS, TUNE_MAX } from "../src/kitsounds.js";
import { BASE_PRESET, DRUM_NOTE } from "../src/kit/kitplayer.js";

const root = new URL("../../", import.meta.url);
const path = (rel) => fileURLToPath(new URL(rel, root));
const KIT = new URL("addons/synthkit/", root);
const SR = 48000;
const DRY = process.argv.includes("--dry");
const { SynthKitCore } = await import(new URL("web/synthkit-worklet.js", KIT).href);
const wasm = await WebAssembly.compile(readFileSync(fileURLToPath(new URL("web/synthkit.wasm", KIT))));
const index = JSON.parse(readFileSync(fileURLToPath(new URL("presets/factory/index.json", KIT)), "utf-8"));
const factory = (instrument, name) => {
  const e = index[instrument].find((p) => p.name === name);
  return JSON.parse(readFileSync(fileURLToPath(new URL(`presets/factory/${e.file}`, KIT)), "utf-8"));
};

// ---------------------------------------------------------------- the songs

/** How lively each reference song is (0..1), and words for naming its presets. */
const SONGS = {
  "devin-townsend-pier-instrumental": { title: "Pier", energy: 0.35, words: ["Harbor", "Fog", "Lantern", "Tidewater", "Mooring", "Slate", "Ebb", "Gull", "Quay", "Brine"] },
  "shpongle-brain-in-a-fish-tank": { title: "Brain in a Fish Tank", energy: 0.7, words: ["Aquarium", "Bubble", "Neon", "Gill", "Coral", "Fizz", "Kelp", "Mirror", "Glimmer", "Scale"] },
  "shpongle-the-aquatic-garden": { title: "The Aquatic Garden", energy: 0.75, words: ["Lagoon", "Ripple", "Reef", "Spiral", "Fern", "Pearl", "Lotus", "Mangrove", "Pool", "Dew"] },
  "sowing-the-seeds-of-love": { title: "Sowing the Seeds of Love", energy: 0.5, words: ["Meadow", "Sunlit", "Harvest", "Orchard", "Seedling", "Golden", "Hayfield", "Clover", "Barley", "Furrow"] },
  stoned: { title: "Stoned", energy: 0.55, words: ["Velvet", "Haze", "Ember", "Smoke", "Lazy", "Amber", "Dusk", "Hammock", "Opal", "Sway"] },
  "woman-in-chains": { title: "Woman in Chains", energy: 0.4, words: ["Ballad", "Candle", "Ashen", "Lament", "Vesper", "Iron", "Longing", "Rain", "Linen", "Hush"] },
};
const STEMS = path("analysis/stems/");
if (!existsSync(STEMS)) throw new Error("analysis/stems/ is not on this PC: the songs' measurements are needed to design the presets");
const profiles = [];
for (const slug of Object.keys(SONGS)) {
  const rep = JSON.parse(readFileSync(`${STEMS}${slug}/report.json`, "utf-8"));
  const part = (n) => {
    const p = rep.parts[n] || {};
    return {
      bright: p.brightness_hz || 900,
      attack: p.attack_ms || 100,
      decay: p["decay_to_-20db_ms"] || 700,
      width: p.stereo_width ?? 0.4,
      sub: p.bands?.["sub_<60"] ?? 0.1,
      noisy: p.noisiness || 0,
      busy: p.onsets_per_s || 3,
    };
  };
  profiles.push({ slug, ...SONGS[slug], bpm: rep.tempo_bpm, minor: /minor/.test(rep.key?.mode || ""), drums: part("drums"), bass: part("bass"), other: part("other"), vocals: part("vocals"), guitar: part("guitar"), piano: part("piano") });
}

// ---------------------------------------------------------------- helpers

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r3 = (v) => Math.round(v * 1000) / 1000;
const lerp = (a, b, t) => a + (b - a) * t;
/** 0..1 where `v` sits between lo and hi (log scale). */
const where = (v, lo, hi) => clamp(Math.log(v / lo) / Math.log(hi / lo), 0, 1);
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/** Rounds every number so the files stay small. */
const tidy = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? r3(v) : v]));

// ---------------------------------------------------------------- families
//
// Each family: [noun for names, part, energy offset, description, design(song, rand, draw)].
// `rr(lo, hi)` draws in a range; `draw` is the attempt (0 first; later
// attempts wander further, to get away from a near-copy).

const PULSAR = [
  ["Pocket", "drums", 0, "a soft pop pocket: short, warm and low", (s, rr) => ({
    "kick.decay": rr(3.5, 5), "kick.tone": rr(3, 4.5), "kick.tune": rr(-2, 1), "snare.tone": rr(2.5, 4), "snare.snap": rr(2.5, 4), "snare.decay": rr(3.5, 5),
    "chat.tone": rr(2.5, 3.5), "chat.decay": rr(2.5, 4), "ohat.tone": rr(2.5, 3.5), "master.drive": rr(0.5, 1.5), "clap.level": rr(3, 5) })],
  ["Thump", "drums", 0.1, "a round, long kick under a light kit", (s, rr) => ({
    "kick.decay": rr(6.5, 8), "kick.tune": rr(-5, -2), "master.kick_sweep": rr(2, 4), "kick.tone": rr(2, 3.5), "snare.level": rr(5, 6.5), "snare.tone": rr(3, 4.5),
    "chat.level": rr(4, 5), "chat.tone": rr(3, 4), "ohat.tone": rr(3, 4), "master.drive": rr(1, 2.5) })],
  ["Brush", "drums", -0.15, "brushed and roomy: soft snare, dark hats", (s, rr) => ({
    "snare.snap": rr(0.5, 2), "snare.tone": rr(1.5, 3), "snare.decay": rr(6, 8), "kick.tone": rr(2, 3), "kick.decay": rr(4, 5.5), "kick.level": rr(7, 8),
    "chat.tone": rr(1.5, 2.5), "chat.snap": rr(1, 2.5), "ohat.tone": rr(1.5, 2.5), "ohat.decay": rr(6, 8), "clap.level": rr(0, 2), "master.drive": rr(0, 1) })],
  ["Tick", "drums", 0.1, "tight and dry, every hit short", (s, rr) => ({
    "kick.decay": rr(2, 3.5), "kick.snap": rr(6, 7.5), "snare.decay": rr(2, 3.5), "snare.snap": rr(6, 7.5), "snare.tune": rr(1, 4), "chat.decay": rr(1.5, 2.5),
    "chat.tone": rr(3.5, 4.5), "ohat.decay": rr(2.5, 4), "ohat.tone": rr(3, 4), "clap.decay": rr(2, 3), "master.drive": rr(1, 2) })],
  ["Tape", "drums", -0.05, "dusty, driven and rounded off", (s, rr) => ({
    "master.drive": rr(4.5, 6.5), "kick.tone": rr(2.5, 4), "kick.decay": rr(5, 6.5), "snare.tone": rr(2, 3), "snare.decay": rr(5, 6.5), "chat.tone": rr(1.5, 2.5),
    "ohat.tone": rr(1.5, 2.5), "chat.level": rr(4, 5), "clap.tone": rr(2, 3) })],
  ["Pulse", "drums", 0.2, "a deep, sweeping kick for long grooves", (s, rr) => ({
    "kick.tune": rr(-7, -4), "kick.decay": rr(6, 7.5), "master.kick_sweep": rr(6, 8), "kick.snap": rr(3, 5), "snare.level": rr(4, 5.5), "clap.level": rr(5, 6.5), "clap.tone": rr(3, 4),
    "chat.tone": rr(3, 4.5), "chat.decay": rr(2, 3.5), "ohat.decay": rr(4, 6), "ohat.tone": rr(3, 4), "master.drive": rr(1.5, 3) })],
  ["Hands", "drums", 0, "hand drums: tuned toms and a wooden snare", (s, rr) => ({
    "ltom.tune": rr(2, 6), "htom.tune": rr(5, 10), "ltom.decay": rr(3, 5), "htom.decay": rr(3, 5), "ltom.level": rr(7, 8.5), "htom.level": rr(7, 8.5),
    "snare.tune": rr(5, 9), "snare.snap": rr(1, 2.5), "snare.tone": rr(5, 7), "kick.tone": rr(3, 5), "chat.level": rr(3, 4), "chat.tone": rr(2.5, 3.5) })],
  ["Hall", "drums", 0.05, "a big ballad kit: long snare, deep room", (s, rr) => ({
    "snare.decay": rr(7, 8.5), "snare.tone": rr(3.5, 5), "snare.snap": rr(3.5, 5), "kick.decay": rr(5.5, 7), "kick.tune": rr(-3, -1), "ohat.decay": rr(6.5, 8),
    "chat.tone": rr(2.5, 3.5), "ohat.tone": rr(2.5, 3.5), "cymbal.tone": rr(2, 3), "cymbal.decay": rr(6, 8), "master.drive": rr(1, 2) })],
  ["Shuffle", "drums", -0.1, "a light kit with open, swishing hats", (s, rr) => ({
    "kick.level": rr(6.5, 7.5), "kick.decay": rr(3.5, 5), "ohat.decay": rr(5, 7), "ohat.level": rr(5.5, 6.5), "ohat.tone": rr(2.5, 3.5), "chat.decay": rr(3.5, 5),
    "chat.tone": rr(2.5, 3.5), "snare.tone": rr(3, 4), "snare.level": rr(5.5, 6.5), "master.hat_choke": 0, "master.drive": rr(0.5, 1.5) })],
  ["Chime", "drums", 0.15, "tuned metals: ringing hats and a bright rim", (s, rr) => ({
    "chat.tune": rr(-6, -2), "ohat.tune": rr(-6, -2), "cymbal.tune": rr(-8, -4), "cymbal.level": rr(4, 5.5), "chat.tone": rr(3, 4), "ohat.tone": rr(3, 4),
    "snare.tune": rr(3, 7), "snare.snap": rr(5, 6.5), "snare.decay": rr(2.5, 4), "kick.decay": rr(4, 5.5), "master.drive": rr(0.5, 2) })],
];
// The song pulls every drum family: its hits' decay, the kit's brightness, its noise and sub.
function shapeDrums(s, p) {
  const d = s.drums, long = where(d.decay, 150, 900), dark = 1 - where(d.bright, 2400, 4200);
  const nudge = (k, by) => { if (p[k] != null) p[k] = clamp(p[k] + by, 0, 10); };
  nudge("snare.decay", (long - 0.4) * 2);
  nudge("ohat.decay", (long - 0.4) * 2);
  nudge("chat.tone", dark * -1.2);
  nudge("ohat.tone", dark * -1.2);
  p["master.drive"] = clamp((p["master.drive"] ?? 2) + d.noisy * 10, 0, 7);
  if (d.sub > 0.35) p["kick.tune"] = clamp((p["kick.tune"] ?? 0) - 1.5, -12, 12);
  return p;
}

const UNDERTOW = [
  ["Sub", "bass", -0.1, "a pure, round low end", (s, rr) => ({
    "osc1.range": 2, "osc1.wave": 0, "mix.osc1": 9, "mix.osc2_on": 0, "mix.osc3": rr(0, 2), "osc3.range": 1, "osc3.wave": 0,
    "filter.cutoff": rr(260, 420), "filter.emphasis": rr(0, 0.8), "filter.contour": rr(0.5, 1.5), "lenv.decay": rr(0.8, 1.5) })],
  ["Warmth", "bass", 0, "two soft saws, gently filtered", (s, rr) => ({
    "osc1.wave": 2, "osc2.wave": 2, "osc2.freq": rr(0.05, 0.14), "mix.osc1": 7, "mix.osc2": rr(5, 6.5), "mix.osc3_on": 0,
    "filter.cutoff": rr(380, 620), "filter.emphasis": rr(1, 2.5), "filter.contour": rr(2, 3.5), "fenv.decay": rr(0.3, 0.6), "fenv.sustain": rr(2, 4) })],
  ["Pluck", "bass", 0.15, "a short, plucked bass that pops and lets go", (s, rr) => ({
    "osc1.wave": rr(0, 1) < 0.5 ? 2 : 4, "mix.osc2": rr(3, 5), "mix.osc3_on": 0, "filter.cutoff": rr(220, 380), "filter.emphasis": rr(3, 5), "filter.contour": rr(5.5, 7.5),
    "fenv.decay": rr(0.12, 0.25), "fenv.sustain": 0, "lenv.decay": rr(0.35, 0.6), "lenv.sustain": rr(1, 3), "out.decay_switch": 1 })],
  ["Reed", "bass", 0.05, "a reedy, hollow square", (s, rr) => ({
    "osc1.wave": 4, "osc2.wave": 5, "osc2.freq": rr(-0.1, 0.1), "mix.osc1": 8, "mix.osc2": rr(4, 6), "mix.osc3_on": 0,
    "filter.cutoff": rr(650, 950), "filter.emphasis": rr(2.5, 4), "filter.contour": rr(1.5, 3), "filter.keytrack": 2 })],
  ["Octave", "bass", 0.1, "a low saw with a quiet octave above", (s, rr) => ({
    "osc1.wave": 2, "osc2.range": 3, "osc2.wave": 0, "osc2.freq": rr(0, 0.08), "mix.osc1": 8, "mix.osc2": rr(3, 4.5), "mix.osc3_on": 0,
    "filter.cutoff": rr(450, 700), "filter.emphasis": rr(1.5, 3), "filter.contour": rr(3, 4.5), "fenv.decay": rr(0.25, 0.5) })],
  ["Felt", "bass", -0.15, "a soft square with a little glide", (s, rr) => ({
    "osc1.wave": 4, "osc1.range": 2, "mix.osc1": 8, "mix.osc2_on": 0, "mix.osc3": rr(2, 4), "osc3.wave": 0, "osc3.range": 1,
    "filter.cutoff": rr(350, 550), "filter.emphasis": rr(0.5, 1.8), "filter.contour": rr(1, 2.5), "ctrl.glide": rr(0.15, 0.4), "ctrl.legato": 1, "lenv.attack": rr(0.01, 0.03) })],
  ["Swell", "bass", 0.2, "a bass whose filter breathes with a slow wobble", (s, rr) => ({
    "osc1.wave": 2, "osc2.wave": 4, "mix.osc2": rr(4, 6), "mix.osc3_on": 0, "ctrl.filter_mod": 1, "ctrl.mod_amount": rr(2, 4), "ctrl.mod_mix": rr(0, 3),
    "osc3.range": 0, "osc3.freq": rr(-4, -1), "osc3.kbd": 0, "ctrl.osc3_kbd": 0, "filter.cutoff": rr(300, 500), "filter.emphasis": rr(3, 5), "filter.contour": rr(2, 3) })],
  ["Dub", "bass", 0, "a deep, dubby shark wave with a long tail", (s, rr) => ({
    "osc1.wave": 1, "osc1.range": 1, "mix.osc1": 9, "mix.osc2": rr(2, 4), "osc2.wave": 0, "mix.osc3_on": 0,
    "filter.cutoff": rr(200, 320), "filter.emphasis": rr(3.5, 5), "filter.contour": rr(2.5, 4), "fenv.decay": rr(0.6, 1.2), "lenv.decay": rr(1.2, 2.5), "lenv.sustain": rr(4, 7) })],
  ["Rubber", "bass", 0.15, "a bouncy bass with a slow filter opening", (s, rr) => ({
    "osc1.wave": 6, "osc2.wave": 2, "mix.osc2": rr(4, 6), "mix.osc3_on": 0, "fenv.attack": rr(0.03, 0.08), "fenv.decay": rr(0.25, 0.45), "fenv.sustain": rr(0.5, 2),
    "filter.cutoff": rr(200, 340), "filter.emphasis": rr(4, 6), "filter.contour": rr(5, 6.5) })],
  ["Breath", "bass", -0.2, "a breathy, airy low line with a soft attack", (s, rr) => ({
    "osc1.wave": 0, "osc2.wave": 2, "osc2.freq": rr(0.06, 0.15), "mix.osc2": rr(3, 4.5), "mix.osc3_on": 0, "mix.noise_on": 1, "mix.noise_color": 1, "mix.noise": rr(1, 2),
    "filter.cutoff": rr(380, 600), "filter.emphasis": rr(1, 2.5), "filter.contour": rr(1, 2.5), "lenv.attack": rr(0.04, 0.09), "lenv.decay": rr(0.8, 1.5), "fenv.attack": rr(0.05, 0.15) })],
];
function shapeBass(s, p) {
  const b = s.bass;
  p["filter.cutoff"] = clamp(p["filter.cutoff"] * Math.pow(b.bright / 190, 0.6), 120, 1400);
  if (p["lenv.decay"] != null) p["lenv.decay"] *= clamp(b.decay / 550, 0.6, 1.6);
  else p["lenv.decay"] = clamp(0.6 * b.decay / 550, 0.3, 1.5);
  if (b.attack > 140) p["lenv.attack"] = Math.max(p["lenv.attack"] ?? 0.002, 0.02);
  if (b.sub > 0.4 && p["osc1.range"] == null) p["osc1.range"] = 1; // a song with lots of sub: down to 32'
  if (p["osc3.kbd"] != null) delete p["osc3.kbd"];
  return p;
}

// Prism: keys (4 families), lead (3), pad (3). Enum indexes: type 1 Analog 2
// Wavetable 3 FM 4 Harmonic; wave 0 Saw 1 Square 2 Pulse 3 Triangle 4 Sine;
// table 2 Vocal 3 Sweep 4 Bell 5 Glass 6 Organ; filter 0 LP24 1 LP12 5 Ladder 7 Formant;
// fx 1 Chorus 2 Phaser 3 Drive; mod src 3 Env3 4 LFO1 5 LFO2 6 LFO3 7 Vel 9 Wheel;
// mod dst 4 A Timbre 5 A Morph 7 B Timbre 14 F1 Cutoff 19 Amp 20 Pan.
const PRISM = [
  ["Felt Keys", "keys", -0.1, "felt keys: soft triangle and saw, a short glow", (s, rr) => ({
    "a.type": 1, "a.wave": 3, "b.type": 1, "b.wave": 0, "b.level": rr(2, 3.5), "b.fine": rr(4, 9), "f1.type": 1, "f1.cutoff": rr(1400, 2200), "f1.resonance": rr(0.5, 1.5),
    "f1.env": rr(1.5, 3), "f1.keytrack": rr(3, 5), "env2.decay": rr(0.3, 0.6), "env2.sustain": rr(1, 2.5), "env1.decay": rr(0.9, 1.6), "env1.sustain": rr(2, 4), "env1.release": rr(0.4, 0.8),
    "fx1.type": 1, "fx1.amount": rr(2, 4), "send.space": rr(2.5, 4), "out.tone": rr(6000, 8000), "mod1.src": 7, "mod1.dst": 14, "mod1.amount": rr(0.2, 0.35) })],
  ["Tine", "keys", 0, "electric-piano tines: a bell-like FM attack over a round body", (s, rr) => ({
    "a.type": 3, "a.ratio": 1, "a.timbre": rr(0.25, 0.4), "b.type": 1, "b.wave": 4, "b.level": rr(4, 5.5), "mix.fm": rr(0.8, 1.7), "f1.type": 1, "f1.cutoff": rr(1700, 2500),
    "f1.resonance": rr(0, 1), "f1.env": rr(1, 2), "env1.decay": rr(1.4, 2.4), "env1.sustain": rr(1, 3), "env1.release": rr(0.5, 0.9), "env3.decay": rr(0.15, 0.35), "env3.sustain": 0,
    "mod1.src": 3, "mod1.dst": 4, "mod1.amount": rr(0.35, 0.55), "mod2.src": 7, "mod2.dst": 4, "mod2.amount": rr(0.2, 0.35), "fx1.type": 2, "fx1.amount": rr(2, 3.5), "fx1.rate": rr(0.2, 0.5),
    "send.space": rr(2, 3.5), "out.tone": rr(4500, 6000) })],
  ["Organ", "keys", 0.05, "a breathy organ of soft drawbars with a slow wobble", (s, rr) => ({
    "a.type": 4, "a.timbre": rr(0.3, 0.5), "a.morph": rr(0.1, 0.3), "b.type": 2, "b.table": 6, "b.level": rr(3, 4.5), "b.coarse": 12, "f1.type": 1, "f1.cutoff": rr(1600, 2600),
    "f1.env": 0, "env1.attack": rr(0.01, 0.03), "env1.sustain": rr(8, 9.5), "env1.release": rr(0.15, 0.3), "fx1.type": 1, "fx1.amount": rr(4, 6), "fx1.rate": rr(0.4, 0.9),
    "fx2.type": 3, "fx2.amount": rr(0.5, 1.5), "send.space": rr(2, 3), "out.tone": rr(5000, 7000) })],
  ["Glass Keys", "keys", -0.05, "a glassy wavetable key that rings and fades", (s, rr) => ({
    "a.type": 2, "a.table": 5, "a.timbre": rr(0.15, 0.35), "b.type": 1, "b.wave": 4, "b.coarse": -12, "b.level": rr(3, 4.5), "f1.type": 0, "f1.cutoff": rr(1600, 2600), "f1.resonance": rr(1, 2.5),
    "f1.env": rr(2, 3.5), "env2.decay": rr(0.5, 1), "env2.sustain": rr(1, 2), "env1.decay": rr(2, 3.5), "env1.sustain": rr(0.5, 2), "env1.release": rr(0.8, 1.5),
    "mod1.src": 3, "mod1.dst": 5, "mod1.amount": rr(0.2, 0.4), "env3.decay": rr(1, 2.5), "fx1.type": 1, "fx1.amount": rr(2, 4), "send.space": rr(3.5, 5), "out.tone": rr(5500, 7500) })],
  ["Song Lead", "lead", 0.05, "a singing saw lead: legato glide and a gentle vibrato", (s, rr) => ({
    "voice.mode": 2, "voice.glide": rr(0.05, 0.12), "voice.priority": 2, "a.unison": 2, "a.detune": rr(6, 12), "b.type": 1, "b.wave": 3, "b.coarse": 12, "b.level": rr(1.5, 3),
    "f1.type": 5, "f1.cutoff": rr(1100, 1700), "f1.resonance": rr(1, 2.5), "f1.env": rr(1, 2.5), "f1.keytrack": rr(2, 3.5), "env1.sustain": 9, "env1.release": rr(0.25, 0.5),
    "lfo1.rate": rr(4.5, 5.8), "lfo1.vibrato": rr(8, 16), "fx1.type": 1, "fx1.amount": rr(1.5, 3), "send.echo": rr(2, 3.5), "send.space": rr(2, 3), "out.tone": rr(3500, 4600), "out.volume": 9 })],
  ["Flute", "lead", -0.1, "a breathy sine lead with air in the attack", (s, rr) => ({
    "voice.mode": 2, "voice.glide": rr(0.03, 0.08), "voice.priority": 2, "a.type": 1, "a.wave": 4, "b.type": 1, "b.wave": 3, "b.level": rr(2, 3.5), "b.coarse": 12,
    "mix.noise": rr(0.4, 0.9), "f1.type": 1, "f1.cutoff": rr(1500, 2200), "f1.env": rr(0.5, 1.5), "env1.attack": rr(0.04, 0.09), "env1.sustain": 8.5, "env1.release": rr(0.3, 0.6),
    "lfo1.rate": rr(4.8, 5.6), "lfo1.vibrato": rr(10, 20), "mod1.src": 9, "mod1.dst": 13, "mod1.amount": rr(0.3, 0.5), "send.space": rr(3, 4.5), "send.echo": rr(1, 2.5), "out.tone": rr(3500, 4600), "out.volume": 9 })],
  // Hummed, not sung: the formant filter is gentle and a soft low-pass after it takes the edge off.
  ["Voice", "lead", 0, "a vocal wavetable through a soft formant filter, like a hummed tune", (s, rr) => ({
    "voice.mode": 2, "voice.glide": rr(0.06, 0.14), "voice.priority": 2, "a.type": 2, "a.table": 2, "a.timbre": rr(0.15, 0.35), "b.type": 1, "b.wave": 4, "b.level": rr(3, 4.5),
    // The formants stay put as the tune climbs (no key tracking), like a voice's own mouth shape.
    "f1.type": 7, "f1.cutoff": rr(650, 950), "f1.resonance": rr(0.8, 1.8), "f1.env": rr(0, 0.6), "f1.keytrack": 0,
    "f2.type": 0, "f2.cutoff": rr(900, 1250), "f2.resonance": 0, "filter.routing": 0, "env1.attack": rr(0.02, 0.06), "env1.sustain": 9, "env1.release": rr(0.3, 0.6),
    "lfo1.rate": rr(4.5, 5.5), "lfo1.vibrato": rr(10, 18), "lfo2.rate": rr(0.2, 0.5), "mod1.src": 5, "mod1.dst": 5, "mod1.amount": rr(0.2, 0.4), "fx1.type": 1, "fx1.amount": rr(2, 3.5),
    "send.space": rr(2.5, 4), "send.echo": rr(1.5, 3), "out.tone": rr(1900, 2400), "out.volume": 9 })],
  ["Strings", "pad", 0, "a warm string pad of detuned saws that swells in", (s, rr) => ({
    "voice.priority": 0, "a.unison": 4, "a.detune": rr(14, 24), "b.type": 1, "b.wave": 0, "b.coarse": rr(0, 1) < 0.5 ? 12 : 0, "b.level": rr(2.5, 4), "b.unison": 2, "b.detune": rr(10, 18),
    "f1.type": 1, "f1.cutoff": rr(900, 1500), "f1.resonance": rr(0.5, 1.5), "f1.env": rr(0.5, 1.5), "env1.attack": rr(0.8, 1.8), "env1.decay": 2, "env1.sustain": 8, "env1.release": rr(2, 3.5),
    "fx1.type": 1, "fx1.amount": rr(5, 7), "send.space": rr(5, 7), "out.tone": rr(4500, 6000), "lfo3.rate": rr(0.05, 0.12), "mod1.src": 6, "mod1.dst": 14, "mod1.amount": rr(0.1, 0.2) })],
  ["Choir", "pad", -0.1, "an airy choir: vocal tables through formants", (s, rr) => ({
    "voice.priority": 0, "a.type": 2, "a.table": 2, "a.timbre": rr(0.2, 0.5), "a.unison": 3, "a.detune": rr(10, 16), "b.type": 2, "b.table": 2, "b.timbre": rr(0.5, 0.8), "b.coarse": 12, "b.level": rr(2, 3.5),
    "f1.type": 7, "f1.cutoff": rr(700, 1100), "f1.resonance": rr(2, 3.5), "f2.type": 1, "f2.cutoff": rr(2000, 3000), "filter.routing": 0, "env1.attack": rr(1, 2.2), "env1.sustain": 8, "env1.release": rr(2.5, 4),
    "lfo2.rate": rr(0.1, 0.25), "mod1.src": 5, "mod1.dst": 5, "mod1.amount": rr(0.25, 0.45), "send.space": rr(6, 7.5), "out.tone": rr(4000, 5500) })],
  ["Bloom", "pad", -0.15, "a slow-blooming harmonic pad that keeps changing", (s, rr) => ({
    "voice.priority": 0, "a.type": 4, "a.timbre": rr(0.2, 0.4), "a.morph": 0, "b.type": 2, "b.table": 3, "b.timbre": rr(0.2, 0.5), "b.level": rr(3, 4.5), "b.fine": rr(-8, 8),
    "f1.type": 0, "f1.cutoff": rr(800, 1300), "f1.resonance": rr(1, 2.5), "env1.attack": rr(2, 3.5), "env1.decay": 3, "env1.sustain": 8, "env1.release": rr(3, 5),
    "env3.attack": rr(3, 6), "env3.decay": rr(4, 8), "env3.sustain": rr(4, 7), "mod1.src": 3, "mod1.dst": 5, "mod1.amount": rr(0.4, 0.7), "mod2.src": 3, "mod2.dst": 14, "mod2.amount": rr(0.15, 0.3),
    "fx1.type": 2, "fx1.amount": rr(2.5, 4), "fx1.rate": rr(0.05, 0.15), "send.space": rr(6, 8), "out.tone": rr(4000, 5500) })],
];
function shapePrism(s, p, part) {
  const src = part === "lead" ? s.vocals : part === "keys" ? s.piano : s.other;
  p["f1.cutoff"] = clamp(p["f1.cutoff"] * Math.pow(src.bright / 950, 0.45), 300, 3000);
  const long = where(src.decay, 300, 1500);
  if (part !== "lead") p["env1.release"] = r3((p["env1.release"] ?? 0.5) * lerp(0.75, 1.35, long));
  if (part === "keys" && p["env1.decay"] != null) p["env1.decay"] *= lerp(0.8, 1.3, long);
  p["send.space"] = clamp((p["send.space"] ?? 3) + (src.width - 0.5) * 2, 1, 8);
  if (src.attack > 130 && part !== "lead") p["env1.attack"] = Math.max(p["env1.attack"] ?? 0.005, 0.03);
  return p;
}

// Driftwood model.type: 0 String 1 Marimba 2 Vibes 3 Kalimba 4 Bell 5 Glass.
const DRIFTWOOD = [
  ["Nylon", "pluck", -0.05, "a warm nylon string", (s, rr) => ({ "model.type": 0, "model.brightness": rr(3.5, 5), "model.damping": rr(4, 6), "model.decay": rr(2, 3.5), "body.amount": rr(4.5, 6.5), "model.position": rr(2, 3.5) })],
  // A steel string's long ring, but picked softly and away from the bridge so it shines without glare.
  ["Steel", "pluck", 0.1, "a steel string that rings long, picked softly", (s, rr) => ({ "model.type": 0, "model.brightness": rr(3, 4), "model.damping": rr(0.8, 2), "model.decay": rr(4.5, 7), "model.position": rr(2.6, 3.4), "body.amount": rr(1.5, 3), "model.hardness": rr(3.5, 4.5), "model.inharmonicity": rr(0.2, 0.6), "perf.spread": rr(5, 7) })],
  ["Palm", "pluck", 0.1, "a palm-muted string: short and thumpy", (s, rr) => ({ "model.type": 0, "model.brightness": rr(2.5, 4), "model.damping": rr(7.5, 9), "model.decay": rr(0.4, 0.9), "body.amount": rr(5, 7), "model.hardness": rr(4, 6) })],
  ["Harp", "pluck", -0.15, "a harp: plucked mid-string, long and clear", (s, rr) => ({ "model.type": 0, "model.brightness": rr(4.5, 6), "model.damping": rr(1, 2.5), "model.decay": rr(5, 8), "model.position": rr(4, 5.5), "body.amount": rr(1, 2.5), "perf.spread": rr(6, 8), "reverb.mix": rr(3, 4.5) })],
  ["Mallet", "pluck", 0, "a soft wooden mallet bar", (s, rr) => ({ "model.type": 1, "model.hardness": rr(2, 3.5), "model.brightness": rr(3, 4.5), "model.decay": rr(0.8, 1.6), "body.amount": rr(3, 5) })],
  ["Shimmer", "pluck", -0.1, "vibraphone bars with a slow shimmer", (s, rr) => ({ "model.type": 2, "model.hardness": rr(2.5, 4), "model.decay": rr(3, 5), "perf.tremolo": rr(3, 5.5), "perf.tremolo_rate": rr(3.5, 5.5), "reverb.mix": rr(3, 4.5) })],
  // Driftwood's kalimba model sits too close to its marimba, so the thumb piano is a short, damped
  // metal tine (the bell model) in a big boxy body: a ring with a buzz, gone quickly.
  ["Thumb", "pluck", 0, "a thumb piano: a short metal tine ringing in a boxy wooden body", (s, rr) => ({ "model.type": 4, "model.hardness": rr(3.5, 5), "model.brightness": rr(2.5, 3.5), "model.decay": rr(0.5, 0.9), "model.damping": rr(6, 8), "body.amount": rr(7.5, 9.5), "model.inharmonicity": rr(0.8, 1.8), "model.position": rr(1, 2) })],
  ["Bell", "pluck", -0.2, "a soft temple bell, slightly out of tune with itself", (s, rr) => ({ "model.type": 4, "model.brightness": rr(3, 4.5), "model.hardness": rr(2, 3.5), "model.decay": rr(4, 7), "model.inharmonicity": rr(1.5, 3), "reverb.mix": rr(3.5, 5), "reverb.decay": rr(3, 5) })],
  ["Drops", "pluck", 0.05, "glass drops: small, high and delicate", (s, rr) => ({ "model.type": 5, "model.brightness": rr(3, 4.5), "model.hardness": rr(1.5, 3), "model.decay": rr(1.5, 3), "model.damping": rr(4, 6), "reverb.mix": rr(3, 4.5) })],
  // The koto's twang comes from its slightly stretched overtones and quick fade, not from a hard, bright pluck.
  ["Koto", "pluck", 0.15, "a koto-like string: a twangy, slightly stretched tone that fades quickly", (s, rr) => ({ "model.type": 0, "model.position": rr(1.3, 2), "model.hardness": rr(4, 5.2), "model.inharmonicity": rr(1.5, 2.5), "model.brightness": rr(2.8, 3.8), "model.decay": rr(1.2, 2.2), "model.damping": rr(4, 5.5), "body.amount": rr(0.5, 1.5) })],
];
function shapePluck(s, p) {
  const g = s.guitar;
  p["model.brightness"] = clamp((p["model.brightness"] ?? 6) + (where(g.bright, 700, 2000) - 0.5) * 2, 0, 8);
  p["model.decay"] = clamp((p["model.decay"] ?? 2.5) * Math.pow(g.decay / 800, 0.5), 0.2, 9);
  p["perf.spread"] = clamp(p["perf.spread"] ?? 5 + (g.width - 0.5) * 4, 0, 10);
  return p;
}

// Tangle patches: modules and cables, the order and names of its ports as tangle.cpp.
function patch(mods, cables, out = { mix: 0.3, size: 0.7, decay: 3 }) {
  const modules = [{ id: 0, type: "midi", position: [0, 0], params: {} }];
  mods.forEach(([type, params], i) => modules.push({ id: i + 1, type, position: [1 + Math.floor(i / 2), i % 2], params: tidy(params) }));
  const outId = modules.length;
  modules.push({ id: outId, type: "output", position: [1 + Math.ceil(mods.length / 2), 0], params: tidy(out) });
  return { patch: { modules, cables: cables.map(([from, o, to, i]) => ({ from, out: o, to: to === "out" ? outId : to, in: i })) } };
}
const TANGLE = [
  ["Drone", "texture", -0.2, "two slow saws, a breathing filter", (s, rr) => patch(
    [["vco", { octave: -1 }], ["vco", { octave: -1, fine: rr(6, 14) }], ["util", { a: 0.5, b: 0.5 }], ["lfo", { rate: rr(0.04, 0.12) }], ["vcf", { cutoff: rr(450, 800), res: rr(0.3, 0.55), cv: rr(1, 2) }], ["adsr", { attack: rr(1.5, 3), decay: 1, sustain: 0.9, release: rr(3, 5) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [0, "pitch", 2, "pitch"], [1, "saw", 3, "a"], [2, "saw", 3, "b"], [3, "mix", 5, "in"], [4, "sine", 5, "cutoff"], [0, "gate", 6, "gate"], [6, "env", 7, "a_cv"], [5, "lp24", 7, "a"], [7, "a", "out", "l"]],
    { mix: rr(0.45, 0.6), decay: rr(6, 9), size: 0.9 })],
  ["Mist", "texture", -0.25, "soft filtered noise around a sine: wind on water", (s, rr) => patch(
    [["noise", { level: rr(0.3, 0.5) }], ["vco", { octave: 0 }], ["util", { a: rr(0.25, 0.4), b: 0.6 }], ["vcf", { cutoff: rr(500, 900), res: rr(0.4, 0.6), cv: 1 }], ["lfo", { rate: rr(0.05, 0.15) }], ["adsr", { attack: rr(1.5, 3), decay: 1, sustain: 0.85, release: rr(3, 5) }], ["vca", {}]],
    [[0, "pitch", 2, "pitch"], [1, "pink", 3, "a"], [2, "sine", 3, "b"], [3, "mix", 4, "in"], [5, "sine", 4, "cutoff"], [0, "gate", 6, "gate"], [6, "env", 7, "a_cv"], [4, "lp24", 7, "a"], [7, "a", "out", "l"]],
    { mix: rr(0.5, 0.65), decay: rr(5, 8), size: 0.85 })],
  ["Glow", "texture", 0, "a soft FM glow that fades in", (s, rr) => patch(
    [["vco", { octave: 1, semi: 7 }], ["adsr", { attack: rr(0.6, 1.4), decay: rr(2, 4), sustain: rr(0.2, 0.4), release: rr(2, 3) }], ["vca", {}], ["vco", { octave: 0, fm: rr(0.6, 1.4) }], ["adsr", { attack: rr(1, 2), decay: 2, sustain: 0.8, release: rr(2.5, 4) }], ["vca", {}], ["vcf", { cutoff: rr(1200, 2000), res: 0.2, cv: 0 }]],
    [[0, "pitch", 1, "pitch"], [0, "pitch", 4, "pitch"], [1, "sine", 3, "a"], [0, "gate", 2, "gate"], [2, "env", 3, "a_cv"], [3, "a", 4, "fm"], [0, "gate", 5, "gate"], [4, "sine", 7, "in"], [7, "lp12", 6, "a"], [5, "env", 6, "a_cv"], [6, "a", "out", "l"]],
    { mix: rr(0.35, 0.5), decay: rr(4, 6) })],
  ["Shimmer Pulse", "texture", 0.1, "a pulse wave whose width sways, through a mellow filter", (s, rr) => patch(
    [["vco", { octave: 0, pw: 0.5, pwm: rr(0.3, 0.6) }], ["lfo", { rate: rr(0.2, 0.6) }], ["vcf", { cutoff: rr(900, 1500), res: rr(0.2, 0.4), cv: 0.5 }], ["adsr", { attack: rr(0.4, 1), decay: 1, sustain: 0.8, release: rr(1.5, 3) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [2, "tri", 1, "pwm"], [1, "pulse", 3, "in"], [0, "gate", 4, "gate"], [4, "env", 5, "a_cv"], [3, "lp24", 5, "a"], [5, "a", "out", "l"]],
    { mix: rr(0.35, 0.5), decay: rr(3, 5) })],
  ["Echo Bell", "texture", 0.1, "a struck FM bell into a tempo echo", (s, rr) => patch(
    [["vco", { octave: 1, semi: rr(0, 1) < 0.5 ? 2 : 7 }], ["adsr", { attack: 0.001, decay: rr(0.6, 1.2), sustain: 0, release: 0.6 }], ["vca", {}], ["vco", { octave: 0, fm: rr(1, 2) }], ["adsr", { attack: 0.002, decay: rr(1.5, 3), sustain: 0, release: 1.5 }], ["vca", {}], ["delay", { sync: 6, feedback: rr(0.35, 0.55), tone: rr(1800, 2800), mix: rr(0.3, 0.45) }]],
    [[0, "pitch", 1, "pitch"], [0, "pitch", 4, "pitch"], [1, "sine", 3, "a"], [0, "gate", 2, "gate"], [2, "env", 3, "a_cv"], [3, "a", 4, "fm"], [0, "gate", 5, "gate"], [4, "sine", 6, "a"], [5, "env", 6, "a_cv"], [6, "a", 7, "in"], [7, "out", "out", "l"]],
    { mix: rr(0.3, 0.45), decay: rr(3, 5) })],
  ["Hum", "texture", -0.15, "a low hum: a sine with a triangle an octave under", (s, rr) => patch(
    [["vco", { octave: -1 }], ["vco", { octave: -2, fine: rr(-6, 6) }], ["util", { a: 0.6, b: rr(0.4, 0.6) }], ["vcf", { cutoff: rr(400, 700), res: 0.15, cv: 0 }], ["adsr", { attack: rr(0.8, 1.8), decay: 1, sustain: 0.9, release: rr(2, 4) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [0, "pitch", 2, "pitch"], [1, "sine", 3, "a"], [2, "tri", 3, "b"], [3, "mix", 4, "in"], [0, "gate", 5, "gate"], [5, "env", 6, "a_cv"], [4, "lp24", 6, "a"], [6, "a", "out", "l"]],
    { mix: rr(0.4, 0.55), decay: rr(5, 8) })],
  ["Tide", "texture", 0, "a saw swept by a wandering random filter, like a tide", (s, rr) => patch(
    [["vco", { octave: 0 }], ["lfo", { rate: rr(0.08, 0.25) }], ["util", { slew: rr(0.8, 1.6) }], ["vcf", { cutoff: rr(500, 900), res: rr(0.45, 0.65), cv: rr(1.2, 2) }], ["adsr", { attack: rr(1, 2), decay: 1, sustain: 0.85, release: rr(2.5, 4) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [2, "random", 3, "slew"], [3, "slew", 4, "cutoff"], [1, "saw", 4, "in"], [0, "gate", 5, "gate"], [5, "env", 6, "a_cv"], [4, "lp24", 6, "a"], [6, "a", "out", "l"]],
    { mix: rr(0.45, 0.6), decay: rr(5, 8), size: 0.85 })],
  ["Fifths", "texture", -0.05, "three soft triangles in fifths and octaves", (s, rr) => patch(
    [["vco", { octave: 0 }], ["vco", { octave: 0, semi: 7, fine: rr(-5, 5) }], ["vco", { octave: -1, fine: rr(-5, 5) }], ["util", { a: 0.5, b: rr(0.3, 0.45), c: 0.5 }], ["vcf", { cutoff: rr(900, 1400), res: 0.2, cv: 0 }], ["adsr", { attack: rr(1, 2.5), decay: 1, sustain: 0.85, release: rr(2.5, 4) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [0, "pitch", 2, "pitch"], [0, "pitch", 3, "pitch"], [1, "tri", 4, "a"], [2, "tri", 4, "b"], [3, "tri", 4, "c"], [4, "mix", 5, "in"], [0, "gate", 6, "gate"], [6, "env", 7, "a_cv"], [5, "lp24", 7, "a"], [7, "a", "out", "l"]],
    { mix: rr(0.45, 0.6), decay: rr(4, 7) })],
  ["Grain", "texture", 0.15, "a saw stepped by sample-and-hold: a quiet flicker", (s, rr) => patch(
    [["vco", { octave: 0 }], ["noise", { glide: rr(0.05, 0.2) }], ["lfo", { rate: rr(2, 5) }], ["vcf", { cutoff: rr(600, 1000), res: rr(0.35, 0.55), cv: rr(0.8, 1.5) }], ["adsr", { attack: rr(0.3, 0.8), decay: 1, sustain: 0.8, release: rr(1.5, 3) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [2, "white", 2, "signal"], [3, "square", 2, "trig"], [2, "sh", 4, "cutoff"], [1, "saw", 4, "in"], [0, "gate", 5, "gate"], [5, "env", 6, "a_cv"], [4, "lp24", 6, "a"], [6, "a", "out", "l"]],
    { mix: rr(0.4, 0.55), decay: rr(3, 5) })],
  ["Reed Wind", "texture", -0.1, "a narrow pulse through a band-pass, like wind in a reed", (s, rr) => patch(
    [["vco", { octave: 0, pw: rr(0.15, 0.25) }], ["noise", { level: rr(0.15, 0.3) }], ["util", { a: 0.6, b: rr(0.2, 0.35) }], ["vcf", { cutoff: rr(700, 1200), res: rr(0.4, 0.6), cv: 0.6 }], ["lfo", { rate: rr(0.1, 0.3) }], ["adsr", { attack: rr(0.6, 1.5), decay: 1, sustain: 0.85, release: rr(2, 3.5) }], ["vca", {}]],
    [[0, "pitch", 1, "pitch"], [1, "pulse", 3, "a"], [2, "pink", 3, "b"], [3, "mix", 4, "in"], [5, "sine", 4, "cutoff"], [0, "gate", 6, "gate"], [6, "env", 7, "a_cv"], [4, "bp", 7, "a"], [7, "a", "out", "l"]],
    { mix: rr(0.45, 0.6), decay: rr(4, 7) })],
];
function shapeTexture(s, p) {
  // The song's 'other' part: brighter songs open the filters a little, wider ones get more reverb.
  const o = s.other;
  for (const m of p.patch.modules) {
    if (m.type === "vcf") m.params.cutoff = r3(clamp(m.params.cutoff * Math.pow(o.bright / 950, 0.4), 250, 2200));
    if (m.type === "output") m.params.mix = r3(clamp(m.params.mix + (o.width - 0.6) * 0.2, 0.2, 0.7));
  }
  return p;
}

const SYNTHS = [
  { instrument: "Pulsar", families: PULSAR, shape: shapeDrums },
  { instrument: "Undertow", families: UNDERTOW, shape: shapeBass },
  { instrument: "Prism", families: PRISM, shape: shapePrism },
  { instrument: "Driftwood", families: DRIFTWOOD, shape: shapePluck },
  { instrument: "Tangle", families: TANGLE, shape: shapeTexture },
];
/** The factory presets the songs keep, by part (the rest were near-copies or didn't suit beacon music). */
const KEEP = {
  drums: ["Classic Eight", "Boom Bap", "Deep House", "Hand Toms"],
  bass: ["Deep Current", "Riptide Pluck", "Sub Floor", "Acid Tide", "Hollow Reed", "Wobble Deep"],
  keys: ["Prism Keys", "Glass EP"], // Drawbar Drift turns bright on some songs' high chords
  lead: ["Comet Tail", "Talking Lead"],
  pad: ["Aurora Pad", "Glass Choir", "Dust Halo"],
  pluck: ["Nylon Pluck", "Steel Harp", "Muted Pluck", "Marimba", "Temple Bell", "Glass Drops"],
  texture: ["Drone Garden", "Basic Voice", "FM Bell"],
};
const INSTRUMENT_OF = { drums: "Pulsar", bass: "Undertow", keys: "Prism", lead: "Prism", pad: "Prism", pluck: "Driftwood", texture: "Tangle" };

// ---------------------------------------------------------------- measuring

const LIMIT = { drums: -8, bass: -30, keys: -22, lead: -22, pluck: -15, texture: -22, pad: -25 };
// dB under the limit, since songs play their own (sometimes higher) notes.
const MARGIN = { drums: 2, bass: 2, keys: 2.5, lead: 2.5, pluck: 2, texture: 2, pad: 2 };
// The brightest single note may go this far over the limit (a song mixes notes; one alone shouldn't glare).
const NOTE_SLACK = { keys: 1, lead: 1, pluck: 1, texture: 1, pad: 1 };

function synth(instrument, preset) {
  const s = new SynthKitCore(wasm, SR, { log: () => {}, isolated: true });
  s.setInstrument(instrument);
  s.applyPreset({ format: 1, instrument, name: preset.name || "x", params: preset.params });
  if (instrument === "Prism") s.setParam("voice.quality", 0);
  return s;
}
function play(s, ons, total) {
  const L = new Float32Array(total), R = new Float32Array(total);
  for (let f = 0; f < total; f += 512) {
    const n = Math.min(512, total - f);
    for (const [on, note, vel, off] of ons) {
      if (off >= f && off < f + n) s.noteOff(note, off - f);
      if (on >= f && on < f + n) s.noteOn(note, vel, on - f);
    }
    const [l, r] = s.render(n);
    L.set(l, f);
    R.set(r, f);
  }
  return [L, R];
}
const dry = (s) => { for (const k of ["send.space", "send.echo", "reverb.mix"]) s.setParam(k, 0); };

/** A phrase like the songs play in that part (the level trims are measured on it): [frame, note, vel, off]. */
function phrase(part, up = 0) {
  const step = Math.round((SR * 60) / 110 / 4), ons = [];
  for (let bar = 0; bar < 4; bar++) {
    const f0 = bar * 16 * step;
    if (part === "drums") {
      for (let st = 0; st < 16; st++) {
        const f = f0 + st * step;
        if (st % 4 === 0) ons.push([f, DRUM_NOTE.kick, 0.9, f + 4800]);
        if (st === 4 || st === 12) ons.push([f, DRUM_NOTE.snare, 0.8, f + 4800]);
        if (st % 2 === 0) ons.push([f, DRUM_NOTE.hat, 0.5, f + 4800]);
        if (st === 14) ons.push([f, DRUM_NOTE.open, 0.5, f + 4800]);
      }
    } else if (part === "pad" || part === "texture") {
      for (const n of [57, 60, 64]) ons.push([f0, n + up, 0.7, f0 + 16 * step - 1]);
    } else {
      const notes = part === "bass" ? [33, 33, 36, 38] : part === "keys" ? [57, 60, 64] : part === "pluck" ? [64, 67, 71, 74] : [69, 72, 76, 74];
      for (let st = 0; st < 16; st += part === "keys" ? 8 : 4) {
        const f = f0 + st * step;
        if (part === "keys") for (const n of notes) ons.push([f, n + up, 0.7, f + 7 * step]);
        else ons.push([f, notes[(st / 4) % notes.length] + up, 0.8, f + 3 * step]);
      }
    }
  }
  return { ons, total: 64 * step };
}

/**
 * Loudness (dB) and the share above 2.5 kHz at the brightest tune a song can
 * give: the worst of the phrase and the phrase an octave up (songs' melodies
 * climb that high; drums and bass stay where they are).
 */
function loudAndBright(instrument, preset, part) {
  const out = { hf: -Infinity };
  const ups = part === "drums" || part === "bass" ? [0] : [0, 12];
  for (const [bright, up] of [[false, 0], ...ups.map((u) => [true, u])]) {
    const s = synth(instrument, preset);
    if (bright) {
      const base = {};
      for (const id of KIT_READS[instrument]) base[id] = s.getParam(id);
      for (const [k, v] of Object.entries(kitParams(instrument, (id) => base[id] ?? 0, { bright: TUNE_MAX, grit: TUNE_MAX, width: TUNE_MAX }))) s.setParam(k, v);
    }
    dry(s);
    const { ons, total } = phrase(part, up);
    const [L, R] = play(s, ons, total);
    s.destroy();
    const a = Math.exp((-2 * Math.PI * 2500) / SR), lp = [0, 0, 0, 0];
    let all = 0, hi = 0, peak = 0;
    for (let i = 0; i < total; i++) {
      let x = (L[i] + R[i]) * 0.5;
      all += x * x;
      peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
      for (let k = 0; k < 4; k++) { lp[k] = x + a * (lp[k] - x); x -= lp[k]; }
      hi += x * x;
    }
    if (bright) out.hf = Math.max(out.hf, 10 * Math.log10(Math.max(hi, 1e-15) / Math.max(all, 1e-12)));
    else { out.db = 10 * Math.log10(Math.max(all / total, 1e-15)); out.peak = peak; }
  }
  out.hfNote = part === "drums" || part === "bass" ? -Infinity : sweep(instrument, preset, part);
  return out;
}

/**
 * The brightest single note (or chord) across the part's whole range, at the
 * brightest tune: some sounds (a formant filter, a resonant body) peak at
 * particular pitches that a phrase can miss, and a song may sit on one.
 */
function sweep(instrument, preset, part) {
  const s = synth(instrument, preset);
  const base = {};
  for (const id of KIT_READS[instrument]) base[id] = s.getParam(id);
  for (const [k, v] of Object.entries(kitParams(instrument, (id) => base[id] ?? 0, { bright: TUNE_MAX, grit: TUNE_MAX, width: TUNE_MAX }))) s.setParam(k, v);
  dry(s);
  const chord = part === "keys" || part === "pad" || part === "texture";
  const [lo, hi] = part === "lead" ? [60, 88] : part === "pluck" ? [55, 86] : [48, 76];
  const LEN = Math.round(SR * (chord ? 0.9 : 0.5)), roots = [];
  for (let n = lo; n <= hi; n += 1) roots.push(n);
  const ons = [];
  roots.forEach((n, i) => { for (const m of chord ? [n, n + 4, n + 7] : [n]) ons.push([i * LEN, m, 0.8, i * LEN + Math.round(LEN * 0.8)]); });
  const [L, R] = play(s, ons, roots.length * LEN + SR);
  s.destroy();
  let worst = -Infinity;
  const a = Math.exp((-2 * Math.PI * 2500) / SR);
  for (let i = 0; i < roots.length; i++) {
    const lp = [0, 0, 0, 0];
    let all = 0, hiE = 0;
    for (let k = i * LEN; k < (i + 1) * LEN; k++) {
      let x = (L[k] + R[k]) * 0.5;
      all += x * x;
      for (let j = 0; j < 4; j++) { lp[j] = x + a * (lp[j] - x); x -= lp[j]; }
      hiE += x * x;
    }
    if (all > 1e-9) worst = Math.max(worst, 10 * Math.log10(Math.max(hiE, 1e-15) / all));
  }
  return worst;
}

// The fingerprint: single notes (or each drum), dry, through 18 log-spaced bands,
// with the note's level at five moments after it starts.
const BANDS = Array.from({ length: 19 }, (_, i) => 60 * Math.pow(10000 / 60, i / 18));
const FP_N = 2048;
const hann = Float32Array.from({ length: FP_N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FP_N));
function spectrum(x, at) {
  const re = new Float64Array(FP_N), im = new Float64Array(FP_N);
  for (let i = 0; i < FP_N; i++) re[i] = (x[at + i] || 0) * hann[i];
  for (let i = 1, j = 0; i < FP_N; i++) { let bit = FP_N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
  for (let len = 2; len <= FP_N; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < FP_N; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  const bands = new Float64Array(18);
  for (let k = 1; k < FP_N / 2; k++) {
    const hz = (k * SR) / FP_N, p = re[k] * re[k] + im[k] * im[k];
    for (let b = 0; b < 18; b++) if (hz >= BANDS[b] && hz < BANDS[b + 1]) { bands[b] += p; break; }
  }
  return bands;
}
function fingerprint(instrument, preset, part) {
  const s = synth(instrument, preset);
  dry(s);
  const notes = part === "drums" ? [DRUM_NOTE.kick, DRUM_NOTE.snare, DRUM_NOTE.hat, DRUM_NOTE.open, 41, 45] : part === "bass" ? [33, 40] : part === "lead" ? [69, 76] : part === "pluck" ? [64, 72] : [57, 64];
  const LEN = Math.round(SR * 1.6), GATE = Math.round(SR * (part === "drums" ? 0.1 : 0.7));
  const ons = notes.map((n, i) => [i * LEN, n, 0.8, i * LEN + GATE]);
  const [L, R] = play(s, ons, notes.length * LEN);
  s.destroy();
  const x = L.map((v, i) => (v + R[i]) * 0.5);
  const fp = [];
  for (let i = 0; i < notes.length; i++) {
    const t0 = i * LEN;
    const spec = new Float64Array(18);
    for (const off of [0.03, 0.15, 0.4]) { const b = spectrum(x, t0 + Math.round(off * SR)); for (let k = 0; k < 18; k++) spec[k] += b[k]; }
    const tot = spec.reduce((a, b) => a + b, 0) || 1e-12;
    for (let k = 0; k < 18; k++) fp.push(Math.sqrt(spec[k] / tot) * 2);
    // Envelope: level at 20, 100, 300, 700 and 1300 ms relative to the loudest, in dB / 30.
    const lv = [0.02, 0.1, 0.3, 0.7, 1.3].map((t) => { let a = 0; const at = t0 + Math.round(t * SR); for (let k = 0; k < 1024; k++) a += (x[at + k] || 0) ** 2; return a; });
    const top = Math.max(...lv, 1e-15);
    for (const v of lv) fp.push(Math.max(-60, 10 * Math.log10(Math.max(v, 1e-15) / top)) / 30);
  }
  return fp;
}
const distance = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length) * 10;

// ---------------------------------------------------------------- designing

if (process.argv.includes("--calibrate")) {
  // How far apart the factory presets are: known near-copies (Marimba, Kalimba, Vibes) set the line.
  for (const [part, instrument] of [["drums", "Pulsar"], ["bass", "Undertow"], ["keys", "Prism"], ["pluck", "Driftwood"], ["texture", "Tangle"]]) {
    const list = index[instrument].map((e) => ({ name: e.name, fp: fingerprint(instrument, factory(instrument, e.name), part) }));
    for (const a of list) {
      let best = null, bd = Infinity;
      for (const b of list) if (b !== a) { const d = distance(a.fp, b.fp); if (d < bd) { bd = d; best = b.name; } }
      console.log(`${instrument.padEnd(9)} ${a.name.padEnd(16)} nearest ${best.padEnd(16)} ${bd.toFixed(2)}`);
    }
  }
  process.exit(0);
}
// Turned away after the app's full tone check (tools/tone_check.gd --all) found them
// a little bright on some songs' highest notes, which the phrases here don't reach.
const TOO_BRIGHT_ON_SONGS = new Set(["Ripple Tine"]);
// Families left out: the Voice leads' formants sit right in the 2-3 kHz band, so on
// some songs' high notes they glare however dark the rest is made (tried 2026-11-28).
const SKIP_FAMILIES = new Set(["Voice"]);
const NEAR = Number(process.argv.find((a) => a.startsWith("--near="))?.slice(7) || 0.6); // closer than this is a near-copy (Marimba and Kalimba are 0.51 apart)
const ATTEMPTS = 6;
const kept = []; // {part, family, name, energy, instrument, params, description, from, fp, trim}
const turnedAway = [];
const baseDb = {};
for (const part of Object.keys(INSTRUMENT_OF)) baseDb[part] = loudAndBright(INSTRUMENT_OF[part], factory(INSTRUMENT_OF[part], BASE_PRESET[part]), part).db;
// The factory presets the songs keep come first: the new ones must not copy them.
for (const [part, names] of Object.entries(KEEP)) {
  for (const name of names) {
    const instrument = INSTRUMENT_OF[part], json = factory(instrument, name);
    const m = loudAndBright(instrument, json, part);
    const energy = { "Classic Eight": 0.5, "Boom Bap": 0.5, "Deep House": 0.65, "Lo-Fi Dust": 0.3, "Hand Toms": 0.35, "Deep Current": 0.5, "Riptide Pluck": 0.6, "Sub Floor": 0.35, "Acid Tide": 0.8, "Hollow Reed": 0.4, "Wobble Deep": 0.7,
      "Prism Keys": 0.5, "Glass EP": 0.4, "Drawbar Drift": 0.7, "Comet Tail": 0.6, "Talking Lead": 0.5, "Aurora Pad": 0.4, "Glass Choir": 0.3, "Dust Halo": 0.3, "Nylon Pluck": 0.5, "Steel Harp": 0.6,
      "Muted Pluck": 0.55, "Marimba": 0.45, "Temple Bell": 0.2, "Glass Drops": 0.3, "Drone Garden": 0.25, "Basic Voice": 0.5, "FM Bell": 0.4 }[name] ?? 0.5;
    kept.push({ part, family: "SynthKit", name, energy, instrument, factory: true, fp: fingerprint(instrument, json, part), trim: Math.round((baseDb[part] - m.db) * 10) / 10, hf: m.hf });
  }
}
const names = new Set([...Object.values(index).flat().map((e) => e.name)]);
for (const { instrument, families, shape } of SYNTHS) {
  families.forEach(([noun, part, eOff, description, design], fi) => {
    for (const song of profiles) {
      const name = `${song.words[fi]} ${noun}`;
      if (names.has(name)) throw new Error(`name ${name} is taken`);
      let done = null, why = "";
      if (SKIP_FAMILIES.has(noun)) { turnedAway.push({ instrument, part, name, why: "family left out (formants too bright on high notes)" }); continue; }
      if (TOO_BRIGHT_ON_SONGS.has(name)) { turnedAway.push({ instrument, part, name, why: "too bright on some songs' high notes (tone_check --all)" }); continue; }
      for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) {
        const r = seeded(hash(`${name}|${attempt}`));
        // Later attempts spread wider: a range [lo, hi] grows by up to 60%.
        const widen = 1 + attempt * 0.12;
        const rr = (lo, hi) => { const mid = (lo + hi) / 2, half = ((hi - lo) / 2) * widen; return r3(mid - half + r() * 2 * half); };
        const raw = design(song, rr);
        const params = instrument === "Tangle" ? shape(song, raw) : tidy(shape(song, raw, part));
        // Ranges may have widened past what the knobs allow: the engine clamps, so keep what it keeps.
        const preset = { name, params };
        const m = loudAndBright(instrument, preset, part);
        if (!(m.db > -70)) { why = "silent"; continue; }
        if (m.hf > LIMIT[part] - MARGIN[part]) { why = `too bright (${m.hf.toFixed(1)} dB above 2.5 kHz)`; continue; }
        if (m.hfNote > LIMIT[part] + NOTE_SLACK[part]) { why = `too bright on one note (${m.hfNote.toFixed(1)} dB above 2.5 kHz)`; continue; }
        const fp = fingerprint(instrument, preset, part);
        let nearest = null, nd = Infinity;
        for (const k of kept) if (k.instrument === instrument && k.part === part) { const d = distance(fp, k.fp); if (d < nd) { nd = d; nearest = k.name; } }
        if (nd < NEAR) { why = `a near-copy of ${nearest} (${nd.toFixed(2)})`; continue; }
        done = { part, family: noun, name, instrument, params, description: `${description[0].toUpperCase()}${description.slice(1)}. Inspired by ${song.title}.`, from: song.title,
          energy: r3(clamp(song.energy + eOff, 0.1, 0.9)), fp, trim: clamp(Math.round((baseDb[part] - m.db) * 10) / 10, -30, 30), hf: m.hf, nearest, nd };
      }
      if (done) { kept.push(done); names.add(name); } else turnedAway.push({ instrument, part, name, why });
    }
  });
}

// ---------------------------------------------------------------- report and write

for (const part of Object.keys(INSTRUMENT_OF)) {
  const list = kept.filter((k) => k.part === part);
  console.log(`\n${part} (${INSTRUMENT_OF[part]}): ${list.filter((k) => !k.factory).length} new + ${list.filter((k) => k.factory).length} kept from the factory`);
  for (const k of list) console.log(`  ${(k.family).padEnd(14)} ${k.name.padEnd(22)} energy ${k.energy.toFixed(2)}  trim ${k.trim.toFixed(1).padStart(5)}  above 2.5k ${k.hf.toFixed(1)}${k.nearest ? `  nearest ${k.nearest} ${k.nd.toFixed(2)}` : ""}`);
}
console.log(`\nturned away ${turnedAway.length}:`);
for (const t of turnedAway) console.log(`  ${t.instrument.padEnd(9)} ${t.name.padEnd(22)} ${t.why}`);
const fresh = kept.filter((k) => !k.factory);
console.log(`\n${fresh.length} new presets kept, ${turnedAway.length} turned away`);

if (!DRY) {
  const presets = {};
  for (const k of fresh) (presets[k.instrument] ||= []).push({ format: 1, instrument: k.instrument, name: k.name, description: k.description, author: "MusicBeaconXR", family: k.family, part: k.part, from: k.from, params: k.params });
  writeFileSync(path("data/beacon_presets.json"), JSON.stringify({ format: 1, about: "SynthKit presets designed for beacon music (web/tools/design_presets.mjs)", presets }));
  const catalog = {};
  for (const part of ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]) {
    catalog[part] = kept.filter((k) => k.part === part).map((k) => [k.name, k.family, k.energy, k.trim, k.factory ? "factory" : "beacon"]);
  }
  writeFileSync(path("data/kit_catalog.json"), JSON.stringify(catalog, null, 1));
  writeFileSync(path("web/src/kitcatalog.js"), `// What songs choose their SynthKit sounds from, per part: [preset name, family,\n// energy it suits, level trim dB, where it lives ("factory": SynthKit's own\n// presets; "beacon": data/beacon_presets.json)]. Written by\n// web/tools/design_presets.mjs, with the app's copy in data/kit_catalog.json.\nexport const KIT_CATALOG = ${JSON.stringify(catalog, null, 1)};\n`);
  console.log("wrote data/beacon_presets.json, data/kit_catalog.json, web/src/kitcatalog.js");
}
