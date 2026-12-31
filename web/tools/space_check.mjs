// How much space a song has and how clear its mix is, measured on the finished sound.
// Built with the rules in src/space.js, to check them and to compare versions.
//
//   node web/tools/space_check.mjs                       the grid songs
//   node web/tools/space_check.mjs --globe --every=12    every twelfth globe song
//   node web/tools/space_check.mjs --songs=<file.json>   another pack ({songs: {id: song}})
//   node web/tools/space_check.mjs --written [--songs=<file.json>]   every built-in song (or a pack) in a few seconds,
//                                                        from what's written, not from its sound: dry leads, long
//                                                        stretches with a bass alone, and openings with nothing to follow
//   ... --json=<file>      keep the numbers;  --against=<file>  show an earlier run beside them
//
// Per song:
//   room, echo   the lead's reverb and echo against its dry sound (loudness, dB)
//   mud          200 to 500 Hz against the whole mix (dB)
//   lead         the lead against every other part but the drums at 1 to 4 kHz, while it plays (dB)
//   mono         what the mix loses when it's played in mono (dB), and the part that loses most
//   air          the share above 5 kHz (dB)
//   bare         the most bars in a row with a loud bass and little else
//   empty        silent or nearly silent seconds in the first 15
//   kick         drums against everything else (dB) in the sections with three tuned parts or fewer, and in the full ones
import { readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { pathToFileURL } from "node:url";
import { isMainThread, workerData } from "node:worker_threads";
import { REVERB_SEND, ECHO_SEND, loudnessOf } from "../src/songmix.js";
import { SR, db, renderStems, mixWithFx, loudness, kWeight, median, inParallel, isWorker, work } from "./render_song.mjs";

const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"], LEAD = PARTS.indexOf("lead");
/** Only the part's own EQ and its sends: nothing that depends on how loud it is. */
const PLAIN = { "comp.on": 0, "limit.on": 0, "out.gain": 0, "eq.low": 0, "eq.high": 0, "duck.depth": 0, "part0.comp": 0, "part1.comp": 0, "part0.drive": 0, "part1.drive": 0 };
const sends = (reverb, echo) => Object.fromEntries(PARTS.flatMap((_, i) => [...(reverb ? [] : [[`part${i}.reverb`, 0]]), ...(echo ? [] : [[`part${i}.echo`, 0]])]));

export const N = 8192, HZ = SR / N;
const cosT = new Float64Array(N / 2), sinT = new Float64Array(N / 2), win = new Float64Array(N);
for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos((2 * Math.PI * i) / N); sinT[i] = Math.sin((2 * Math.PI * i) / N); }
for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
function fft(re, im) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= N; len <<= 1) for (let i = 0, h = len >> 1, s = N / len; i < N; i += len) for (let k = 0; k < h; k++) {
    const a = i + k, b = a + h, c = cosT[k * s], d = -sinT[k * s], x = re[b] * c - im[b] * d, y = re[b] * d + im[b] * c;
    re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
  }
}
/** Energy per band ([lo, hi] Hz each), frame by frame: {stereo: [frame][band], mono: [frame][band]}. */
export function bands({ l, r }, list) {
  const out = { stereo: [], mono: [] }, re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f + N <= l.length; f += N) {
    for (let i = 0; i < N; i++) { re[i] = l[f + i] * win[i]; im[i] = r[f + i] * win[i]; }
    fft(re, im);
    const st = list.map(() => 0), mo = list.map(() => 0);
    for (let k = 1; k < N / 2; k++) {
      const hz = k * HZ, j = N - k; // left and right from one transform
      const lr = (re[k] + re[j]) / 2, li = (im[k] - im[j]) / 2, rr = (im[k] + im[j]) / 2, ri = (re[j] - re[k]) / 2;
      const s = (lr * lr + li * li + rr * rr + ri * ri) / 2, m = ((lr + rr) ** 2 + (li + ri) ** 2) / 4;
      list.forEach(([lo, hi], b) => { if (hz >= lo && hz < hi) { st[b] += s; mo[b] += m; } });
    }
    out.stereo.push(st);
    out.mono.push(mo);
  }
  return out;
}
const sum = (rows, b, keep = () => true) => rows.reduce((a, row, i) => a + (keep(i) ? row[b] : 0), 0);
const energy = ({ l, r }) => { let e = 0; for (const x of [kWeight(l), kWeight(r)]) for (let i = 0; i < x.length; i++) e += x[i] * x[i]; return e; };
const minus = (a, b) => ({ l: a.l.map((v, i) => v - b.l[i]), r: a.r.map((v, i) => v - b.r[i]) });
/** Loudness (LUFS) of each stretch of `n` samples. */
function levels({ l, r }, n) {
  const a = kWeight(l), b = kWeight(r), out = [];
  for (let f = 0; f + n <= a.length + 1; f += n) { let e = 0; for (let i = f; i < Math.min(f + n, a.length); i++) e += a[i] * a[i] + b[i] * b[i]; out.push(db(e / n) - 0.691); }
  return out;
}
const loud = (list) => 10 * Math.log10(list.reduce((a, v) => a + 10 ** (v / 10), 0) + 1e-12);

const BANDS = [[20, 20000], [200, 500], [1000, 4000], [5000, 20000], [20, 120], [500, 2000]];
/** Measures one song. */
export function measure(id, song) {
  const stems = renderStems(id, song), roles = PARTS.filter((p) => stems.parts[p] && energy(stems.parts[p]) / stems.frames > 1e-9);
  const mix = mixWithFx(song, stems), { lufs, peak } = loudness(mix), all = bands(mix, BANDS), E = (b) => sum(all.stereo, b);
  const only = (role, override = {}) => mixWithFx(song, { ...stems, parts: { [role]: stems.parts[role] } }, { override: { ...PLAIN, ...override } });
  const alone = Object.fromEntries(roles.map((p) => [p, only(p)])), spec = Object.fromEntries(roles.map((p) => [p, bands(alone[p], BANDS)]));
  const out = { id, title: song.title, family: song.family, lufs, peak, limit: mix.took.limit, mud: db(E(1) / E(0)), air: db(E(3) / E(0)), bite: db(E(2) / E(0)), body: db(E(1) / E(5)), mono: db(sum(all.mono, 0) / E(0)), monoLow: db(sum(all.mono, 4) / E(4)), room: null, echo: null, lead: null, monoParts: {}, mudParts: {} };
  for (const p of roles) {
    out.monoParts[p] = db(sum(spec[p].mono, 0) / sum(spec[p].stereo, 0));
    out.mudParts[p] = db(sum(spec[p].stereo, 1));
  }
  if (roles.includes("lead")) {
    const dry = only("lead", sends(false, false)), e = energy(dry);
    out.room = db(energy(minus(only("lead", sends(true, false)), dry)) / e);
    out.echo = db(energy(minus(only("lead", sends(false, true)), dry)) / e);
    const at = spec.lead.stereo.map((row) => row[0]), top = Math.max(...at), on = (i) => at[i] > top / 1000;
    out.lead = db(sum(spec.lead.stereo, 2, on) / roles.filter((p) => !["lead", "drums"].includes(p)).reduce((a, p) => a + sum(spec[p].stereo, 2, on), 1e-12));
  }
  // Bar by bar: who is playing, and how loud.
  const bar = Math.round((SR * 240) / song.bpm), by = Object.fromEntries(roles.map((p) => [p, levels(alone[p], bar)])), rest = (i, not) => loud(roles.filter((p) => !not.includes(p)).map((p) => by[p][i] ?? -120));
  let run = 0, most = 0, bareAt = 0;
  for (let i = 0; i < stems.bars; i++) {
    run = roles.includes("bass") && by.bass[i] > -45 && by.bass[i] > rest(i, ["bass"]) + 3 && rest(i, ["bass", "drums"]) < by.bass[i] - 5 ? run + 1 : 0;
    if (run > most) { most = run; bareAt = i - run + 1; }
  }
  out.bare = most;
  out.bareAt = most ? Math.round((bareAt * 240) / song.bpm) : null;
  out.empty = levels({ l: mix.l.subarray(0, 15 * SR), r: mix.r.subarray(0, 15 * SR) }, SR).filter((v) => v < lufs - 18).length;
  // Drums against the rest, section by section.
  const kick = { thin: [], full: [] };
  let from = 0;
  for (const f of song.form) {
    const bars = Array.from({ length: f.bars }, (_, k) => from + k);
    from += f.bars;
    if (!roles.includes("drums") || !(f.layers?.drums > 0)) continue;
    const heard = bars.filter((i) => by.drums[i] > -50);
    if (heard.length < 2) continue;
    const d = loud(heard.map((i) => by.drums[i])), o = loud(heard.map((i) => rest(i, ["drums"]))), n = median(heard.map((i) => roles.filter((p) => p !== "drums" && by[p][i] > -46).length));
    kick[n <= 3 ? "thin" : "full"].push(d - o);
  }
  out.kickThin = kick.thin.length ? Math.max(...kick.thin) : null;
  out.kickFull = kick.full.length ? median(kick.full) : null;
  return out;
}

/** A song from what's written: the lead's sends (dB), the most bars in a row with a bass well over everything that has notes, and the seconds until the first note and until the tune (or, without one, two parts at once). */
export function written(song) {
  const bar = 240 / song.bpm, level = (f, p) => (p === "pad" ? f.pad ?? 1 : f.layers?.[p] ?? 0), edge = (f, k, p, or) => Math.round((f[k]?.[p] ?? or) * f.bars), full = {};
  for (const p of PARTS) {
    const loud = loudnessOf(song, p);
    let e = 0, n = 0;
    for (const f of song.form) if (level(f, p) > 0) { e += f.bars * level(f, p) ** 2; n += f.bars; }
    if (loud !== null && n) full[p] = loud - 10 * Math.log10(e / n);
  }
  const { lead } = song.tracks, kind = lead.sample ? "sampled" : "synth", sent = (id, by, amount) => 20 * Math.log10(Math.max(1e-4, (lead.params[id] || 0) * by[kind] * amount));
  const out = { room: "lead" in full ? sent("reverb.send", REVERB_SEND, song.fx.reverb.amount) : null, echo: "lead" in full ? sent("delay.send", ECHO_SEND, song.fx.echo.amount) : null, bare: 0, first: null, tune: null };
  let run = 0, from = 0;
  for (const f of song.form) {
    for (let b = 0; b < f.bars; b++) {
      const on = Object.keys(full).filter((p) => level(f, p) > 0 && b >= edge(f, "enter", p, 0) && b < edge(f, "leave", p, 1)), loud = (p) => full[p] + 20 * Math.log10(level(f, p));
      const others = on.filter((p) => !["drums", "bass"].includes(p)).reduce((n, p) => n + 10 ** (loud(p) / 10), 1e-9);
      run = on.includes("bass") && loud("bass") - 10 * Math.log10(others) > 5 ? run + 1 : 0;
      out.bare = Math.max(out.bare, run);
      // Loops of their own length go round from the start of the song; the others from the start of the section.
      const sounds = on.filter((p) => p !== "drums").filter((p) => { const t = song.tracks[p]; return p === "pad" || t.pattern[(t.free ? from + b : b) % t.pattern.length].some(Boolean); });
      if (sounds.length && out.first === null) out.first = (from + b) * bar;
      if (out.tune === null && ("lead" in full || "pluck" in full ? sounds.includes("lead") || sounds.includes("pluck") : sounds.length > 1)) out.tune = (from + b) * bar;
    }
    from += f.bars;
  }
  return out;
}
/** Every built-in song (or a pack) as written, in a table. */
function writtenTable(songs) {
  const rows = songs.map(([id, s]) => ({ id, title: s.title, family: s.family, ...written(s) }));
  console.log("as written          songs  lead's reverb, echo (median dB)  dry leads  bass alone 8+ bars  first note after 4 s  tune after 15 s");
  for (const fam of ["all", "song", "groove", "journey", "ambient"]) {
    const r = rows.filter((x) => fam === "all" || x.family === fam), leads = r.filter((x) => x.room !== null), n = (keep) => String(r.filter(keep).length);
    if (r.length) console.log(`${fam.padEnd(18)} ${String(r.length).padStart(6)}  ${`${median(leads.map((x) => x.room)).toFixed(1)}, ${median(leads.map((x) => x.echo)).toFixed(1)}`.padStart(31)}  ${n((x) => x.room !== null && x.room < -24 && x.echo < -20).padStart(9)}  ${n((x) => x.bare >= 8).padStart(18)}  ${n((x) => !(x.first <= 4)).padStart(20)}  ${n((x) => !(x.tune <= 15)).padStart(15)}`);
  }
  return rows;
}

let list = null;
const read = (url) => Object.entries(JSON.parse(readFileSync(url, "utf-8")).songs);
const pick = (o) => (o.songs ? read(o.songs) : read(new URL(`../../songs/${o.globe ? "globe" : "grid"}.json`, import.meta.url))).filter((_, k) => k % o.every === 0);
if (isWorker && workerData.extra.tool === "space_check") work((k, o) => { list ??= pick(o); return measure(...list[k]); });
else if (isMainThread && import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), value = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const o = { tool: "space_check", songs: value("songs"), globe: args.includes("--globe"), every: Number(value("every") || 1) };
  if (args.includes("--written")) {
    const rows = writtenTable(o.songs ? pick(o) : [...pick({ ...o, globe: false }), ...pick({ ...o, globe: true })]);
    if (value("json")) writeFileSync(value("json"), JSON.stringify(rows));
    process.exit(0);
  }
  const songs = pick(o);
  const rows = await inParallel(new URL(import.meta.url), songs.map((_, k) => k), o, Math.max(1, Math.min(songs.length, 24, availableParallelism() - 6)));
  if (value("json")) writeFileSync(value("json"), JSON.stringify(rows));
  const was = value("against") ? new Map(JSON.parse(readFileSync(value("against"), "utf-8")).map((r) => [r.id, r])) : null;
  const COLS = [["room", 1], ["echo", 1], ["mud", 1], ["lead", 1], ["mono", 1], ["air", 1], ["bare", 0], ["empty", 0], ["kickThin", 1], ["kickFull", 1], ["lufs", 1], ["limit", 1]];
  const f = (v, d) => (v == null ? "-" : v.toFixed(d)), cell = (r, k, d) => (was ? `${f(was.get(r.id)?.[k], d)}>${f(r[k], d)}` : f(r[k], d)).padStart(was ? 13 : 9);
  console.log(" ".repeat(34) + COLS.map(([k]) => k.padStart(was ? 13 : 9)).join(""));
  if (rows.length <= 40) for (const r of rows) console.log(`${r.id.padEnd(16)} ${r.title.slice(0, 16).padEnd(17)}` + COLS.map(([k, d]) => cell(r, k, d)).join(""));
  for (const fam of ["all", "song", "groove", "journey", "ambient"]) {
    const rs = rows.filter((r) => fam === "all" || r.family === fam), mid = (list, k) => { const v = list.map((r) => r?.[k]).filter((x) => x != null); return v.length ? median(v) : null; };
    if (rs.length) console.log(`median ${fam.padEnd(8)} ${String(rs.length).padStart(4)} songs     ` + COLS.map(([k, d]) => (was ? `${f(mid(rs.map((r) => was.get(r.id)), k), d)}>${f(mid(rs, k), d)}` : f(mid(rs, k), d)).padStart(was ? 13 : 9)).join(""));
  }
}
