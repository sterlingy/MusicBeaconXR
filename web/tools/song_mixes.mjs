// Each song's own mix (src/songmix.js): in words, as a WAV of the whole song with
// its complete mix, and checked over every song.
//
//   node web/tools/song_mixes.mjs                      every grid song's mix, in words
//   node web/tools/song_mixes.mjs 4 11 globe:l0_10     only these (a number is a grid song)
//   node web/tools/song_mixes.mjs --songs=<file.json>  another song pack ({songs: {id: song}})
//   node web/tools/song_mixes.mjs --globe              the globe's songs
//   node web/tools/song_mixes.mjs --wav=<folder> 4     full songs as WAVs, as the website plays them; add
//       --no-part-comp   without the drums' and bass's own compression and warmth
//       --no-pumping     without the pumping
//       --no-mix         without any of the song's own mix, as songs played before 2026-12-30
//       --lufs=-16       turned down to this loudness, to compare songs or versions fairly
//   node web/tools/song_mixes.mjs --check [--every=3]  every built-in song (or every third, or --songs=): loudness, limiter,
//       balance, what is lost in mono, and that their compression and warmth never make the drums or bass shrill
//   Add --no-samples to play every part on its synth.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { availableParallelism } from "node:os";
import { pathToFileURL } from "node:url";
import { isMainThread, workerData } from "node:worker_threads";
import { resolve } from "node:path";
import { SR, renderStems, mixWithFx, loudness, balance, median, writeWav, inParallel, isWorker, work } from "./render_song.mjs";

const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
const read = (url) => Object.entries(JSON.parse(readFileSync(url, "utf-8")).songs);
const built = (kind) => read(new URL(`../../songs/${kind}.json`, import.meta.url)).map(([id, song]) => [`${kind}:${id}`, song]);
/** The songs a run is about: [[id, song]]. */
function pick({ songs, globe, check, which }) {
  if (songs) { const all = read(pathToFileURL(resolve(songs))); return which.length ? which.map((w) => (/^\d+$/.test(w) ? all[w] : all.find(([id]) => id === w))) : all; }
  if (check) return [...built("grid"), ...built("globe")];
  if (!which.length) return built(globe ? "globe" : "grid");
  const grid = built("grid"), all = which.some((w) => !/^\d+$/.test(w)) ? [...grid, ...built("globe")] : grid;
  return which.map((w) => (/^\d+$/.test(w) ? grid[w] : all.find(([id]) => id === w)));
}
/** What NO_COMP turns off: the parts' own compression and warmth. */
const NO_COMP = { "part0.comp": 0, "part0.drive": 0, "part1.comp": 0, "part1.drive": 0 };

const signed = (v) => (v > 0 ? "+" : "") + v;
/** A song's mix in words. */
export function describe(song) {
  const f = song.fx;
  if (!f?.parts) return "no mix of its own: plays with its style's room, echo and pumping";
  const comp = (c, what) => (c ? `${what} ${c.style} ${Math.round(c.amount * 100)}%` : ""), trims = PARTS.filter((r) => f.parts[r]).map((r) => {
    const t = r === "pad" ? song.pad : song.tracks[r], p = f.parts[r];
    return `${r} ${signed(p.trim)}${p.sampled != null ? ` (recorded ${t.sample} ${signed(p.sampled)})` : ""}`;
  });
  return [`${f.front} in front`, `${f.bass} bass`, f.duck ? `pumping ${f.duck} dB` : "no pumping", comp(f.drums, "drums"), comp(f.bassComp, "bass"),
    `room ${f.reverb.time} s`, f.echo.amount ? `echo ${Math.round(f.echo.amount * 100)}%` : "no echo", `low ${signed(f.tone.low)} dB, high ${signed(f.tone.high)} dB`,
    `whole song ${signed(f.out)} dB`].filter(Boolean).join(", ") + `\n      levels: ${trims.join(", ")}`;
}

/**
 * How early a window starts (seconds). Notes are played a little before or after the beat, and a
 * window that starts right on it can hold just the first few milliseconds of the next note after
 * two silent bars. Any sound looks bright in so short a slice, so each note is measured whole.
 */
const EARLY = 0.025;
/** Every two bars' level and share of energy above 2.5 kHz in dB, measured as tools/tone_check.gd does. */
function treble({ l, r }, bpm) {
  const a = Math.exp((-2 * Math.PI * 2500) / SR), lp = [0, 0, 0, 0], out = [];
  for (let w = 0, f = 0, end; (end = Math.round((++w * SR * 480) / bpm - EARLY * SR)) <= l.length; f = end) {
    let all = 0, hi = 0;
    for (let i = f; i < end; i++) {
      let x = (l[i] + r[i]) / 2;
      all += x * x;
      for (let k = 0; k < 4; k++) { lp[k] = x + a * (lp[k] - x); x -= lp[k]; }
      hi += x * x;
    }
    out.push({ level: 10 * Math.log10(all / (end - f) + 1e-12), high: 10 * Math.log10((hi + 1e-15) / (all + 1e-12)) });
  }
  return out;
}
/** What a sound loses when both speakers play the same (dB): 0 for a centred sound, -3 for two unrelated sides. */
function inMono({ l, r }) {
  let mono = 0, all = 0;
  for (let i = 0; i < l.length; i++) { mono += (l[i] + r[i]) ** 2 / 2; all += l[i] * l[i] + r[i] * r[i]; }
  return 10 * Math.log10((mono + 1e-12) / (all + 1e-12));
}
/** The most a song, its bass or drums, and any other part may lose in mono (dB). */
const MONO = { all: -2.5, low: -2, part: -6 };
/** As in tools/tone_check.gd. */
const SHRILL = { drums: -8, bass: -30 };
/** Everything after the parts' own chain left out, to hear a part as its compressor and warmth leave it. */
const BARE = { "comp.on": 0, "limit.on": 0, "out.gain": 0, "eq.low": 0, "eq.high": 0, "duck.depth": 0, "part0.reverb": 0, "part1.reverb": 0, "part0.echo": 0, "part1.echo": 0 };

let list = null;
function job(k, opt) {
  list ??= pick(opt);
  const [id, song] = list[k];
  const own = opt.noMix ? { ...song, fx: undefined } : song, stems = renderStems(id, own, { samples: opt.samples });
  if (!opt.check) {
    const mix = mixWithFx(own, stems, { pumping: !opt.noPumping, override: opt.noPartComp ? NO_COMP : {} }), { lufs, peak } = loudness(mix), took = mix.took;
    writeWav(resolve(opt.out, opt.names[k]), mix);
    return { lufs, peak, limit: took.limit };
  }
  const mix = mixWithFx(own, stems), { lufs, peak } = loudness(mix), parts = Object.fromEntries(Object.entries(stems.parts).map(([r, p]) => [r, loudness(p).lufs])), tone = {};
  for (const role of ["drums", "bass"]) if (stems.parts[role]) {
    const alone = { ...stems, parts: { [role]: stems.parts[role] } };
    const [before, after] = [NO_COMP, {}].map((o) => treble(mixWithFx(own, alone, { override: { ...BARE, ...o } }), song.bpm)), loudest = Math.max(...before.map((w) => w.level));
    // Bars more than 30 dB under the part's loudest are a tail ringing out, not the part.
    const heard = before.map((w, i) => ({ was: w.high, is: after[i].high, level: w.level })).filter((w) => w.level > loudest - 30 && w.level > -60);
    if (heard.length) tone[role] = { was: Math.max(...heard.map((w) => w.was)), is: Math.max(...heard.map((w) => w.is)), added: Math.max(...heard.map((w) => w.is - w.was)),
      // A bass is under its limit whatever made it bright; hats alone in a bar are over the drums', so there only added treble counts.
      shrill: heard.some((w) => w.is > SHRILL[role] && (role === "bass" || w.is > w.was + 0.5)), before: heard.some((w) => w.was > SHRILL[role]) };
  }
  const tuned = Object.entries(parts).filter(([r, v]) => !["drums", "bass", song.fx?.front].includes(r) && v > -70);
  const mono = { all: inMono(mix), parts: Object.fromEntries(Object.entries(stems.parts).filter(([r]) => parts[r] > -60).map(([r, p]) => [r, inMono(p)])) };
  return { id, title: song.title, mono, family: song.family, heavy: song.fx?.bass === "heavy", lufs, peak, limit: mix.took.limit, synBass: balance(stems).synBass, clear: tuned.length && song.fx ? parts[song.fx.front] - Math.max(...tuned.map(([, v]) => v)) : null, tone };
}

/** Turns a WAV written by writeWav down by `db`. */
function quieter(path, db) {
  const b = readFileSync(path), g = 10 ** (db / 20);
  for (let i = 44; i + 1 < b.length; i += 2) b.writeInt16LE(Math.round(b.readInt16LE(i) * g), i);
  writeFileSync(path, b);
}

if (isWorker && workerData.extra.tool === "song_mixes") work(job);
else if (isMainThread && import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const args = process.argv.slice(2), has = (k) => args.includes(`--${k}`), value = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const opt = { tool: "song_mixes", songs: value("songs"), globe: has("globe"), check: has("check"), which: args.filter((a) => !a.startsWith("--")), samples: !has("no-samples"),
    out: value("wav"), noPartComp: has("no-part-comp"), noPumping: has("no-pumping"), noMix: has("no-mix") };
  const songs = pick(opt), missing = opt.which.filter((_, i) => !songs[i]), jobs = Math.max(1, Math.min(20, availableParallelism() - 8)), f = (v, n = 6) => (v == null ? "-" : v.toFixed(1)).padStart(n);
  if (missing.length) { console.error(`no such song: ${missing.join(", ")}`); process.exit(1); }
  const run = (ks) => inParallel(new URL(import.meta.url), ks, opt, Math.min(jobs, ks.length));
  const all = songs.map((_, k) => k);
  if (opt.check) {
    const rows = await run(all.filter((k) => k % Number(value("every") || 1) === 0)), at = (a, q) => { const s = a.filter((v) => v !== null).sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
    if (value("json")) writeFileSync(value("json"), JSON.stringify(rows));
    for (const fam of ["", "song", "groove", "journey", "ambient"]) {
      const r = rows.filter((x) => !fam || x.family === fam), col = (k) => r.map((x) => x[k]);
      console.log(`${(fam || "all").padEnd(8)} ${String(r.length).padStart(3)} songs  ${f(at(col("lufs"), 0.5))} LUFS (most ${f(at(col("lufs"), 0.1), 0)} to ${f(at(col("lufs"), 0.9), 0)})  peak ${f(at(col("peak"), 1))}  limiter ${f(at(col("limit"), 0.5), 0)} dB, worst ${f(at(col("limit"), 1), 0)}  synths over bass ${f(at(col("synBass"), 0.5), 0)} dB  main idea in front in ${r.filter((x) => x.clear === null || x.clear > 0).length}`);
    }
    let bad = 0;
    for (const role of ["drums", "bass"]) {
      const r = rows.filter((x) => x.tone[role]), col = (k) => r.map((x) => x.tone[role][k]), over = r.filter((x) => x.tone[role].shrill);
      bad += over.length;
      console.log(`${role.padEnd(6)} above 2.5 kHz, in the brightest two bars: worst ${f(Math.max(...col("is")), 0)} dB after their compression and warmth, ${f(Math.max(...col("was")), 0)} without; added ${signed(+median(col("added")).toFixed(1))} dB usually, ${signed(+Math.max(...col("added")).toFixed(1))} at most; ${over.length} of ${r.length} made shrill (over ${SHRILL[role]} dB); ${r.filter((x) => x.tone[role].before).length} have bars over it with or without them`);
    }
    const thin = rows.flatMap((x) => [["the whole song", x.mono.all, MONO.all], ...Object.entries(x.mono.parts).map(([r, v]) => [r, v, ["drums", "bass"].includes(r) ? MONO.low : MONO.part])].filter(([, v, most]) => v < most).map(([what, v]) => `${x.id} ${x.title}: ${what} loses ${f(-v, 0)} dB`));
    const roles = PARTS.filter((r) => rows.some((x) => x.mono.parts[r] != null)), mono = (g) => { const v = rows.map(g).filter((x) => x != null); return `${f(median(v), 0)} (worst ${f(Math.min(...v), 0)})`; };
    console.log(`in mono: whole songs ${mono((x) => x.mono.all)} dB; ${roles.map((r) => `${r} ${mono((x) => x.mono.parts[r])}`).join(", ")}; ${thin.length} lose too much`);
    for (const t of thin.slice(0, 20)) console.log(`  ${t}`);
    console.log(`song_mixes: ${bad || thin.length ? `${bad} shrill part(s), ${thin.length} lost in mono` : "OK"}`);
    process.exitCode = bad || thin.length ? 1 : 0;
  } else if (opt.out) {
    mkdirSync(opt.out, { recursive: true });
    opt.names = songs.map(([id, s]) => `${s.family}-${s.title.replace(/[^A-Za-z0-9]+/g, "-")}-${id.replace(/[^A-Za-z0-9-]+/g, "_")}${opt.noMix ? "-no-mix" : opt.noPartComp ? "-no-part-comp" : opt.noPumping ? "-no-pumping" : ""}.wav`);
    const rows = await run(all), to = Number(value("lufs"));
    rows.forEach((r, k) => {
      const down = value("lufs") ? Math.min(0, to - r.lufs) : 0;
      if (down < -0.05) quieter(resolve(opt.out, opt.names[k]), down);
      console.log(`${opt.names[k]}  ${f(r.lufs + down)} LUFS, peak ${f(r.peak + down)}, limiter at most ${f(r.limit, 0)} dB`);
    });
  } else songs.forEach(([id, s], k) => console.log(`${String(opt.which[k] ?? k).padStart(3)} ${s.title} (${id}, ${s.family}, ${s.set ?? "no set"}, ${s.bpm} bpm)\n      ${opt.noMix ? describe({ ...s, fx: null }) : describe(s)}`));
}
