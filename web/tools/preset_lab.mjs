// What the preset design tools share (design_presets.mjs, design_new_sounds.mjs):
// playing a candidate on SynthKit's own engine, how loud and how bright it is,
// its timbre fingerprint, and writing the lists of presets songs choose from.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { kitParams, KIT_READS, TUNE_MAX } from "../src/kitsounds.js";
import { DRUM_NOTE, BASE_PRESET } from "../src/kit/kitplayer.js";
import { toSynth } from "../src/kit/parammap.js";
import { generateSong } from "../src/song.js";
import { kWeight } from "./render_song.mjs";

export const root = new URL("../../", import.meta.url);
export const path = (rel) => fileURLToPath(new URL(rel, root));
export const KIT = new URL("addons/synthkit/", root);
export const SR = 48000;
const { SynthKitCore } = await import(new URL("web/synthkit-worklet.js", KIT).href);
const wasm = await WebAssembly.compile(readFileSync(fileURLToPath(new URL("web/synthkit.wasm", KIT))));
export const index = JSON.parse(readFileSync(fileURLToPath(new URL("presets/factory/index.json", KIT)), "utf-8"));
export const factory = (instrument, name) => {
  const e = index[instrument].find((p) => p.name === name);
  return JSON.parse(readFileSync(fileURLToPath(new URL(`presets/factory/${e.file}`, KIT)), "utf-8"));
};

// ---------------------------------------------------------------- helpers

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const r3 = (v) => Math.round(v * 1000) / 1000;
export const lerp = (a, b, t) => a + (b - a) * t;
/** 0..1 where `v` sits between lo and hi (log scale). */
export const where = (v, lo, hi) => clamp(Math.log(v / lo) / Math.log(hi / lo), 0, 1);
export function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/** Rounds every number so the files stay small. */
export const tidy = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "number" ? r3(v) : v]));

export const INSTRUMENT_OF = { drums: "Pulsar", bass: "Undertow", keys: "Prism", lead: "Prism", pad: "Prism", pluck: "Driftwood", texture: "Tangle" };

// ---------------------------------------------------------------- measuring

export const LIMIT = { drums: -8, bass: -30, keys: -22, lead: -22, pluck: -15, texture: -22, pad: -25 };
// dB under the limit, since songs play their own (sometimes higher) notes.
export const MARGIN = { drums: 2, bass: 2, keys: 2.5, lead: 2.5, pluck: 2, texture: 2, pad: 2 };
// The brightest single note may go this far over the limit (a song mixes notes; one alone shouldn't glare).
export const NOTE_SLACK = { keys: 1, lead: 1, pluck: 1, texture: 1, pad: 1 };

export function synth(instrument, preset) {
  const s = new SynthKitCore(wasm, SR, { log: () => {}, isolated: true });
  s.setInstrument(instrument);
  s.applyPreset({ format: 1, instrument, name: preset.name || "x", params: preset.params });
  if (instrument === "Prism") s.setParam("voice.quality", 0);
  return s;
}
export function play(s, ons, total) {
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
export const dry = (s) => { for (const k of ["send.space", "send.echo", "reverb.mix"]) s.setParam(k, 0); };

/** A phrase like the songs play in that part (the level trims are measured on it): [frame, note, vel, off]. */
export function phrase(part, up = 0) {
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
export function loudAndBright(instrument, preset, part) {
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
export function fingerprint(instrument, preset, part) {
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
export const distance = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length) * 10;

// ---------------------------------------------------------------- how low a bass sounds

/** A tone this far under a sound's loudest one (dB) is still part of what's heard as its pitch and its pulse. */
const HEARD = -10;
const mono = ([L, R]) => L.map((v, i) => (v + R[i]) * 0.5);
const noteHz = (m) => 440 * 2 ** ((m - 69) / 12);

/** How strong the tones two and one octaves under the note are, against the loudest tone: the average over three notes, as power. */
function under(make) {
  const sums = [0, 0], notes = [33, 43, 52], DOWN = 8, sr = SR / DOWN;
  for (const n of notes) {
    const s = make(), x = mono(play(s, [[0, n, 0.85, SR]], SR)).slice(SR * 0.05);
    s.destroy();
    const y = Float64Array.from({ length: Math.floor(x.length / DOWN) }, (_, i) => { let a = 0; for (let k = 0; k < DOWN; k++) a += x[i * DOWN + k]; return a; });
    const power = [0.25, 0.5, 1, 1.5, 2, 3, 4].map((k) => {
      let best = 0;
      for (let c = -3; c <= 3; c++) { // a detuned oscillator sits a few cents off
        const w = (2 * Math.PI * noteHz(n) * k * 2 ** ((c * 7) / 1200)) / sr;
        let a = 0, b = 0;
        for (let i = 0; i < y.length; i++) { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / y.length); a += h * y[i] * Math.cos(w * i); b += h * y[i] * Math.sin(w * i); }
        best = Math.max(best, a * a + b * b);
      }
      return best;
    });
    const top = Math.max(...power, 1e-12);
    sums[0] += power[0] / top / notes.length;
    sums[1] += power[1] / top / notes.length;
  }
  return sums;
}

/** Loudness (K-weighted, dB) of a low riff of short and longer notes, `up` octaves higher. */
function riffLoudness(make, up) {
  const ons = [33, 40, 36, 45, 38, 43, 33, 40].map((n, i) => [i * 12000, n + 12 * up, 0.8, i * 12000 + (i % 3 === 2 ? 11000 : 6000)]);
  const s = make(), x = kWeight(Float32Array.from(mono(play(s, ons, 8 * 12000))));
  s.destroy();
  return 10 * Math.log10(Math.max(x.reduce((a, v) => a + v * v, 0) / x.length, 1e-15));
}

/**
 * What the players need to keep a bass sound from playing too low (mixer.js
 * lineLift): [how many octaves under the written note its lowest strong tone
 * is, the level change in dB that keeps it as loud one octave up, and two].
 */
export function bassDepth(makers) {
  const low = [0, 0], trims = [0, 0];
  for (const make of makers) {
    under(make).forEach((v, i) => { low[i] = Math.max(low[i], v); });
    const at = riffLoudness(make, 0);
    [1, 2].forEach((up, i) => { trims[i] += (at - riffLoudness(make, up)) / makers.length; });
  }
  const heard = 10 ** (HEARD / 10), down = low[0] > heard ? 2 : low[1] > heard ? 1 : 0;
  return [down, ...trims.map((v) => Math.round(v * 10) / 10)];
}

/** bassDepth() for every bass sound in the lists, and for "": the base sound with the settings of songs that chose none. */
export function bassDepths({ presets, catalog }) {
  const out = {};
  for (const [name, , , , where, on] of catalog.bass) {
    const inst = on || INSTRUMENT_OF.bass, preset = where === "beacon" ? presets[inst].find((p) => p.name === name) : factory(inst, name);
    out[name] = bassDepth([() => synth(inst, preset)]);
  }
  const base = factory(INSTRUMENT_OF.bass, BASE_PRESET.bass);
  out[""] = bassDepth([0, 1, 2, 3, 4, 5].map((k) => {
    const params = toSynth("bass", generateSong(`base bass:${k}`).tracks.bass.params);
    return () => { const s = synth(INSTRUMENT_OF.bass, base); for (const [id, v] of Object.entries(params)) s.setParam(id, v); return s; };
  }));
  return out;
}

// ---------------------------------------------------------------- the lists

export const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
const json = (rel) => JSON.parse(readFileSync(path(rel), "utf-8"));
/**
 * The presets and the catalog as they are now: {presets: {instrument: [...]}, catalog: {part: [...], bassDepth}}.
 * writeLists() measures bassDepth again, so a new or changed bass sound always has one.
 */
export const readLists = () => ({ presets: json("data/beacon_presets.json").presets, catalog: json("data/kit_catalog.json") });
export function writeLists({ presets, catalog: lists }) {
  const catalog = { ...Object.fromEntries(PARTS.map((p) => [p, lists[p]])), bassDepth: bassDepths({ presets, catalog: lists }) };
  writeFileSync(path("data/beacon_presets.json"), JSON.stringify({ format: 1, about: "SynthKit presets designed for beacon music (web/tools/design_presets.mjs)", presets }));
  writeFileSync(path("data/kit_catalog.json"), JSON.stringify(catalog, null, 1));
  writeFileSync(path("web/src/kitcatalog.js"), `// What songs choose their SynthKit sounds from, per part: [preset name, family,\n// energy it suits, level trim dB, where it lives ("factory": SynthKit's own\n// presets; "beacon": data/beacon_presets.json), and for sounds added later the\n// synth that plays it and the date it was added]. Written by\n// web/tools/design_presets.mjs and design_new_sounds.mjs, with the app's copy\n// in data/kit_catalog.json.\nexport const KIT_CATALOG = ${JSON.stringify(Object.fromEntries(PARTS.map((p) => [p, catalog[p]])), null, 1)};

/**
 * How low each bass sound plays ("" = the base sound): [octaves under the
 * written note, dB to add when it's moved one octave up, dB for two]. Measured
 * by preset_lab.mjs bassDepth() each time the lists are written.
 */
export const BASS_DEPTH = {
${Object.entries(catalog.bassDepth).map(([n, d]) => ` ${JSON.stringify(n)}: ${JSON.stringify(d).replaceAll(",", ", ")},`).join("\n")}
};
`);
  console.log("wrote data/beacon_presets.json, data/kit_catalog.json, web/src/kitcatalog.js");
}
