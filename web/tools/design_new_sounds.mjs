// Adds families of SynthKit sounds to the ones design_presets.mjs made, without
// touching those: new leads first (songs had two kinds), then a pad, basses and
// plucks. They are original patches; what they take from the sound matching
// work (docs/sound-matching.md) is how a kind of sound behaves: how it starts
// and fades, where its filter sits and how it moves.
//
// Each candidate goes through the same checks (preset_lab.mjs): under its
// part's never-shrill limit at the brightest tune, on every note of its range,
// not a near-copy of any sound the part has, and trimmed to the part's loudness.
//
//   node web/tools/design_new_sounds.mjs --dry   # report only
//   node web/tools/design_new_sounds.mjs         # and write the lists
//   ... --skip=Lumen                             # leave a synth's families out
//
// Running it again replaces the sounds it added before (those with a date).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BASE_PRESET } from "../src/kit/kitplayer.js";
import { factory, clamp, r3, lerp, seeded, hash, tidy, INSTRUMENT_OF, LIMIT, MARGIN, NOTE_SLACK, loudAndBright, fingerprint, distance, PARTS, readLists, writeLists } from "./preset_lab.mjs";

const ADDED = "2026-12-30";
const NEAR = 0.6, ATTEMPTS = 8; // as design_presets.mjs
const DRY = process.argv.includes("--dry");
const skip = process.argv.find((a) => a.startsWith("--skip="))?.slice(7).split(",") ?? [];

// Each family: its presets as [name, energy, its own settings?], calm to lively, and
// design(rr, t, settings): rr(lo, hi) draws in a range, t runs 0 (calm) to 1 (lively).
// Prism's enum numbers are listed in design_presets.mjs.
const legato = { "voice.mode": 2, "voice.priority": 2 };
// Short forms for the warm pads: two oscillators (wave, level, wave, level, detune, semitones), the filter and the chorus.
const o = (w1, l1, w2, l2, fine, semi = 0) => ({ "osc1.wave": w1, "osc1.level": l1, "osc2.wave": w2, "osc2.level": l2, "osc2.fine": fine, "osc2.semi": semi });
const f = (cutoff, env, attack, sustain, keytrack = 3) => ({ "filter.cutoff": cutoff, "filter.env": env, "fenv.attack": attack, "fenv.sustain": sustain, "filter.keytrack": keytrack });
const c = (rate, depth, mix) => ({ "chorus.rate": rate, "chorus.depth": depth, "chorus.mix": mix });
const FAMILIES = [
  { family: "Ribbon Lead", part: "lead", instrument: "Prism", description: "A wide, smooth lead of soft harmonics that slides between notes",
    sounds: [["Silk Ribbon", 0.3], ["Dune Ribbon", 0.42], ["Copper Ribbon", 0.54], ["Harbour Ribbon", 0.66], ["Signal Ribbon", 0.78], ["Meteor Ribbon", 0.88]],
    design: (rr, t) => ({ ...legato, "voice.glide": rr(0.08, 0.16), "a.type": 4, "a.timbre": rr(0.25, 0.45), "a.morph": rr(0.1, 0.5), "a.unison": 3, "a.detune": rr(9, 18), "b.type": 1, "b.wave": 0, "b.level": lerp(2, 4.5, t), "b.fine": rr(-9, -4),
      "f1.type": 5, "f1.cutoff": lerp(1000, 2000, t) * rr(0.9, 1.1), "f1.resonance": rr(1.5, 3), "f1.env": rr(1, 2.5), "f1.keytrack": rr(3, 4.5), "f1.drive": lerp(0.5, 3, t), "env1.attack": lerp(0.05, 0.012, t), "env1.sustain": 8.5, "env1.release": lerp(0.7, 0.3, t),
      "env2.attack": rr(0.03, 0.09), "env2.decay": rr(0.4, 0.9), "lfo1.rate": rr(4.6, 5.4), "lfo1.vibrato": rr(5, 10), "fx1.type": 1, "fx1.amount": rr(3, 5), "send.space": lerp(3, 1.5, t), "send.echo": rr(1, 2), "out.tone": rr(3400, 4600), "out.volume": 9 }) },
  { family: "Reed Lead", part: "lead", instrument: "Prism", description: "A hollow reed lead: a soft square with a little breath, plain and close",
    sounds: [["Willow Reed Lead", 0.25], ["Marsh Reed Lead", 0.37], ["Cane Reed Lead", 0.49], ["River Reed Lead", 0.6], ["Lantern Reed Lead", 0.72], ["Street Reed Lead", 0.84]],
    design: (rr, t) => ({ ...legato, "voice.glide": rr(0.02, 0.06), "a.type": 1, "a.wave": 1, "b.type": 1, "b.wave": 2, "b.level": lerp(0.5, 3, t), "b.fine": rr(3, 8), "mix.noise": rr(0.15, 0.5), "mix.sub": rr(0, 1.5),
      "f1.type": 1, "f1.cutoff": lerp(850, 1500, t) * rr(0.9, 1.1), "f1.resonance": rr(1, 3), "f1.env": rr(0.8, 2), "f1.keytrack": rr(3.5, 5.5), "env1.attack": lerp(0.05, 0.015, t), "env1.decay": rr(0.5, 1), "env1.sustain": rr(6.5, 8), "env1.release": rr(0.15, 0.35),
      "env2.attack": rr(0.01, 0.05), "env2.decay": rr(0.2, 0.5), "env2.sustain": rr(3, 5), "lfo1.rate": rr(4.8, 6), "lfo1.vibrato": rr(6, 14), "fx1.type": 1, "fx1.amount": rr(0.5, 2), "send.space": rr(2, 3.5), "send.echo": rr(0.5, 2), "out.tone": rr(3200, 4200), "out.volume": 9 }) },
  { family: "Haze Pad", part: "pad", instrument: "Prism", description: "A hazy pad of harmonics that opens quickly, then keeps drifting",
    sounds: [["Morning Haze", 0.2], ["Valley Haze", 0.33], ["Coast Haze", 0.46], ["Amber Haze", 0.58], ["City Haze", 0.7], ["Summer Haze", 0.82]],
    design: (rr, t) => ({ "voice.priority": 0, "a.type": 4, "a.timbre": rr(0.45, 0.75), "a.morph": rr(0.3, 0.6), "a.unison": 3, "a.detune": rr(14, 30), "b.type": 4, "b.coarse": 12, "b.timbre": rr(0.2, 0.4), "b.level": rr(2, 3.5), "b.fine": rr(-14, -6), "mix.sub": rr(0.5, 1.8), "mix.noise": rr(0.2, 0.8),
      "f1.type": 1, "f1.cutoff": lerp(900, 1700, t) * rr(0.9, 1.1), "f1.resonance": rr(1.5, 3.2), "f1.env": rr(1.5, 3), "f1.keytrack": rr(3, 4.5), "env1.attack": lerp(0.6, 0.12, t), "env1.decay": 2, "env1.sustain": 8.5, "env1.release": lerp(2.5, 1.2, t),
      "env2.attack": rr(0.1, 0.4), "env2.decay": rr(1.2, 2.5), "env2.sustain": rr(2.5, 4), "lfo2.rate": rr(0.12, 0.35), "mod1.src": 5, "mod1.dst": 4, "mod1.amount": rr(0.15, 0.3), "fx1.type": 1, "fx1.amount": rr(4, 6), "fx1.rate": rr(0.3, 0.6), "voice.spread": rr(6, 8), "send.space": rr(3, 5), "out.tone": rr(4000, 5200) }) },
  { family: "Engine", part: "bass", instrument: "Undertow", description: "A driven, buzzing low line that starts at once and holds steady",
    sounds: [["Harbour Engine", 0.4], ["Night Engine", 0.52], ["Tram Engine", 0.62], ["Diesel Engine", 0.72], ["Turbine Engine", 0.82], ["Rail Engine", 0.9]],
    design: (rr, t) => ({ "osc1.wave": 5, "osc1.range": 2, "osc2.wave": 2, "osc2.range": 1, "osc2.freq": rr(0.05, 0.12), "osc3.wave": 4, "osc3.freq": rr(-0.12, -0.05), "mix.osc1": 8, "mix.osc2": rr(6, 8), "mix.osc3": rr(3, 5), "mix.ext_on": 1, "mix.ext": lerp(2, 5, t),
      "filter.cutoff": lerp(320, 640, t) * rr(0.9, 1.1), "filter.emphasis": rr(3, 5), "filter.contour": rr(1.5, 3), "fenv.attack": rr(0.005, 0.03), "fenv.decay": rr(0.08, 0.2), "fenv.sustain": rr(4, 6), "lenv.decay": rr(0.2, 0.5), "lenv.sustain": rr(6, 8) }) },

  // Lumen: waves 0 Saw 1 Square 2 Pulse 3 Triangle 4 Sine; filter 0 LP24 1 LP12; LFO 0 Sine 1 Triangle 4 Random.
  // Its own reverb stays low: the mix has a shared one. Leads and basses need few voices.
  { family: "Dusk Lead", part: "lead", instrument: "Lumen", description: "A brassy lead that swells open slowly and fades long, for slow tunes",
    sounds: [["Violet Dusk", 0.18], ["Rainlit Dusk", 0.3], ["Copper Dusk", 0.42], ["Skyline Dusk", 0.54], ["Beacon Dusk", 0.66], ["Afterglow Dusk", 0.78]],
    design: (rr, t) => ({ "osc1.wave": 0, "osc2.wave": rr(0, 1) < 0.5 ? 0 : 1, "osc2.semi": 0, "osc2.fine": rr(6, 13), "osc1.level": 6.5, "osc2.level": rr(4, 6), "mix.noise": rr(0, 0.25), "mix.drift": rr(3, 6), "filter.mode": 0,
      "filter.cutoff": lerp(420, 640, t) * rr(0.9, 1.1), "filter.resonance": rr(1.5, 3.5), "filter.env": rr(2.2, 3.6), "filter.keytrack": rr(4.5, 6.5), "filter.velocity": rr(2, 4), "fenv.attack": lerp(0.3, 0.05, t), "fenv.decay": rr(0.8, 1.8), "fenv.sustain": rr(4, 6), "fenv.release": rr(0.6, 1.2),
      "aenv.attack": lerp(0.16, 0.02, t), "aenv.decay": 1.5, "aenv.sustain": rr(7, 8.5), "aenv.release": lerp(1.6, 0.6, t), "lfo.rate": rr(4.4, 5.4), "lfo.pitch": rr(0.05, 0.12), "lfo.filter": rr(0, 0.5), "voice.spread": rr(2, 4), "voice.polyphony": 3,
      "chorus.rate": rr(0.3, 0.6), "chorus.depth": rr(3, 5.5), "chorus.mix": rr(2.5, 4), "reverb.mix": lerp(2, 0.8, t), "reverb.decay": 3 }) },
  { family: "Hollow Lead", part: "lead", instrument: "Lumen", description: "A hollow pulse lead whose width keeps moving, with a pure octave above",
    sounds: [["Cavern Hollow", 0.28], ["Birch Hollow", 0.4], ["Tidal Hollow", 0.52], ["Neon Hollow", 0.64], ["Cobalt Hollow", 0.76], ["Voltage Hollow", 0.88]],
    design: (rr, t) => ({ "osc1.wave": 2, "osc1.pw": rr(0.3, 0.42), "osc2.wave": 4, "osc2.semi": 12, "osc2.fine": rr(-6, 6), "osc1.level": 7, "osc2.level": rr(1.5, 4), "mix.drift": rr(1.5, 4), "filter.mode": 1,
      "filter.cutoff": lerp(660, 900, t) * rr(0.9, 1.1), "filter.resonance": rr(1, 3), "filter.env": rr(0.8, 2), "filter.keytrack": rr(3.5, 5.5), "filter.velocity": rr(1.5, 3), "fenv.attack": rr(0.005, 0.03), "fenv.decay": rr(0.25, 0.6), "fenv.sustain": rr(3, 5), "fenv.release": 0.4,
      "aenv.attack": lerp(0.03, 0.006, t), "aenv.decay": rr(0.6, 1.2), "aenv.sustain": rr(6, 8), "aenv.release": lerp(0.6, 0.22, t), "lfo.rate": rr(0.3, 1.1), "lfo.shape": 1, "lfo.pwm": rr(3.5, 6.5), "voice.spread": rr(2, 4), "voice.polyphony": 3,
      "chorus.rate": rr(0.4, 0.8), "chorus.depth": rr(2, 4), "chorus.mix": rr(1, 3), "reverb.mix": lerp(1.8, 0.5, t), "reverb.decay": 2 }) },
  { family: "Whistle Lead", part: "lead", instrument: "Lumen", description: "A nearly pure whistle that wanders a little in pitch, like someone humming outside",
    sounds: [["Meadow Whistle", 0.15], ["Night Whistle", 0.27], ["Hillside Whistle", 0.39], ["Ferry Whistle", 0.51], ["Rooftop Whistle", 0.63], ["Station Whistle", 0.75]],
    design: (rr, t) => ({ "osc1.wave": 4, "osc2.wave": rr(0, 1) < 0.5 ? 3 : 1, "osc2.semi": 0, "osc2.fine": rr(3, 8), "osc1.level": 8.5, "osc2.level": lerp(1, 3.2, t) * rr(0.6, 1.8), "mix.noise": rr(0.2, 0.7), "mix.drift": rr(5, 8), "filter.mode": 1,
      "filter.cutoff": lerp(1000, 1700, t) * rr(0.9, 1.1), "filter.resonance": rr(0.5, 2), "filter.env": rr(0.3, 1.2), "filter.keytrack": rr(5, 7), "filter.velocity": rr(1, 3), "aenv.attack": lerp(0.09, 0.02, t) * rr(0.6, 1.4), "aenv.decay": rr(0.4, 1.5), "aenv.sustain": rr(5.5, 9), "aenv.release": lerp(0.8, 0.35, t),
      "lfo.rate": rr(4.2, 5.8), "lfo.pitch": rr(0.1, 0.22), "voice.spread": rr(1, 3), "voice.polyphony": 3, "chorus.rate": rr(0.5, 1), "chorus.depth": rr(1.5, 3.5), "chorus.mix": rr(1, 2.5), "reverb.mix": lerp(2.5, 1, t), "reverb.decay": 3 }) },
  { family: "Veil Pad", part: "pad", instrument: "Lumen", description: "A thin, silvery pad: a moving pulse under a quiet high triangle, in a wide chorus",
    sounds: [["Frost Veil", 0.18], ["River Veil", 0.31], ["Lilac Veil", 0.44], ["Paper Veil", 0.57], ["Silver Veil", 0.7], ["Sunrise Veil", 0.83]],
    design: (rr, t) => ({ "osc1.wave": rr(0, 1) < 0.6 ? 2 : 0, "osc1.pw": rr(0.25, 0.4), "osc2.wave": 3, "osc2.semi": rr(0, 1) < 0.5 ? 12 : 19, "osc2.fine": rr(4, 11), "osc1.level": 6, "osc2.level": rr(3.5, 6), "mix.noise": rr(0.1, 0.6), "mix.drift": rr(3, 6), "filter.mode": 1,
      "filter.cutoff": lerp(800, 1500, t) * rr(0.9, 1.1), "filter.resonance": rr(0.5, 2), "filter.env": rr(-1.2, 1), "filter.keytrack": rr(1.5, 3.5), "filter.velocity": 2, "fenv.attack": rr(0.3, 1), "fenv.decay": rr(1, 2.5), "fenv.sustain": 6, "aenv.attack": lerp(1.4, 0.25, t), "aenv.decay": 2, "aenv.sustain": rr(7, 8.5), "aenv.release": lerp(3, 1.4, t),
      "lfo.rate": rr(0.12, 0.45), "lfo.filter": rr(0.5, 1.8), "lfo.pwm": rr(2, 5), "voice.spread": rr(6, 9), "chorus.rate": rr(0.4, 1.2), "chorus.depth": rr(4, 6), "chorus.mix": rr(4.5, 6.5), "reverb.mix": lerp(3, 1.5, t), "reverb.decay": 4 }) },
  { family: "Tar", part: "bass", instrument: "Lumen", description: "A thick, dark low line whose filter closes as each note starts, then lets it through",
    sounds: [["Black Tar", 0.3], ["River Tar", 0.42], ["Warm Tar", 0.54], ["Heavy Tar", 0.66], ["Street Tar", 0.78], ["Molten Tar", 0.9]],
    design: (rr, t) => ({ "osc1.wave": 0, "osc2.wave": rr(0, 1) < 0.5 ? 3 : 1, "osc2.semi": rr(0, 1) < 0.35 ? -12 : 0, "osc2.fine": rr(-9, -3), "osc1.level": rr(4, 6), "osc2.level": rr(6.5, 8.5), "mix.drift": rr(2, 5), "filter.mode": 0,
      "filter.cutoff": lerp(520, 1000, t) * rr(0.9, 1.1), "filter.resonance": rr(1, 3), "filter.env": rr(-3.6, -1.8), "filter.keytrack": rr(1, 3), "filter.velocity": rr(1, 2.5), "fenv.attack": 0.002, "fenv.decay": rr(0.1, 0.25), "fenv.sustain": rr(3, 5.5), "fenv.release": 0.15, "aenv.attack": rr(0.004, 0.02), "aenv.decay": rr(0.3, 0.8), "aenv.sustain": rr(7, 9), "aenv.release": rr(0.08, 0.2),
      "voice.spread": 0, "voice.polyphony": 2, "chorus.on": 0, "reverb.mix": 0 }) },
  { family: "Bead", part: "pluck", instrument: "Lumen", description: "A small electronic pluck: a rounded blip with a pure octave inside",
    sounds: [["Moss Bead", 0.2], ["Clay Bead", 0.33], ["Tin Bead", 0.46], ["Marble Bead", 0.59], ["Amber Bead", 0.72], ["Spark Bead", 0.85]],
    design: (rr, t) => ({ "osc1.wave": rr(0, 1) < 0.5 ? 0 : 1, "osc2.wave": 4, "osc2.semi": 12, "osc2.fine": rr(0, 4), "osc1.level": rr(5, 7), "osc2.level": rr(3.5, 6.5), "mix.noise": rr(0, 0.4), "mix.drift": rr(1, 2.5), "filter.mode": rr(0, 1) < 0.5 ? 0 : 1,
      "filter.cutoff": lerp(420, 900, t) * rr(0.9, 1.1), "filter.resonance": rr(1, 3.5), "filter.env": rr(3, 5), "filter.keytrack": rr(3.5, 5.5), "filter.velocity": rr(2, 5), "fenv.attack": 0.001, "fenv.decay": rr(0.12, 0.3), "fenv.sustain": rr(0, 1), "fenv.release": 0.2, "aenv.attack": 0.002, "aenv.decay": lerp(0.9, 0.35, t), "aenv.sustain": rr(0, 1), "aenv.release": lerp(0.7, 0.25, t),
      "voice.spread": rr(4, 7), "voice.polyphony": 6, "chorus.rate": 0.6, "chorus.depth": rr(2, 4), "chorus.mix": rr(1, 3), "reverb.mix": rr(1, 2.5), "reverb.decay": 2.5 }) },
  // Warm pads, set by hand after three trial pads the user liked: slow analog-style filters, drifting
  // oscillators and a gentle chorus, from soft and dark (an octave below) to fuller and more open.
  // Their own reverb is off (the mix has a shared one; the space tune can add it) and they let go within
  // about a second, which keeps them cheaper to run than the Veil pads.
  { family: "Warm Pad", part: "pad", instrument: "Lumen", description: "A warm pad: two drifting oscillators under a slow, dark filter, in a gentle chorus",
    sounds: [
      ["Cellar Hearth", 0.15, { ...o(0, 3.5, 3, 7, 5, -12), ...f(980, 0.4, 2.4, 6, 4), "aenv.attack": 1.6, "aenv.release": 1.4, "lfo.rate": 0.07, "lfo.filter": 0.5, ...c(0.3, 3.5, 3) }],
      ["Ember Hearth", 0.22, { ...o(0, 5.5, 3, 5.5, 5, -12), ...f(820, 0.7, 2.2, 6, 4), "lfo.rate": 0.08, "lfo.filter": 0.6, ...c(0.35, 4, 3.5) }],
      ["Woollen Hearth", 0.3, { ...o(1, 4.5, 3, 7, 6), "osc1.pw": 0.5, ...f(900, 0.6, 1.8, 6, 4), "mix.drift": 7, "aenv.attack": 1.3, "lfo.rate": 0.1, "lfo.filter": 0.4, ...c(0.4, 5, 4.5) }],
      ["Harvest Hearth", 0.38, { ...o(0, 6, 0, 5.5, 8), ...f(760, 1.2, 1.6, 5), "lfo.rate": 0.11, "lfo.filter": 0.5, ...c(0.45, 4.5, 4.5) }],
      ["Cedar Hearth", 0.46, { ...o(1, 6.5, 1, 3, -5, 12), "osc1.pw": 0.5, ...f(760, 1.4, 0.9, 4, 3.5), "aenv.attack": 0.7, "aenv.release": 1.2, "lfo.rate": 0.14, "lfo.filter": 0.5, ...c(0.5, 4, 4) }],
      ["Tidal Hearth", 0.52, { ...o(1, 6, 1, 4.5, -7), "osc1.pw": 0.42, ...f(980, 0.8, 2, 6), "lfo.rate": 0.23, "lfo.pwm": 3.5, ...c(0.6, 4, 5) }],
      ["Amber Hearth", 0.6, { ...o(0, 6, 3, 5, 6, 12), ...f(900, 1, 1.2, 6, 4), "aenv.attack": 0.8, "lfo.rate": 0.12, "lfo.filter": 0.6, ...c(0.45, 5, 5) }],
      ["Copper Hearth", 0.68, { ...o(0, 6, 0, 6, 12), ...f(640, 2.8, 0.7, 3, 3.5), "filter.resonance": 1.4, "aenv.attack": 0.45, "aenv.release": 1.2, "lfo.rate": 0.16, "lfo.filter": 0.4, ...c(0.55, 5, 4.5) }],
      ["Velvet Hearth", 0.75, { ...o(2, 6, 0, 5, 7), "osc1.pw": 0.3, ...f(980, 1, 1.2, 6), "aenv.attack": 0.6, "aenv.release": 1.2, "lfo.rate": 0.3, "lfo.pwm": 4, ...c(0.7, 4.5, 5) }],
      ["Daybreak Hearth", 0.84, { ...o(0, 6.5, 0, 6, 10), ...f(900, 1.6, 0.8, 6, 3), "aenv.attack": 0.3, "aenv.release": 1.1, "voice.spread": 8, "lfo.rate": 0.18, "lfo.filter": 0.6, ...c(0.5, 5.5, 5.5) }],
    ],
    design: (rr, t, patch) => ({ "filter.mode": 0, "filter.resonance": 0.6, "filter.velocity": 1, "filter.keytrack": 3, "mix.drift": 6, "voice.spread": 6, "aenv.attack": 1.1, "aenv.decay": 2, "aenv.sustain": 8, "aenv.release": 1.2, "aenv.velocity": 2, "fenv.decay": 3, "lfo.shape": 1, "chorus.on": 1, "reverb.mix": 0, "reverb.decay": 3, ...patch }) },
];

// ----------------------------------------------------------------

const { presets, catalog } = readLists();
for (const k of Object.keys(presets)) { presets[k] = presets[k].filter((p) => !p.added); if (!presets[k].length) delete presets[k]; }
for (const p of PARTS) catalog[p] = catalog[p].filter((e) => !e[6]);

const wanted = FAMILIES.filter((f) => !skip.includes(f.instrument));
const near = {}, baseDb = {};
for (const part of new Set(wanted.map((f) => f.part))) {
  const own = INSTRUMENT_OF[part];
  baseDb[part] = loudAndBright(own, factory(own, BASE_PRESET[part]), part).db;
  near[part] = catalog[part].map(([name, , , , where]) => ({ name, fp: fingerprint(own, where === "beacon" ? presets[own].find((p) => p.name === name) : factory(own, name), part) }));
}
const taken = new Set(Object.values(JSON.parse(readFileSync(fileURLToPath(new URL("../../addons/synthkit/presets/factory/index.json", import.meta.url)), "utf-8"))).flat().map((e) => e.name));
for (const p of PARTS) for (const e of catalog[p]) taken.add(e[0]);

let kept = 0, out = 0;
for (const f of wanted) {
  console.log(`\n${f.part} · ${f.family} (${f.instrument})`);
  f.sounds.forEach(([name, energy, patch], i) => {
    if (taken.has(name)) throw new Error(`name ${name} is taken`);
    const t = i / (f.sounds.length - 1);
    let why = "";
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const r = seeded(hash(`${name}|${attempt}`)), widen = 1 + attempt * 0.12;
      const rr = (lo, hi) => r3((lo + hi) / 2 - ((hi - lo) / 2) * widen + r() * (hi - lo) * widen);
      const params = tidy(f.design(rr, t, patch)), preset = { name, params };
      const m = loudAndBright(f.instrument, preset, f.part);
      if (!(m.db > -70)) { why = "silent"; continue; }
      if (m.hf > LIMIT[f.part] - MARGIN[f.part]) { why = `too bright (${m.hf.toFixed(1)} dB above 2.5 kHz)`; continue; }
      if (m.hfNote > LIMIT[f.part] + (NOTE_SLACK[f.part] ?? 0)) { why = `too bright on one note (${m.hfNote.toFixed(1)} dB)`; continue; }
      const fp = fingerprint(f.instrument, preset, f.part);
      const [nd, nearest] = near[f.part].reduce((b, k) => { const d = distance(fp, k.fp); return d < b[0] ? [d, k.name] : b; }, [Infinity, ""]);
      if (nd < NEAR) { why = `a near-copy of ${nearest} (${nd.toFixed(2)})`; continue; }
      const trim = clamp(Math.round((baseDb[f.part] - m.db) * 10) / 10, -30, 30);
      (presets[f.instrument] ||= []).push({ format: 1, instrument: f.instrument, name, description: `${f.description}.`, author: "MusicBeaconXR", family: f.family, part: f.part, added: ADDED, params });
      catalog[f.part].push([name, f.family, energy, trim, "beacon", f.instrument, ADDED]);
      near[f.part].push({ name, fp });
      taken.add(name);
      kept++;
      console.log(`  ${name.padEnd(20)} energy ${energy.toFixed(2)}  trim ${trim.toFixed(1).padStart(5)}  peak ${m.peak.toFixed(2)}  above 2.5k ${m.hf.toFixed(1)}  one note ${m.hfNote.toFixed(1)}  nearest ${nearest} ${nd.toFixed(2)}  try ${attempt + 1}`);
      return;
    }
    out++;
    console.log(`  ${name.padEnd(20)} turned away: ${why}`);
  });
}
console.log(`\n${kept} new sounds kept, ${out} turned away`);
if (!DRY) await writeLists({ presets, catalog });
