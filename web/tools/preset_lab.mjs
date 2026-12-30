// What the preset design tools share (design_presets.mjs, design_new_sounds.mjs):
// playing a candidate on SynthKit's own engine, how loud and how bright it is,
// its timbre fingerprint, and writing the lists of presets songs choose from.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { kitParams, KIT_READS, TUNE_MAX } from "../src/kitsounds.js";
import { DRUM_NOTE, BASE_PRESET } from "../src/kit/kitplayer.js";
import { toSynth } from "../src/kit/parammap.js";
import { generateSong, SAMPLE_CHOICES } from "../src/song.js";
import { LOW_HZ, FLOOR_HZ, LOW_WAVES, sampled } from "../src/ranges.js";
import { kWeight, sampler, programOf, inParallel } from "./render_song.mjs";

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

// ---------------------------------------------------------------- the notes a bass sound can play

/** A tone this far under a sound's loudest one (dB) is still part of what's heard as its pitch and its pulse. */
const HEARD = -10;
/** A bass whose lowest tone is above this (G3) stops sounding like a bass. */
const BASS_TOP = 55;
/** The notes tried, every third one; what's between is read off the line joining them. */
const TRIED = Array.from({ length: 21 }, (_, i) => 21 + i * 3);
const mono = ([L, R]) => L.map((v, i) => (v + R[i]) * 0.5);
const noteHz = (m) => 440 * 2 ** ((m - 69) / 12);

/** One held note: how strong the tones two and one octaves under it are against the loudest (dB), and how long it sounds (seconds, up to one). */
function under(make, note) {
  const DOWN = 8, sr = SR / DOWN, s = make(), whole = mono(play(s, [[0, note, 0.85, SR]], SR));
  s.destroy();
  const x = whole.slice(SR * 0.05), y = Float64Array.from({ length: Math.floor(x.length / DOWN) }, (_, i) => { let a = 0; for (let k = 0; k < DOWN; k++) a += x[i * DOWN + k]; return a; });
  const power = [0.25, 0.5, 1, 1.5, 2, 3, 4].map((k) => {
    let best = 0;
    for (let c = -3; c <= 3; c++) { // a detuned oscillator sits a few cents off
      const w = (2 * Math.PI * noteHz(note) * k * 2 ** ((c * 7) / 1200)) / sr;
      let a = 0, b = 0;
      for (let i = 0; i < y.length; i++) { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / y.length); a += h * y[i] * Math.cos(w * i); b += h * y[i] * Math.sin(w * i); }
      best = Math.max(best, a * a + b * b);
    }
    return best;
  });
  const top = Math.max(...power, 1e-12), rms = [];
  for (let f = 0; f + 2400 <= whole.length; f += 2400) rms.push(whole.slice(f, f + 2400).reduce((a, v) => a + v * v, 0));
  const loud = Math.max(...rms), last = rms.findLastIndex((v) => v > loud / 16); // 12 dB down
  return { two: 10 * Math.log10(power[0] / top + 1e-9), one: 10 * Math.log10(power[1] / top + 1e-9), rings: (last + 1) * 0.05 };
}

/** How much of one note (or chord) is above 2.5 kHz (dB), at the brightest a song can make the sound. */
function noteBright(make, note) {
  const s = make(true), x = mono(play(s, [note].flat().map((n) => [0, n, 0.85, SR * 0.4]), SR * 0.5)), a = Math.exp((-2 * Math.PI * 2500) / SR), lp = [0, 0, 0, 0];
  s.destroy();
  let all = 0, hi = 0;
  for (let v of x) { all += v * v; for (let k = 0; k < 4; k++) { lp[k] = v + a * (lp[k] - v); v -= lp[k]; } hi += v * v; }
  return 10 * Math.log10(Math.max(hi, 1e-15) / Math.max(all, 1e-12));
}

/** Loudness (K-weighted, dB) of a low riff of short and longer notes, `up` octaves higher. */
function riffLoudness(make, up) {
  const ons = [33, 40, 36, 45, 38, 43, 33, 40].map((n, i) => [i * 12000, n + 12 * up, 0.8, i * 12000 + (i % 3 === 2 ? 11000 : 6000)]);
  const s = make(), x = kWeight(Float32Array.from(mono(play(s, ons, 8 * 12000))));
  s.destroy();
  return 10 * Math.log10(Math.max(x.reduce((a, v) => a + v * v, 0) / x.length, 1e-15));
}

/** What measureRange() reads its limits from, per note tried: the worst of `makers`. */
export function rangeData(makers, sampled = false) {
  return TRIED.map((note) => {
    const at = makers.map((m) => under(m, note));
    return { note, two: Math.max(...at.map((a) => a.two)), one: Math.max(...at.map((a) => a.one)), rings: Math.min(...at.map((a) => a.rings)), bright: sampled ? -99 : Math.max(...makers.map((m) => noteBright(m, note))) };
  });
}

/**
 * The written notes (MIDI) a bass sound can play (src/ranges.js uses them):
 *   short  the lowest for any note, however short: its lowest strong tone is E1 or higher
 *   held   the lowest for a note held long enough to be heard as a pitch
 *   high   the highest before it stops sounding like a bass or gets too bright
 *   up     dB that keep a line as loud one octave above where basses are written, and two
 * `makers` make the synth (with true: at the brightest tune a song can give it);
 * `recorded` is the lowest and highest note recorded, for a sampled bass.
 */
export function measureRange(makers, recorded = null) {
  const data = rangeData(makers, !!recorded), at = (n, k) => { const i = clamp(Math.floor((n - TRIED[0]) / 3), 0, TRIED.length - 2); return lerp(data[i][k], data[i + 1][k], (n - TRIED[i]) / 3); };
  // Averaged over a few notes, so one odd note doesn't set the limit.
  const near = (n, k) => { const ns = [-3, 0, 3].map((d) => clamp(n + d, TRIED[0], TRIED.at(-1))); return ns.reduce((a, m) => a + at(m, k), 0) / 3; };
  const lowest = (n) => (near(n, "two") > HEARD ? n - 24 : near(n, "one") > HEARD ? n - 12 : n);
  const top = TRIED.at(-1), from = (ok) => { let n = top; while (n > TRIED[0] && ok(n - 1)) n--; return n; };
  let short = from((n) => noteHz(lowest(n)) >= LOW_HZ), held = from((n) => noteHz(lowest(n)) >= FLOOR_HZ && noteHz(lowest(n)) * at(n, "rings") >= LOW_WAVES), high = short;
  while (high < top && lowest(high + 1) <= BASS_TOP && at(high + 1, "bright") <= LIMIT.bass + 1) high++;
  if (recorded) { // a recording played far from its own pitch sounds wrong
    short = Math.max(short, recorded[0] - 2);
    held = Math.max(held, recorded[0] - 2);
    high = Math.min(high, recorded[1] + 3);
  }
  if (recorded) return { short, held: Math.min(held, short), high, up: [0, 0] }; // recordings are matched note by note already
  const loud = makers.map((m) => [0, 1, 2].map((up) => riffLoudness(m, up)));
  return { short, held: Math.min(held, short), high, up: [1, 2].map((k) => Math.round((loud.reduce((a, l) => a + l[0] - l[k], 0) / makers.length) * 10) / 10) };
}

/** What plays a preset for measureRange(). */
const maker = (inst, preset, params = null) => (brightest = false, reverb = false) => {
  const s = synth(inst, preset);
  if (params) for (const [id, v] of Object.entries(params)) s.setParam(id, v);
  else if (brightest) {
    const base = Object.fromEntries(KIT_READS[inst].map((id) => [id, s.getParam(id)]));
    for (const [id, v] of Object.entries(kitParams(inst, (k) => base[k] ?? 0, { bright: TUNE_MAX, grit: TUNE_MAX, width: TUNE_MAX }))) s.setParam(id, v);
  }
  if (!reverb) dry(s);
  return s;
};
/** Everything that can play the bass: [name, makers, recorded?]. "" is the base sound with the settings of songs that chose none. */
export function bassSounds({ presets, catalog }) {
  const out = catalog.bass.map(([name, , , , where, on]) => {
    const inst = on || INSTRUMENT_OF.bass;
    return [name, [maker(inst, where === "beacon" ? presets[inst].find((p) => p.name === name) : factory(inst, name))]];
  });
  const base = factory(INSTRUMENT_OF.bass, BASE_PRESET.bass);
  out.push(["", [0, 1, 2, 3, 4, 5].map((k) => maker(INSTRUMENT_OF.bass, base, toSynth("bass", generateSong(`base bass:${k}`).tracks.bass.params)))]);
  for (const id of SAMPLE_CHOICES.bass) {
    const roots = programOf(id)?.zones.map((z) => z.root);
    out.push([`sample:${id}`, roots && [() => sampler(id).s], roots && [Math.min(...roots), Math.max(...roots)]]);
  }
  return out;
}

// ------------------------------------------- the notes the other parts' sounds can play

/**
 * Where the other parts' sounds stop working, in written notes (MIDI):
 *   low, high  the ends of the part's own register. The lead's low end keeps it
 *              out of the chords; its high end and the pluck's are the ones
 *              foldIntoRange() has always kept.
 *   floor      the lowest a sound's lowest strong tone may be, whatever note is
 *              written: E2, 82 Hz. Under it is the bass's octave, where a second
 *              part is mud. The lead's is its low end: no lead sounds an octave under.
 */
export const PART_LIMITS = {
  keys: { low: 48, high: 84, floor: 40 }, lead: { low: 52, high: 86, floor: 52 }, pluck: { low: 48, high: 91, floor: 40 },
  texture: { low: 36, high: 84, floor: 40 }, pad: { low: 48, high: 79, floor: 40 },
};
/** The middle of each part's register, for how loud a sound is when it's at its best. */
const MIDDLE = { keys: [55, 72], lead: [62, 79], pluck: [62, 82], texture: [52, 70], pad: [55, 72] };
/** A note this much quieter (dB, K-weighted) than the sound's middle is thin: less than half as loud to the ear. */
const THIN = 12;
/** A recording may be played this far (semitones) above or below its own pitch: a fourth. Between two of its recordings an instrument already goes further (the horn's, a fifth). */
const STRETCH = 5;
const NOTES = Array.from({ length: 23 }, (_, i) => 33 + i * 3);
/** A chord as the keys and the pad play it, from its lowest note. */
const CHORD = [0, 4, 7];

/** The range of one sound of a part other than the bass, as measureRange(). `make` as there; `recorded`: the lowest and highest note recorded. */
export function partRange(role, make, recorded = null) {
  const lim = PART_LIMITS[role], chords = role === "keys" || role === "pad";
  const data = NOTES.map((note) => {
    const s = make(), x = kWeight(Float32Array.from(mono(play(s, [[0, note, 0.8, SR * 0.5]], SR * 0.6))));
    s.destroy();
    return { ...(recorded ? {} : under(make, note)), loud: 10 * Math.log10(x.reduce((a, v) => a + v * v, 0) / x.length + 1e-15), bright: recorded ? -99 : noteBright(make, chords ? CHORD.map((c) => note + c) : note) };
  });
  const at = (n, k) => { const i = clamp(Math.floor((n - NOTES[0]) / 3), 0, NOTES.length - 2); return lerp(data[i][k], data[i + 1][k], (n - NOTES[i]) / 3); };
  const near = (n, k) => [-3, 0, 3].reduce((a, d) => a + at(clamp(n + d, NOTES[0], NOTES.at(-1)), k), 0) / 3;
  const lowest = (n) => (recorded ? n : near(n, "two") > HEARD ? n - 24 : near(n, "one") > HEARD ? n - 12 : n);
  const [a, b] = MIDDLE[role], mids = data.filter((_, i) => NOTES[i] >= a && NOTES[i] <= b).map((d) => d.loud).sort((x, y) => x - y), full = mids[mids.length >> 1] - THIN;
  const lows = (n) => n >= lim.low && lowest(n) >= lim.floor && near(n, "loud") > full;
  // A chord's top note is seven above the note its brightness was measured from.
  const highs = (n) => n <= lim.high && at(n - (chords ? 7 : 0), "bright") <= LIMIT[role] + NOTE_SLACK[role] && near(n, "loud") > full;
  let low = Math.round((a + b) / 2), high = low;
  while (!lows(low) && low < lim.high) low++;
  while (lows(low - 1)) low--;
  high = Math.max(high, low);
  while (highs(high + 1)) high++;
  if (recorded) { low = Math.max(low, recorded[0] - STRETCH); high = Math.min(high, recorded[1] + STRETCH); }
  return { short: low, held: low, high, up: [0, 0] };
}

/**
 * How a sound of the keys, plucks or textures lives on, from one note in the
 * middle of its part (the keys: a chord) held two seconds with the sound's own
 * reverb: [seconds until it's within 3 dB of its loudest, dB under that at the
 * end of the hold, seconds from the release until it's 20 dB down (5 = longer)].
 * One that is still near its loudest at the end of the hold, or takes its time
 * to get there, fills a song as a pad does. Only stored: nothing uses it yet.
 */
export function soundTail(role, make) {
  const mid = { keys: 60, pluck: 72, texture: 60 }[role], s = make(false, true);
  const x = mono(play(s, (role === "keys" ? CHORD.map((c) => mid + c) : [mid]).map((m) => [0, m, 0.8, SR * 2]), SR * 7)), F = SR / 20;
  s.destroy();
  const env = Array.from({ length: 140 }, (_, i) => { let a = 0; for (let k = i * F; k < (i + 1) * F; k++) a += x[k] ** 2; return 10 * Math.log10(a / F + 1e-15); });
  const top = Math.max(...env.slice(0, 40)), gone = env.findIndex((v, i) => i >= 40 && v < top - 20), r2 = (v) => Math.round(v * 100) / 100;
  return [r2(env.findIndex((v) => v > top - 3) / 20), Math.round(env.slice(34, 40).reduce((a, v) => a + v, 0) / 6 - top), r2(gone < 0 ? 5 : (gone - 40) / 20)];
}

/** The parts whose sounds have a tail measured (soundTail). */
const TAILS = ["keys", "pluck", "texture"];
let bassMakers = null;
/** Measures one sound, {part, name}: {range, tail}. measure_ranges.mjs runs these side by side. */
export function measureSound({ part, name }, lists) {
  const id = name.startsWith("sample:") && name.slice(7), roots = id && programOf(id)?.zones.map((z) => z.root), recorded = roots && [Math.min(...roots), Math.max(...roots)];
  if (id && !roots) return null; // no sample pack here
  if (part === "bass") {
    bassMakers ??= new Map(bassSounds(lists).map(([n, ...how]) => [n, how]));
    return { range: measureRange(...bassMakers.get(name)) };
  }
  const [, , , , where, on] = lists.catalog[part].find((e) => e[0] === name) || [], inst = on || INSTRUMENT_OF[part];
  const make = id ? () => sampler(id).s : maker(inst, where === "beacon" ? lists.presets[inst].find((p) => p.name === name) : factory(inst, name));
  return { range: partRange(part, make, recorded || null), tail: TAILS.includes(part) ? soundTail(part, make) : undefined };
}
/** The note range of every sound of every part but the drums ("" = the bass's base sound), and the tails: {ranges, tails}. Without the sample pack, recorded instruments keep what they have. */
export async function measureSounds(lists) {
  const jobs = PARTS.slice(1).flatMap((part) => [...lists.catalog[part].map((e) => e[0]), ...(part === "bass" ? [""] : []), ...new Set((SAMPLE_CHOICES[part] || []).map(sampled))].map((name) => ({ part, name })));
  const got = await inParallel(new URL("measure_ranges.mjs", import.meta.url), jobs, { tool: "measure_ranges", lists }), ranges = {}, tails = {};
  jobs.forEach(({ part, name }, i) => {
    const range = got[i] ? got[i].range : lists.catalog.ranges?.[part]?.[name], tail = got[i] ? got[i].tail : lists.catalog.tails?.[part]?.[name];
    if (range) (ranges[part] ||= {})[name] = range;
    if (tail) (tails[part] ||= {})[name] = tail;
  });
  return { ranges, tails };
}

// ---------------------------------------------------------------- the lists

export const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
const json = (rel) => JSON.parse(readFileSync(path(rel), "utf-8"));
/**
 * The presets and the catalog as they are now: {presets: {instrument: [...]}, catalog: {part: [...], ranges, tails}}.
 * writeLists() measures the ranges again, so a new or changed sound always has one.
 */
export const readLists = () => ({ presets: json("data/beacon_presets.json").presets, catalog: json("data/kit_catalog.json") });
export async function writeLists({ presets, catalog: lists }) {
  const catalog = { ...Object.fromEntries(PARTS.map((p) => [p, lists[p]])), ...(await measureSounds({ presets, catalog: { ...readLists().catalog, ...lists } })) };
  writeFileSync(path("data/beacon_presets.json"), JSON.stringify({ format: 1, about: "SynthKit presets designed for beacon music (web/tools/design_presets.mjs)", presets }));
  writeFileSync(path("data/kit_catalog.json"), JSON.stringify(catalog, null, 1));
  writeFileSync(path("web/src/kitcatalog.js"), `// What songs choose their SynthKit sounds from, per part: [preset name, family,\n// energy it suits, level trim dB, where it lives ("factory": SynthKit's own\n// presets; "beacon": data/beacon_presets.json), and for sounds added later the\n// synth that plays it and the date it was added]. Written by\n// web/tools/design_presets.mjs and design_new_sounds.mjs, with the app's copy\n// in data/kit_catalog.json.\nexport const KIT_CATALOG = ${JSON.stringify(Object.fromEntries(PARTS.map((p) => [p, catalog[p]])), null, 1)};

/**
 * The written notes (MIDI) each sound can play, per part ("" = the bass's base
 * sound, "sample:<id>" = a recorded one): {short, held, high, up}, explained in
 * src/ranges.js. Measured by preset_lab.mjs measureRange() and partRange() each
 * time the lists are written.
 */
export const SOUND_RANGES = {
${Object.entries(catalog.ranges).map(([part, by]) => ` ${part}: {\n${Object.entries(by).map(([n, r]) => `  ${JSON.stringify(n)}: ${JSON.stringify(r)},`).join("\n")}\n },`).join("\n")}
};

/**
 * How each sound of the keys, plucks and textures lives on when it's held two
 * seconds: [seconds to its loudest, dB under that at the end, seconds to fade
 * after the release] (preset_lab.mjs soundTail). Not used by the choices yet.
 */
export const SOUND_TAILS = {
${Object.entries(catalog.tails).map(([part, by]) => ` ${part}: {\n${Object.entries(by).map(([n, r]) => `  ${JSON.stringify(n)}: ${JSON.stringify(r)},`).join("\n")}\n },`).join("\n")}
};
`);
  console.log("wrote data/beacon_presets.json, data/kit_catalog.json, web/src/kitcatalog.js");
}
