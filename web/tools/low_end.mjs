// How kick and bass share the low end, measured on the finished sound. Built with the
// rules in src/lowend.js, to check them and to compare versions.
//
//   node web/tools/low_end.mjs                       the grid songs
//   node web/tools/low_end.mjs --globe --every=12    every twelfth globe song
//   node web/tools/low_end.mjs --songs=<file.json>   another pack ({songs: {id: song}})
//   ... --json=<file>   keep the numbers;  --against=<file>   show an earlier run beside them
//
// Per song (drums and bass each with their own EQ, dip, compression and warmth):
//   kick, bass   the strongest low tone of each (Hz)
//   overlap      how much of the quieter one's energy at 30 to 160 Hz is hidden under the other, at the
//                same moment and frequency (%)
//   sum          what the two gain (+) or cancel (-) by playing together there, over both apart (dB)
//   swing        how much the low end's level moves from beat to beat where both play (standard deviation, dB)
//   side         what the mix's lows lose in mono (dB)
//   mud          200 to 500 Hz against how loud the song is to the ear (its LUFS), and the drums' and the bass's own (dB)
//   thin         the drums' lows against everything else's sound in sections with three tuned parts or fewer (dB)
//   lufs, limit  the finished song's loudness, and the limiter at its hardest (dB)
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { pathToFileURL } from "node:url";
import { isMainThread, workerData } from "node:worker_threads";
import { SR, db, renderStems, mixWithFx, loudness, median, inParallel, isWorker, work } from "./render_song.mjs";

/** A part after its own chain, with nothing of the master. */
const OWN = { "comp.on": 0, "limit.on": 0, "out.gain": 0, "eq.low": 0, "eq.high": 0, "duck.depth": 0, ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap((i) => [[`part${i}.reverb`, 0], [`part${i}.echo`, 0]])) };
const N = 8192, HOP = 4096, HZ = SR / N, bin = (hz) => Math.round(hz / HZ);
const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), win = new Float64Array(N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = Math.sin((2 * Math.PI * i) / N); }
for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= N; len <<= 1) for (let i = 0, h = len >> 1, s = N / len; i < N; i += len) for (let k = 0; k < h; k++) {
    const a = i + k, b = a + h, c = cosT[k * s], d = -sinT[k * s], x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
/** Energy per bin up to 500 Hz, frame by frame, of two signals at once. */
function spectra(x, y) {
  const re = new Float64Array(N), im = new Float64Array(N), top = bin(500) + 1, out = [];
  for (let f = 0; f + N <= x.length; f += HOP) {
    for (let i = 0; i < N; i++) { re[i] = x[f + i] * win[i]; im[i] = y[f + i] * win[i]; }
    fft(re, im);
    const a = new Float64Array(top), b = new Float64Array(top);
    for (let k = 1; k < top; k++) { const j = N - k, r1 = (re[k] + re[j]) / 2, i1 = (im[k] - im[j]) / 2, r2 = (im[k] + im[j]) / 2, i2 = (re[j] - re[k]) / 2; a[k] = r1 * r1 + i1 * i1; b[k] = r2 * r2 + i2 * i2; }
    out.push([a, b]);
  }
  return out;
}
const mono = ({ l, r }) => l.map((v, i) => (v + r[i]) / 2), over = (a, lo, hi) => { let e = 0; for (let k = bin(lo); k < bin(hi); k++) e += a[k]; return e; };
const peakOf = (rows, i) => { let best = 0, at = 0; for (let k = bin(28); k < bin(160); k++) { const e = rows.reduce((s, r) => s + r[i][k], 0); if (e > best) { best = e; at = k; } } return at * HZ; };

let pack = null;
const read = (o) => Object.entries(JSON.parse(readFileSync(o.songs ? pathToFileURL(o.songs) : new URL(`../../songs/${o.globe ? "globe" : "grid"}.json`, import.meta.url), "utf-8")).songs);
export function measure(id, song) {
  const stems = renderStems(id, song), mix = mixWithFx(song, stems), { lufs, peak } = loudness(mix), out = { id, title: song.title, family: song.family, lufs, peak, limit: mix.took.limit };
  const alone = (role) => (stems.parts[role] ? mono(mixWithFx(song, { ...stems, parts: { [role]: stems.parts[role] } }, { override: OWN })) : new Float32Array(stems.frames));
  const k = alone("drums"), b = alone("bass"), sp = spectra(k, b), whole = spectra(mix.l, mix.r), mid = spectra(mono(mix), k.map((v, i) => v + b[i]));
  const e = (rows, i, lo, hi) => rows.reduce((s, r) => s + over(r[i], lo, hi), 0);
  // The mud as energy, both sides. (A bin's energy to a sample's: the window's.) Not against the mix's energy, which is mostly the kick's lows.
  const unit = HOP * 2 / (N * N * 0.375), all = 2 * mix.l.length * 10 ** (lufs / 10);
  out.mud = db((e(whole, 0, 200, 500) + e(whole, 1, 200, 500)) * unit / all);
  const gain = 10 ** (8 / 10), part = (i) => db(2 * gain * e(sp, i, 200, 500) * unit / all); // (the master's own 8 dB)
  out.mudDrums = part(0); out.mudBass = part(1);
  out.side = db(2 * e(mid, 0, 28, 160) / (e(whole, 0, 28, 160) + e(whole, 1, 28, 160)));
  const loud = [0, 1].map((i) => sp.reduce((m, r) => Math.max(m, over(r[i], 28, 160)), 0)).map((v) => (v * unit > 1e-8 ? v : 0)), both = sp.map((r, f) => f).filter((f) => over(sp[f][0], 28, 160) > loud[0] / 300 && over(sp[f][1], 28, 160) > loud[1] / 300);
  if (loud[0] > 0) out.kick = peakOf(sp, 0);
  if (loud[1] > 0) out.bass = peakOf(sp, 1);
  if (loud[0] > 0 && loud[1] > 0 && both.length > 20) {
    let hid = 0, ek = 0, eb = 0, sum = 0;
    for (const f of both) { const [x, y] = sp[f]; for (let q = bin(30); q < bin(160); q++) { hid += Math.min(x[q], y[q]); ek += x[q]; eb += y[q]; sum += mid[f][1][q]; } }
    out.overlap = (100 * hid) / Math.min(ek, eb); out.sum = db(sum / (ek + eb)); out.kickOverBass = db(ek / eb);
    // Beat by beat.
    const beat = 60 / song.bpm / (HOP / SR), at = new Map();
    for (const f of both) { const q = Math.floor(f / beat); at.set(q, (at.get(q) || []).concat(over(mid[f][0], 28, 160))); }
    const lv = [...at.values()].filter((v) => v.length >= Math.floor(beat) - 1).map((v) => db(v.reduce((s, x) => s + x, 0) / v.length)), m = lv.reduce((s, x) => s + x, 0) / lv.length;
    if (lv.length >= 8) out.swing = Math.sqrt(lv.reduce((s, x) => s + (x - m) ** 2, 0) / lv.length);
  }
  // The kick where little else plays.
  if (stems.parts.drums) {
    const rest = mono(mixWithFx(song, { ...stems, parts: Object.fromEntries(Object.entries(stems.parts).filter(([r]) => r !== "drums")) }, { override: OWN })), bar = (240 / song.bpm) * SR;
    let bars = 0, a = 0, c = 0, n = 0;
    for (const f of song.form) {
      const tuned = ["keys", "lead", "pluck", "texture"].filter((p) => f.layers[p] > 0).length + ((f.pad ?? 1) > 0 ? 1 : 0), from = Math.round(bars * bar), to = Math.min(stems.frames, Math.round((bars + f.bars) * bar));
      bars += f.bars;
      if (tuned > 3 || !(f.layers.drums > 0)) continue;
      n += f.bars;
      for (let i = from; i < to; i++) c += rest[i] * rest[i];
      for (let q = Math.ceil(from / HOP); q < Math.floor((to - N) / HOP) && q < sp.length; q++) a += over(sp[q][0], 28, 200) * unit;
    }
    if (n && c > 0) { out.thin = db(a / c); out.thinBars = n; }
  }
  return out;
}

if (isWorker && workerData.extra.tool === "low_end") work((k, o) => { pack ??= read(o); return measure(...pack[k]); });
else if (isMainThread && import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), value = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), opt = { tool: "low_end", songs: value("songs"), globe: args.includes("--globe") };
  const ks = read(opt).map((_, k) => k).filter((k) => k % Number(value("every") || 1) === 0), rows = await inParallel(new URL(import.meta.url), ks, opt, Math.max(1, Math.min(20, availableParallelism() - 8, ks.length)));
  if (value("json")) writeFileSync(value("json"), JSON.stringify(rows));
  const was = value("against") ? new Map(JSON.parse(readFileSync(value("against"), "utf-8")).map((r) => [r.id, r])) : null, cols = ["kick", "bass", "overlap", "sum", "swing", "kickOverBass", "side", "mud", "mudDrums", "mudBass", "thin", "lufs", "limit"];
  const f = (v) => (v == null ? "-" : v.toFixed(1)), cell = (r, c) => (was ? `${f(was.get(r.id)?.[c])}>${f(r[c])}` : f(r[c])).padStart(was ? 13 : 8);
  console.log(`${"".padEnd(25)}${cols.map((c) => c.slice(0, was ? 12 : 7).padStart(was ? 13 : 8)).join("")}`);
  if (rows.length <= 40) for (const r of rows) console.log(`${r.title.slice(0, 15).padEnd(16)}${r.family.padEnd(9)}${cols.map((c) => cell(r, c)).join("")}`);
  for (const fam of ["", "song", "groove", "journey", "ambient"]) {
    const rs = rows.filter((r) => !fam || r.family === fam);
    if (rs.length) console.log(`median ${(fam || "all").padEnd(8)}${String(rs.length).padStart(4)}      ${cols.map((c) => { const m = (list) => { const v = list.map((r) => r?.[c]).filter((x) => x != null); return v.length ? median(v) : null; }; return (was ? `${f(m(rs.map((r) => was.get(r.id))))}>${f(m(rs))}` : f(m(rs))).padStart(was ? 13 : 8); }).join("")}`);
  }
}
