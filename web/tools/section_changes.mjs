// How abrupt a song's section changes are.
//
//   node web/tools/section_changes.mjs                       every built-in song, from what's written (no audio)
//   node web/tools/section_changes.mjs --songs=<pack.json>   another song pack
//   node web/tools/section_changes.mjs --list                each change that's reported
//   node web/tools/section_changes.mjs --render [id ...]     played and measured, change by change
//
// From what's written it looks at every bar line for: more than two parts starting
// or stopping there at once without a fade; the lead stopping on the beat the bass
// starts; the drums dropping out only to come back later in the same build; and a
// level step of more than 5 dB that nothing leads into (no fill, bass solo, move, last chord,
// fade, or part leaving early in the two bars before). Rendered, it compares the bar
// before each section with the bar after: the level step, and how much the balance
// of eight octaves changes (dB, averaged).
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { isMainThread, workerData } from "node:worker_threads";
import { songPosition, secondsPerBar, totalBars, entryLayers } from "../src/form.js";
import { density, padLevel, partGain, DENSITY } from "../src/songmix.js";
import { SOUND_LEVELS } from "../src/soundlevels.js";

const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"], ROOT = new URL("../../", import.meta.url);
const dB = (x) => 10 * Math.log10(Math.max(x, 1e-9));
export const packOf = (path) => Object.entries(JSON.parse(readFileSync(path ? pathToFileURL(resolve(path)) : new URL("songs/globe.json", ROOT), "utf-8")).songs);

/** The wall-clock bar a song's form starts at. */
export function firstBar(song) {
  const spb = secondsPerBar(song);
  let t = 0;
  while (songPosition(song, (t + 0.5) * spb).bar !== 0) t++;
  return t;
}

/** Every bar line of a song where something is reported, and how many section changes it has: {changes, lines: [{bar, section, ins, outs, step, why}]}. */
export function look(song) {
  const spb = secondsPerBar(song), bars = totalBars(song), t0 = firstBar(song);
  const trackOf = (r) => (r === "pad" ? song.pad || {} : song.tracks[r]), base = {};
  for (const r of PARTS) {
    const lvl = r === "pad" ? padLevel(song) : song.tracks[r].level, d = lvl > 0 ? density(song, r) : null;
    if (d === null) continue;
    let e = 0, n = 0;
    for (const f of song.form) { const on = r === "pad" ? f.pad ?? 1 : entryLayers(song, f)[r]; if (on > 0) { e += f.bars * on * on; n += f.bars; } }
    base[r] = 2 * dB(lvl) + (SOUND_LEVELS[r]?.[trackOf(r).kit?.preset || ""] ?? SOUND_LEVELS[r]?.[""] ?? [0])[0] + DENSITY[r] * d + 2 * dB(partGain(song, r)) - dB(e / n);
  }
  const at = (b, x) => songPosition(song, (t0 + b + 0.5) * spb, x), lvl = (p, r) => (r === "pad" ? p.pad : p.layers[r]);
  const loud = (ps) => dB(PARTS.reduce((s, r) => s + (r in base ? ps.reduce((a, p) => a + 10 ** ((base[r] + 2 * dB(lvl(p, r) + (p.rings?.[r] || 0))) / 10), 0) / ps.length : 0), 0));
  const P = Array.from({ length: bars }, (_, b) => {
    const p = at(b, 0);
    if (!p.solo) return [p, at(b, 0.45), at(b, 0.94)];
    if (p.solo.join) p.layers[p.solo.join.part] = 0; // a guest for the hit; the rest are only out of the bass's way (longslide.js)
    return [p, p, p];
  }), lines = [];
  for (let b = 1; b < bars; b++) {
    const was = P[b - 1], now = P[b], f = song.form[now[0].index], pf = song.form[was[0].index], full = (g, r) => (r === "pad" ? g.pad ?? 1 : entryLayers(song, g)[r]) || 1;
    const heard = PARTS.filter((r) => r in base);
    const ins = heard.filter((r) => !(lvl(was[2], r) > 0) && lvl(now[0], r) > 0.5 * full(f, r)), outs = heard.filter((r) => lvl(was[2], r) > 0.5 * full(pf, r) && !(lvl(now[0], r) > 0) && !(song.ring > 1)); // (an outro's own fade isn't a stop, nor is dying away over two bars)
    const fresh = now[0].index !== was[0].index, step = loud(now) - loud(was);
    const rising = heard.some((r) => !(lvl(was[2], r) > 0) && lvl(now[0], r) > 0 && lvl(now[0], r) <= 0.5 * full(f, r)); // it comes up over bars, from here
    const led = rising || was[0].solo || was[0].fill && lvl(was[0], "drums") > 0 || pf.last != null && fresh || [b - 1, b - 2].some((k) => k >= 0 && (P[k][0].moves || P[k][2].moves || (P[k][0].moving && k === b - 1) || (k > 0 && P[k - 1][0].index === now[0].index - 1 && heard.some((r) => lvl(P[k - 1][0], r) > 0 && !(lvl(P[k][0], r) > 0)))));
    const why = [];
    if (ins.length + outs.length > 2) why.push("many");
    if (outs.includes("lead") && ins.includes("bass")) why.push("swap");
    if (fresh && outs.includes("drums") && now[0].type === "pre" && f.enter?.drums > 0) why.push("gap");
    if (Math.abs(step) > 5 && !led) why.push("step");
    if (why.length) lines.push({ bar: b, section: `${was[0].type}>${now[0].type}`, ins, outs, step, why });
  }
  return { changes: song.form.length - 1, lines };
}

// ---------- rendered

const BANDS = [44, 88, 177, 354, 707, 1414, 2828, 5657, 11314];
/** Each band's power in a stretch of a mono signal (FFT, Hann). */
function bandsOf(x, from, n, sr) {
  const N = 1 << Math.floor(Math.log2(n)), re = new Float64Array(N), im = new Float64Array(N), out = new Float64Array(8);
  for (let off = 0; off + N <= n; off += N) {
    for (let i = 0; i < N; i++) { re[i] = x[from + off + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)); im[i] = 0; }
    for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; } }
    for (let len = 2; len <= N; len <<= 1) {
      const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a), h = len >> 1;
      for (let i = 0; i < N; i += len) for (let k = 0, cr = 1, ci = 0; k < h; k++) {
        const p = i + k, q = p + h, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        [cr, ci] = [cr * wr - ci * wi, cr * wi + ci * wr];
      }
    }
    for (let i = 1; i < N / 2; i++) { const b = BANDS.findLastIndex((f) => (i * sr) / N >= f); if (b >= 0 && b < 8) out[b] += re[i] ** 2 + im[i] ** 2; }
  }
  return out;
}
/** Each section change of a rendered mix: {section, time, step (dB), change (dB, the eight octaves' average difference; ones too quiet to matter count less)}. */
export function measureChanges(song, { l, r }, sr) {
  const n = 16 * Math.round((sr * 60) / song.bpm / 4), x = l.map((v, i) => (v + r[i]) / 2), out = [];
  let bar = 0;
  for (let i = 1; i < song.form.length; i++) {
    bar += song.form[i - 1].bars;
    const a = bandsOf(x, (bar - 1) * n, n, sr), b = bandsOf(x, bar * n, n, sr), sum = (v) => v.reduce((p, q) => p + q, 0), floor = Math.max(sum(a), sum(b)) * 1e-4;
    out.push({ section: `${song.form[i - 1].section}>${song.form[i].section}`, time: (bar * n) / sr, step: dB(sum(b)) - dB(sum(a)), change: a.reduce((s, v, k) => s + Math.abs(dB(v + floor) - dB(b[k] + floor)), 0) / 8 });
  }
  return out;
}

if (!isMainThread && workerData?.extra?.tool === "section_changes") {
  const R = await import("./render_song.mjs");
  let pack = null;
  R.work((id, { songs }) => {
    const song = (pack ??= new Map(packOf(songs))).get(id);
    return { id, title: song.title, family: song.family, changes: measureChanges(song, R.mixWithFx(song, R.renderStems(id, song)), R.SR) };
  });
} else if (isMainThread && import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), songs = args.find((a) => a.startsWith("--songs="))?.slice(8), pack = songs ? packOf(songs) : [...packOf(), ...packOf("songs/grid.json")];
  const ids = args.filter((a) => !a.startsWith("--"));
  if (args.includes("--render")) {
    const { inParallel } = await import("./render_song.mjs"), all = [];
    const list = ids.length ? ids : pack.map(([id]) => id), done = await inParallel(new URL(import.meta.url), list, { tool: "section_changes", songs }, Math.min(16, list.length));
    for (const s of done) for (const c of s.changes) { all.push({ ...c, family: s.family }); console.log(`${s.id.padEnd(12)} ${`${Math.floor(c.time / 60)}:${String(Math.floor(c.time % 60)).padStart(2, "0")}`} ${c.section.padEnd(16)} step ${c.step.toFixed(1).padStart(6)} dB  change ${c.change.toFixed(1).padStart(5)} dB`); }
    const mid = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
    for (const f of ["all", ...new Set(all.map((c) => c.family))]) { const cs = all.filter((c) => f === "all" || c.family === f); console.log(`${f.padEnd(8)} ${cs.length} changes: step median ${mid(cs.map((c) => Math.abs(c.step))).toFixed(1)}, over 6 dB ${cs.filter((c) => Math.abs(c.step) > 6).length}; change median ${mid(cs.map((c) => c.change)).toFixed(1)}, over 10 dB ${cs.filter((c) => c.change > 10).length}`); }
  } else {
    const by = {};
    for (const [id, song] of pack.filter(([id]) => !ids.length || ids.includes(id))) {
      const { changes, lines } = look(song), t = (by[song.family] ||= { songs: 0, changes: 0, bad: 0, many: 0, swap: 0, gap: 0, step: 0 });
      t.songs++; t.changes += changes; t.bad += lines.length > 0;
      for (const x of lines) for (const w of x.why) t[w]++;
      if (args.includes("--list")) for (const x of lines) console.log(`${id.padEnd(12)} bar ${String(x.bar).padStart(3)} ${x.section.padEnd(16)} ${x.why.join("+").padEnd(10)} in ${x.ins.join(",") || "-"} out ${x.outs.join(",") || "-"} step ${x.step.toFixed(1)}`);
    }
    for (const [f, t] of Object.entries(by)) console.log(`${f.padEnd(8)} ${t.songs} songs, ${t.changes} section changes: ${t.many} with too many parts at once, ${t.swap} lead for bass, ${t.gap} drum gaps, ${t.step} level steps with no lead-in; ${t.bad} songs have one`);
  }
}
