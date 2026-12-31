// Chooses the built-in songs: the best of many for every beacon, unlike the ones around it.
//
//   node web/tools/pick_songs.mjs --shortlist=<folder>   writes 16 songs per beacon, all in the style of its
//        first (a few minutes), leaves out the faulty ones and keeps the best three as packs, <folder>/short-0.json to short-9.json. Then measure each:
//        node web/tools/song_mixes.mjs --check --songs=<folder>/short-0.json --json=<folder>/heard-0.json
//   node web/tools/pick_songs.mjs --choose=<folder>      chooses from what was measured, and writes web/src/songpicks_table.js
//   node web/tools/pick_songs.mjs --report               the set as it stands: styles, keys, sound sets, and how alike neighbours are
//
// Then run web/tools/export_songs.mjs. The rules for a good song are tendencies: a fault costs points, and
// everything within a few points of the best is as good, so the choice between them is made for variety.
// It judges what's written and what can be measured. Nobody has listened to these songs one by one.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { generateSong } from "../src/song.js";
import { makeGridField, makeGlobeField, greatCircleKm } from "../src/beacons.js";
import { PILOT, builtInSong } from "../src/songpicks.js";
import { look } from "./section_changes.mjs";
import { written } from "./space_check.mjs";

const TRIES = 16, MOST = 500, KEEP = 3, PACKS = 10;
/** A beacon's songs compete only with their own kind, that of its first song: otherwise the easy styles win and the set loses its variety. */
const kindOf = (s) => `${s.family}, ${s.fx.front === "lead" || s.fx.front === "pluck" ? "a tune" : "keys"} in front`;
const fields = [makeGridField(5, 100), makeGlobeField(10)];
const spots = fields.flatMap((f) => f.beacons.map((b) => ({ kind: f.kind, id: b.id, pos: b.pos, pilot: f.kind === "globe" ? PILOT[b.id] : undefined })));
const args = process.argv.slice(2), value = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const seedOf = (s, k) => `${s.kind}:${s.id}${k ? `#${k}` : ""}`;

/** What's wrong with a song as written, in points, and what for. */
export function faults(s) {
  const out = {}, add = (k, v) => { if (v > 0) out[k] = +v.toFixed(2); }, bar = 240 / s.bpm, amb = s.family === "ambient";
  const w = written(s), front = s.fx.front, t = s.tracks[front], bars = s.form.reduce((a, f) => a + f.bars, 0), minutes = (bars * bar) / 60;
  add("changes", look(s).lines.length * 1.5);
  add("lone bass", w.bare >= 8 ? 1 + (w.bare - 8) * 0.15 : 0);
  add("slow start", Math.max(0, (w.first ?? 99) - 3) * 0.3 + Math.max(0, (w.tune ?? 99) - (amb ? 14 : 18)) * 0.1);
  add("length", Math.max(0, 2.2 - minutes) * 2 + Math.max(0, minutes - 4.7) * 2);
  // The tune: how far it leaps, how wide and how busy it is, and how long it's away.
  const notes = [];
  t?.pattern?.forEach?.((b) => b?.forEach((x) => x && notes.push(x.d + 7 * (x.o || 0))));
  if (["lead", "pluck"].includes(front) && notes.length) {
    const wide = Math.max(...notes) - Math.min(...notes), per = notes.length / t.pattern.length, leaps = notes.slice(1).filter((d, k) => Math.abs(d - notes[k]) > 4).length / notes.length;
    const same = notes.slice(1).filter((d, k) => d === notes[k]).length / notes.length;
    if (front === "lead") add("leaps", Math.max(0, leaps - 0.12) * 8);
    add("narrow", wide < 3 ? 1 : 0);
    add("wide", front === "lead" ? Math.max(0, wide - 12) * 0.4 : 0);
    add("one note", Math.max(0, same - 0.45) * 5);
    add("sparse tune", Math.max(0, (amb ? 0.7 : 1.4) - per) * 2);
    add("busy tune", front === "lead" ? Math.max(0, per - 6) * 0.7 : 0);
    let away = 0, most = 0, heard = 0;
    for (const f of s.form) for (let b = 0; b < f.bars; b++) {
      const on = f.layers[front] > 0 && b >= f.bars * (f.enter?.[front] ?? 0) && b < f.bars * (f.leave?.[front] ?? 1);
      if (on) { heard++; away = 0; } else most = Math.max(most, ++away);
    }
    add("tune away", Math.max(0, most * bar - 45) * 0.05);
    add("tune little heard", Math.max(0, 0.4 - heard / bars) * 6);
  }
  const looks = new Set(s.form.map((f) => Object.keys(f.layers).filter((r) => f.layers[r] > 0).join() + (f.pad > 0)));
  add("sameness", Math.max(0, (amb || s.family === "groove" ? 3 : 4) - looks.size) * 0.7);
  if (s.title === "Moss Station") add("title", 9); // a song by this name is the one the user liked least
  return out;
}
/** What's wrong with it as measured (a row of song_mixes --check). */
export function heardFaults(r) {
  const out = {}, add = (k, v) => { if (v > 0) out[k] = +v.toFixed(2); }, amb = r.family === "ambient";
  add("shrill", ["drums", "bass"].filter((p) => r.tone[p]?.shrill).length * 20 + (r.tone.drums?.before ? 1 : 0));
  add("mono", (r.mono.all < -2.5 || Object.entries(r.mono.parts).some(([p, v]) => v < (["drums", "bass"].includes(p) ? -2 : -6))) ? 20 : 0);
  add("squashed", Math.max(0, r.limit - 5) * 0.6);
  add("buried tune", r.clear === null ? 0 : Math.max(0, 0.5 - r.clear) * 0.8);
  add("quiet", Math.max(0, (amb ? -19.5 : -16.5) - r.lufs) * 0.8);
  add("loud", Math.max(0, r.lufs + 13) * 1);
  return out;
}
const total = (f) => Object.values(f).reduce((a, b) => a + b, 0);

/** How alike two songs are, 0 to about 10. */
function alike(a, b) {
  const kit = (s, r) => (r === "pad" ? s.pad : s.tracks[r])?.kit?.preset;
  return (a.title === b.title ? 6 : a.title.split(" ").some((w) => b.title.split(" ").includes(w)) ? 0.5 : 0) + (a.set === b.set ? 1.6 : 0) + (a.family === b.family ? 1 : 0)
    + (a.key.root === b.key.root ? 0.6 : 0) + (a.key.mode === b.key.mode ? 0.3 : 0) + (JSON.stringify(a.progression) === JSON.stringify(b.progression) ? 1 : 0)
    + (kit(a, a.fx.front) === kit(b, b.fx.front) ? 1.5 : 0) + (kit(a, "bass") === kit(b, "bass") ? 0.5 : 0) + (Math.abs(a.bpm - b.bpm) < 4 ? 0.3 : 0);
}
/** Each spot's neighbours: the eight nearest, and anything they count as theirs. */
function neighbours() {
  const near = spots.map(() => new Set());
  for (const f of fields) {
    const mine = spots.map((s, i) => [s, i]).filter(([s]) => s.kind === f.kind), far = (a, b) => (f.kind === "grid" ? Math.hypot(a.x - b.x, a.y - b.y) : greatCircleKm(a, b));
    for (const [s, i] of mine) for (const [, j] of mine.filter(([, j]) => j !== i).map(([o, j]) => [far(s.pos, o.pos), j]).sort((x, y) => x[0] - y[0]).slice(0, 8)) { near[i].add(j); near[j].add(i); }
  }
  return near.map((n) => [...n]);
}
/** What counts towards alike(), without the notes. */
const lean = (s) => ({ title: s.title, set: s.set, family: s.family, key: s.key, progression: s.progression, bpm: s.bpm, fx: { front: s.fx.front }, pad: { kit: { preset: s.pad?.kit?.preset } }, tracks: Object.fromEntries(Object.entries(s.tracks).map(([r, t]) => [r, { kit: { preset: t.kit?.preset } }])) });

function report() {
  const songs = spots.map((s) => builtInSong(s.kind, s.id)), near = neighbours(), n = songs.length, by = (g) => Object.entries(songs.reduce((c, s) => { const k = g(s); c[k] = (c[k] || 0) + 1; return c; }, {})).sort((a, b) => b[1] - a[1]);
  const show = (what, rows, most = 40) => console.log(`${what}: ${rows.slice(0, most).map(([k, v]) => `${k} ${v}`).join(", ")}`), pairs = near.flatMap((js, i) => js.filter((j) => j > i).map((j) => [i, j]));
  const minutes = songs.map((s) => (s.form.reduce((a, f) => a + f.bars, 0) * 4) / s.bpm).sort((a, b) => a - b), why = {};
  for (const s of songs) for (const k of Object.keys(faults(s))) why[k] = (why[k] || 0) + 1;
  console.log(`${n} songs, ${minutes[0].toFixed(1)} to ${minutes[n - 1].toFixed(1)} minutes, ${(minutes.reduce((a, b) => a + b) / 60).toFixed(1)} hours in all; ${songs.filter((s) => !total(faults(s))).length} with no fault as written`);
  show("styles", by((s) => s.family)); show("keys", by((s) => s.key.mode)); show("sound sets", by((s) => s.set)); show("in front", by((s) => s.fx.front));
  console.log(`titles: ${by((s) => s.title).length} different, one used ${by((s) => s.title)[0][1]} times at most; tunes' sounds: ${by((s) => s.tracks[s.fx.front]?.kit?.preset ?? "pad").length}`);
  show("faults left", Object.entries(why).sort((a, b) => b[1] - a[1]));
  console.log(`${pairs.length} pairs of neighbours: same title ${pairs.filter(([i, j]) => songs[i].title === songs[j].title).length}, same sound set ${pairs.filter(([i, j]) => songs[i].set === songs[j].set).length}, same tune sound ${pairs.filter(([i, j]) => songs[i].tracks[songs[i].fx.front]?.kit?.preset === songs[j].tracks[songs[j].fx.front]?.kit?.preset).length}; likeness ${(pairs.reduce((a, [i, j]) => a + alike(songs[i], songs[j]), 0) / pairs.length).toFixed(2)} on average`);
}

if (value("shortlist")) {
  const dir = resolve(value("shortlist")), packs = Array.from({ length: PACKS }, () => ({})), rows = {};
  mkdirSync(dir, { recursive: true });
  let clean = 0, tried = 0, n = 0;
  spots.forEach((s) => {
    if (s.pilot) return;
    const all = [];
    let want = null;
    for (let k = 0; k < MOST && all.length < TRIES; k++) {
      const song = generateSong(seedOf(s, k));
      want ??= kindOf(song);
      if (kindOf(song) !== want) continue;
      const f = faults(song);
      tried++;
      clean += !total(f);
      all.push({ k, song, f, cost: total(f) });
    }
    all.sort((a, b) => a.cost - b.cost || a.k - b.k);
    for (const c of all.slice(0, KEEP)) { packs[n++ % PACKS][seedOf(s, c.k)] = c.song; rows[seedOf(s, c.k)] = c.f; }
  });
  packs.forEach((songs, i) => writeFileSync(resolve(dir, `short-${i}.json`), JSON.stringify({ songs })));
  writeFileSync(resolve(dir, "written.json"), JSON.stringify(rows));
  const cost = Object.values(rows).map(total).sort((a, b) => a - b);
  console.log(`${n} songs kept of ${tried} (${clean} of all had no fault); kept ones cost ${cost[n >> 1].toFixed(1)} points usually, ${cost.at(-1).toFixed(1)} at most`);
} else if (value("choose")) {
  const dir = resolve(value("choose")), asWritten = JSON.parse(readFileSync(resolve(dir, "written.json"))), heard = new Map(), songs = {};
  for (let i = 0; i < PACKS; i++) {
    if (!existsSync(resolve(dir, `heard-${i}.json`))) throw Error(`heard-${i}.json is missing: measure short-${i}.json first`);
    for (const r of JSON.parse(readFileSync(resolve(dir, `heard-${i}.json`)))) heard.set(r.id, r);
    Object.assign(songs, JSON.parse(readFileSync(resolve(dir, `short-${i}.json`))).songs);
  }
  // The pilot songs' names stay theirs alone.
  const named = new Set(Object.keys(PILOT).map((id) => builtInSong("globe", id).title));
  const near = neighbours(), pool = spots.map((s) => {
    if (s.pilot) return [{ k: null, song: lean(builtInSong(s.kind, s.id)), cost: 0 }];
    const all = Array.from({ length: MOST }, (_, k) => k).filter((k) => songs[seedOf(s, k)]).map((k) => { const id = seedOf(s, k); return { k, song: lean(songs[id]), cost: total(asWritten[id]) + total(heardFaults(heard.get(id))) + (named.has(songs[id].title) ? 5 : 0) }; });
    return all.sort((a, b) => a.cost - b.cost);
  });
  // Start from the best at each spot, then go round changing any that would suit its neighbours better, until nothing moves.
  const at = pool.map(() => 0), titles = {}, on = (i) => pool[i][at[i]].song;
  pool.forEach((_, i) => { titles[on(i).title] = (titles[on(i).title] || 0) + 1; });
  for (let round = 0, moved = 1; moved && round < 50; round++) {
    moved = 0;
    pool.forEach((p, i) => {
      titles[on(i).title]--;
      const cost = p.map((c) => c.cost + 0.35 * near[i].reduce((a, j) => a + alike(c.song, on(j)), 0) + Math.max(0, (titles[c.song.title] || 0) - 2) * 0.5), best = cost.indexOf(Math.min(...cost));
      if (cost[best] < cost[at[i]] - 1e-9) { at[i] = best; moved++; }
      titles[on(i).title]++;
    });
  }
  const table = { grid: {}, globe: {} };
  spots.forEach((s, i) => { const k = pool[i][at[i]].k; if (k) table[s.kind][s.id] = k; });
  writeFileSync(new URL("../src/songpicks_table.js", import.meta.url), `// Written by web/tools/pick_songs.mjs: which of its songs each beacon plays (globe:<id>#<number>). Beacons left out play their first.\nexport const PICKS = ${JSON.stringify(table)};\n`);
  const cost = pool.map((p, i) => p[at[i]].cost).sort((a, b) => a - b);
  console.log(`chosen: ${spots.length} songs, ${at.filter(Boolean).length} not the best on points but better beside their neighbours; ${cost[cost.length >> 1].toFixed(1)} points usually, ${cost.at(-1).toFixed(1)} at most`);
  spots.map((s, i) => [pool[i][at[i]].cost, s, pool[i][at[i]].k]).sort((a, b) => b[0] - a[0]).slice(0, 8).forEach(([c, s, k]) => { const id = seedOf(s, k); console.log(`  ${c.toFixed(1)} ${id} ${songs[id]?.title} ${JSON.stringify({ ...asWritten[id], ...(heard.has(id) ? heardFaults(heard.get(id)) : {}) })}`); });
} else report();
