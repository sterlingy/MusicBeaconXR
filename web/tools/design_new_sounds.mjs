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
//   ... --skip=Prism                             # leave a synth's families out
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

// Each family: its presets as [name, energy], calm to lively, and
// design(rr, t): rr(lo, hi) draws in a range, t runs 0 (calm) to 1 (lively).
// Prism's enum numbers are listed in design_presets.mjs.
const legato = { "voice.mode": 2, "voice.priority": 2 };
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
  f.sounds.forEach(([name, energy], i) => {
    if (taken.has(name)) throw new Error(`name ${name} is taken`);
    const t = i / (f.sounds.length - 1);
    let why = "";
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const r = seeded(hash(`${name}|${attempt}`)), widen = 1 + attempt * 0.12;
      const rr = (lo, hi) => r3((lo + hi) / 2 - ((hi - lo) / 2) * widen + r() * (hi - lo) * widen);
      const params = tidy(f.design(rr, t)), preset = { name, params };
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
if (!DRY) writeLists({ presets, catalog });
