// Renders songs offline as the website plays them alone at a beacon: the full
// form, SynthKit's instruments and, unless --no-samples, the orchestral samples.
// Measures each part's loudness (K-weighted, as LUFS does) and can write a WAV.
//
//   node web/tools/render_song.mjs --balance            every grid song: how loud each part is
//   node web/tools/render_song.mjs --balance --no-samples 0 4 9
//   node web/tools/render_song.mjs --wav=<folder> 4     a WAV of grid song 4
//   node web/tools/render_song.mjs --songs=<file.json>  another song pack
//
// Other tools import renderStems() and mixStems().
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { blend, padChord, padBends, stepEvents, Harmony } from "../src/mixer.js";
import { NoteBends } from "../src/bends.js";
import { sampled } from "../src/ranges.js";
import { songPosition, totalBars } from "../src/form.js";
import { sampledTrim } from "../src/songmix.js";
import { kitParams, KIT_READS, kitTrim, kitInstrument } from "../src/kitsounds.js";
import { BASE_PRESET, DRUM_NOTE, KIT_GAIN_DB, padGain } from "../src/kit/kitplayer.js";
import { toSynth } from "../src/kit/parammap.js";
import { FX_PARTS, QUALITY, mixFx } from "../src/mixfx.js";

const ROOT = new URL("../../", import.meta.url), KIT = new URL("addons/synthkit/", ROOT);
const json = (u) => JSON.parse(readFileSync(u, "utf-8"));
export const { SynthKitCore, MixFxCore } = await import(new URL("web/synthkit-worklet.js", KIT).href);
export const wasm = await WebAssembly.compile(readFileSync(new URL("web/synthkit.wasm", KIT)));
const factory = json(new URL("presets/factory/index.json", KIT)), beacon = json(new URL("data/beacon_presets.json", ROOT)).presets;
const SAMPLES = new URL("web/samples/web/", ROOT);
export const SR = 48000;
export const db = (x) => 10 * Math.log10(Math.max(x, 1e-15));

export function presetFor(inst, name) {
  return (beacon[inst] || []).find((p) => p.name === name) || json(new URL(`presets/factory/${factory[inst].find((p) => p.name === name).file}`, KIT));
}

const programs = new Map();
/** A sample program's description (null without the pack). */
export function programOf(id) {
  if (!programs.has(id)) programs.set(id, existsSync(new URL(`${id}/program.json`, SAMPLES)) ? json(new URL(`${id}/program.json`, SAMPLES)) : null);
  return programs.get(id);
}
/** A Sampler with a program loaded, and the level that matches it to its synth (null without the pack). */
export function sampler(id) {
  const prog = programOf(id);
  if (!prog) return null;
  const s = new SynthKitCore(wasm, SR, { log: () => {}, isolated: true });
  s.setInstrument("Sampler");
  s.samplerBegin();
  for (const z of prog.zones) s.samplerAddOgg(readFileSync(new URL(`${id}/${z.file}`, SAMPLES)), { ...z, loopStart: z.loop_start, loopEnd: z.loop_end });
  s.samplerCommit();
  for (const [k, v] of Object.entries(prog.params || {})) s.setParam(k, v);
  return { s, level: prog.level ?? 1 };
}

/**
 * One song's parts, each at its level in the mix (KIT_GAIN_DB included).
 * Returns {parts: {role: {l, r, sampled}}, kicks: [{frame, vel}], blends: one per 16th, frames, bars, bpm}.
 */
export function renderStems(id, song, { samples = true, maxBars = Infinity, fromBar = 0 } = {}) {
  const all = totalBars(song), bars = Math.min(maxBars, all - fromBar), step = Math.round((SR * 60) / song.bpm / 4);
  const total = bars * 16 * step, spb = 240 / song.bpm, h = new Harmony();
  let t0 = 0;
  for (let t = 0; t < all * 2; t++) if (songPosition(song, t * spb + spb / 2).bar === 0) { t0 = t; break; }
  t0 += fromBar;
  const ev = {}, gains = {}, brights = {}, kicks = [], blends = [];
  let held = null;
  const playing = (t) => (samples && t?.sample && programOf(t.sample) ? sampled(t.sample) : t?.kit?.preset || ""), sounds = Object.fromEntries(Object.entries(song.tracks).map(([role, t]) => [role, playing(t)]));
  const moving = new NoteBends(), sec = step / SR;
  const push = (role, ...e) => { (ev[role] ||= []).push(e); };
  for (let bar = 0; bar < bars; bar++) {
    const pos = songPosition(song, (t0 + bar) * spb + spb / 2), active = [{ id, w: 1, song, pos }], mix = blend(active);
    h.update(active, bar);
    h.pos = pos;
    // Fades and moves go on inside the bar (engine.js _playStep); everything else changes on the bar line.
    let now = { active, mix };
    for (let s = 0; s < 16; s++) {
      if (s && pos.moving) { const a = [{ id, w: 1, song, pos: songPosition(song, (t0 + bar) * spb + spb / 2, s / 16) }]; now = { active: a, mix: blend(a) }; }
      blends.push(now);
      for (const [r, m] of Object.entries(now.mix.roles)) { (gains[r] ||= []).push(m.gain); (brights[r] ||= []).push(m.bright); }
      (gains.pad ||= []).push(padGain(now.active));
      (brights.pad ||= []).push(1);
    }
    const c = padChord(h, bar, playing(song.pad)), at = bar * 16 * step;
    if (!held || c.some((n, i) => n !== held[i])) {
      for (const n of held || []) push("pad", at, 0, n);
      for (const n of c) push("pad", at, 1, n, 0.7);
      held = c;
      moving.strike("pad", c, at / SR, 16 * sec, sec);
    } else moving.settle("pad", at / SR);
    moving.move("pad", at / SR, sec, padBends(h, bar, c, playing(song.pad)));
    for (let s = 0; s < 16; s++) {
      for (const e of stepEvents(active, mix, h, bar, s, sounds)) {
        const f0 = (bar * 16 + s) * step, f = f0 + Math.round((e.late || 0) * step), drum = e.role === "drums";
        if (drum && e.voice === "kick") kicks.push({ frame: f, vel: e.vel });
        for (const n of drum ? [DRUM_NOTE[e.voice]] : e.notes) {
          push(e.role, f, 1, n, e.vel, 10 ** ((e.trim || 0) / 20));
          push(e.role, Math.min(total - 1, Math.round(drum ? f + 0.1 * SR : f0 + e.gate * step * 0.95)), 0, n);
        }
        if (!drum) moving.strike(e.role, e.notes, f / SR, (e.gate * 0.95 - (e.late || 0)) * sec, sec, e.bends, e.vib);
      }
      for (const [role, n, semis, t] of moving.take((bar * 16 + s + 1) * sec)) push(role, Math.round(t * SR), 2, n, semis);
    }
  }
  const parts = {};
  for (const [role, q] of Object.entries(ev)) {
    const track = role === "pad" ? song.pad || {} : song.tracks[role];
    const smp = samples && track.sample ? sampler(track.sample) : null;
    const kit = track.kit, inst = kitInstrument(role, kit?.preset);
    let s, level = 1, base = null;
    if (smp) {
      s = smp.s;
      level = smp.level * 10 ** (sampledTrim(song, role) / 20);
    } else {
      s = new SynthKitCore(wasm, SR, { log: () => {}, isolated: true });
      s.setInstrument(inst);
      s.applyPreset(presetFor(inst, kit?.preset || BASE_PRESET[role]));
      s.setTempo(song.bpm);
      if (kit) {
        base = {};
        for (const p of KIT_READS[inst]) base[p] = s.getParam(p);
        if (song.inTune && inst === "Driftwood") s.setParam("model.in_tune", 1);
        level = 10 ** (kitTrim(kit.preset) / 20);
      } else for (const [p, v] of Object.entries(toSynth(role, track.params || {}))) s.setParam(p, v);
    }
    level *= 10 ** (KIT_GAIN_DB / 20);
    q.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const L = new Float32Array(total), R = new Float32Array(total);
    let qi = 0, last = -1, bright = null, g = gains[role][0], trim = q.find((e) => e[1] === 1)?.[4] ?? 1, trimTo = trim;
    for (let f = 0; f < total; f += 256) {
      const n = Math.min(256, total - f), at = Math.floor(f / step), want = gains[role][at];
      if (at !== last) {
        // As the engine: a part that starts without a fade is there for its first note.
        if (song.ring > 0 && at && want > 0.001 && !(gains[role][at - 1] > 0.001)) g = want;
        last = at;
        if (base && brights[role][at] !== bright) for (const [p, v] of Object.entries(kitParams(inst, (x) => base[x] ?? 0, kit.tune, (bright = brights[role][at])))) s.setParam(p, v);
      }
      while (qi < q.length && q[qi][0] < f + n) {
        const e = q[qi++];
        if (e[1] === 2) { s.noteBend(e[2], e[3], s.framePosition + e[0] - f); continue; }
        if (e[1]) trimTo = e[4] ?? 1;
        if (e[1]) s.noteOn(e[2], e[3], s.framePosition + e[0] - f); else s.noteOff(e[2], s.framePosition + e[0] - f);
      }
      const [l, r] = s.render(n);
      g += (want - g) * (1 - Math.exp(-256 / SR / 0.25));
      for (let i = 0; i < n; i++) { trim += (trimTo - trim) * 0.007; L[f + i] = l[i] * g * level * trim; R[f + i] = r[i] * g * level * trim; }
    }
    s.destroy();
    parts[role] = { l: L, r: R, sampled: smp ? track.sample : null };
  }
  return { parts, kicks, blends, frames: total, bars, bpm: song.bpm };
}

/** The parts added up, with no effects. */
export function mixStems({ parts, frames }) {
  const l = new Float32Array(frames), r = new Float32Array(frames);
  for (const p of Object.values(parts)) for (let i = 0; i < frames; i++) { l[i] += p.l[i]; r[i] += p.r[i]; }
  return { l, r };
}

/** The parts through the mix effects, as the website plays them (src/mixfx.js): {l, r, took: {comp, limit, duck}, cpu}. */
export function mixWithFx(song, { parts, kicks, blends, frames, bpm }, { quality = QUALITY.web, override = {}, ...switches } = {}) {
  const fx = new MixFxCore(wasm, SR, { log: () => {}, isolated: true }), active = [{ id: "solo", w: 1, song }];
  const sampled = Object.fromEntries(Object.entries(parts).map(([r, p]) => [r, !!p.sampled]));
  // The settings as the engine sends them: the parts' compressors follow the sections' levels, and moves carry on inside a bar.
  const stepFrames = Math.round((SR * 60) / bpm / 4), settings = (b) => ({ ...mixFx(b.active, b.mix, { sampled, quality, ...switches }), ...override });
  let now = blends?.[0];
  fx.setParams(settings(blends?.[0] || { active, mix: blend(active) }));
  fx.setTempo(bpm);
  const l = new Float32Array(frames), r = new Float32Array(frames), lat = fx.latency, N = 1024;
  let k = 0;
  const t0 = performance.now();
  for (let f = 0; f < frames + lat; f += N) {
    const n = Math.min(N, frames + lat - f), at = Math.floor((f + (song.ring > 0 ? N : 0)) / stepFrames); // (what's due on a beat goes just before it)
    if (blends?.[at] && blends[at] !== now) fx.setParams(settings(now = blends[at]));
    for (; k < kicks.length && kicks[k].frame < f + n + 2400; k++) // told ahead, as the website does: a low dip starts just before its kick
       fx.kick(kicks[k].vel, kicks[k].frame);
    const cut = (x) => { if (f + n <= frames) return x.subarray(f, f + n); const y = new Float32Array(n); if (f < frames) y.set(x.subarray(f)); return y; };
    const [a, b] = fx.process(FX_PARTS.map((p) => (parts[p] ? [cut(parts[p].l), cut(parts[p].r)] : null)), n);
    const skip = Math.max(0, lat - f); // line it up with the dry mix
    l.set(a.subarray(skip), f + skip - lat);
    r.set(b.subarray(skip), f + skip - lat);
  }
  const cpu = (performance.now() - t0) / 1000 / (frames / SR), took = fx.takeReduction();
  fx.destroy();
  return { l, r, took, cpu };
}

/** BS.1770 K-weighting (48 kHz coefficients): returns a filtered copy. */
export function kWeight(x) {
  const y = new Float32Array(x.length);
  let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < x.length; i++) {
    const w = x[i] + 1.69065929318241 * a1 - 0.73248077421585 * a2;
    const v = 1.53512485958697 * w - 2.69169618940638 * a1 + 1.19839281085285 * a2;
    a2 = a1; a1 = w;
    const u = v + 1.99004745483398 * b1 - 0.99007225036621 * b2;
    y[i] = u - 2 * b1 + b2;
    b2 = b1; b1 = u;
  }
  return y;
}
const kPower = ({ l, r }, frames) => {
  let e = 0;
  for (const x of [kWeight(l), kWeight(r)]) for (let i = 0; i < frames; i++) e += x[i] * x[i];
  return e / frames;
};

/** Integrated loudness (LUFS, gated) and sample peak (dB). */
export function loudness({ l, r }) {
  const kl = kWeight(l), kr = kWeight(r), hop = SR / 10, blocks = [];
  const e = [];
  for (let f = 0; f + hop <= kl.length; f += hop) {
    let a = 0;
    for (let i = f; i < f + hop; i++) a += kl[i] * kl[i] + kr[i] * kr[i];
    e.push(a / hop);
  }
  for (let i = 0; i + 4 <= e.length; i++) blocks.push((e[i] + e[i + 1] + e[i + 2] + e[i + 3]) / 4);
  const mean = (a) => a.reduce((s, x) => s + x, 0) / Math.max(a.length, 1);
  const g1 = blocks.filter((b) => db(b) - 0.691 > -70), rel = mean(g1) * 0.1;
  let pk = 0;
  for (let i = 0; i < l.length; i++) pk = Math.max(pk, Math.abs(l[i]), Math.abs(r[i]));
  return { lufs: db(mean(g1.filter((b) => b > rel))) - 0.691, peak: 20 * Math.log10(Math.max(pk, 1e-9)) };
}

export function writeWav(path, { l, r }, gain = 1) {
  const n = l.length, b = Buffer.alloc(44 + n * 4);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n * 4, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n * 4, 40);
  const q = (x) => Math.round(Math.max(-1, Math.min(1, x * gain)) * 32767);
  for (let i = 0; i < n; i++) { b.writeInt16LE(q(l[i]), 44 + i * 4); b.writeInt16LE(q(r[i]), 46 + i * 4); }
  writeFileSync(path, b);
}

export const SYNTH_PARTS = ["keys", "lead", "pluck", "texture", "pad"];
/** Synths (every tuned part but the bass) against the bass and the drums, dB, loudness-weighted. */
export function balance(stems) {
  const p = {};
  for (const [role, s] of Object.entries(stems.parts)) p[role] = kPower(s, stems.frames);
  const syn = SYNTH_PARTS.reduce((a, r) => a + (p[r] || 0), 0);
  const audible = (x) => x > 1e-9;
  return { parts: Object.fromEntries(Object.entries(p).map(([r, v]) => [r, +db(v).toFixed(1)])),
    synBass: audible(p.bass) ? db(syn / p.bass) : null, synDrums: audible(p.drums) ? db(syn / p.drums) : null };
}

export const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : NaN; };

/**
 * Runs `fn(item)` for every item on worker threads and returns the results in
 * order. `url` is the calling module; it must call `work(fn)` when it's loaded
 * as a worker (see the bottom of this file).
 */
export async function inParallel(url, items, extra = {}, jobs = Math.max(1, Math.min(10, availableParallelism() >> 1, items.length))) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: jobs }, () => new Promise((done, fail) => {
    const w = new Worker(url, { workerData: { renderWorker: true, extra } });
    const give = () => { if (next < items.length) { const i = next++; w.postMessage({ i, item: items[i] }); } else { w.terminate(); done(); } };
    w.on("message", (m) => { if (m.ready) return give(); out[m.i] = m.result; give(); });
    w.on("error", fail);
  })));
  return out;
}
export const isWorker = !isMainThread && !!workerData?.renderWorker;
export function work(fn) {
  parentPort.on("message", ({ i, item }) => parentPort.postMessage({ i, result: fn(item, workerData.extra) }));
  parentPort.postMessage({ ready: true });
}

const packOf = (path) => Object.entries(json(path ? pathToFileURL(resolve(path)) : new URL("songs/grid.json", ROOT)).songs);
let pack = null;
function measure(k, { songs, samples, out }) {
  pack ??= packOf(songs);
  const [id, song] = pack[k], stems = renderStems(id, song, { samples }), b = balance(stems), mix = mixStems(stems);
  if (out) writeWav(resolve(out, `${String(k).padStart(2, "0")}-${song.family}.wav`), mix);
  return { k, title: song.title, ...b, ...loudness(mix), family: song.family, sampledParts: Object.entries(stems.parts).filter(([, p]) => p.sampled).map(([r]) => r) };
}

if (isWorker && workerData.extra.tool === "render_song") work(measure);
else if (isMainThread && import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), opt = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), samples = !args.includes("--no-samples");
  const which = args.filter((a) => /^\d+$/.test(a)).map(Number), out = opt("wav");
  if (out) mkdirSync(out, { recursive: true });
  const f = (x) => (x === null ? "     -" : x.toFixed(1).padStart(6));
  const rows = await inParallel(new URL(import.meta.url), which.length ? which : packOf(opt("songs")).map((_, k) => k), { tool: "render_song", songs: opt("songs"), samples, out });
  for (const m of rows) console.log(`${String(m.k).padStart(2)} ${m.title.padEnd(16)} ${m.family.padEnd(8)} synths-bass ${f(m.synBass)}  synths-drums ${f(m.synDrums)}  ${f(m.lufs)} LUFS  peak ${f(m.peak)}  ${Object.entries(m.parts).filter(([, v]) => v > -80).map(([r, v]) => r + (m.sampledParts.includes(r) ? "*" : "") + " " + v).join(", ")}`);
  const med = (k, rs = rows) => f(median(rs.map((r) => r[k]).filter((v) => v !== null)));
  console.log(`median: synths-bass ${med("synBass")}, synths-drums ${med("synDrums")}, ${med("lufs")} LUFS, loudest peak ${f(Math.max(...rows.map((r) => r.peak)))}  (* = sampled)`);
  for (const [n, t] of [["with samples", (r) => r.sampledParts.length], ["synths only", (r) => !r.sampledParts.length], ...["ambient", "song", "groove", "journey"].map((x) => [x, (r) => r.family === x])]) {
    const rs = rows.filter(t);
    if (rs.length) console.log(`  ${n.padEnd(12)} ${String(rs.length).padStart(2)}: synths-bass ${med("synBass", rs)}, synths-drums ${med("synDrums", rs)}`);
  }
}
