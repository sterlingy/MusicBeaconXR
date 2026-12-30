// Measures how loud every sound the songs can choose plays, so a new song's mix
// can balance its parts (src/songmix.js). For each part and sound it takes songs that
// play it, renders that part alone, and takes away the song's own level and how
// busy its notes are. Writes web/src/soundlevels.js: {part: {sound: [loudness (LUFS)
// and usual peak (dB) at level 1]}}; "" is the part's typical sound, for one not listed.
//   node web/tools/measure_sounds.mjs        (about 15 minutes; needs the web sample pack)
// Run it after adding or changing sounds or samples, then export_songs.mjs.
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { SR, renderStems, loudness, median, inParallel, isWorker, work } from "./render_song.mjs";
import { generateSong } from "../src/song.js";
import { density, padLevel, DENSITY } from "../src/songmix.js";

const SEEDS = 9000, WANT = 8, WANT_RECORDED = 30; // songs per sound; a recorded one plays in many songs
const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
const trackOf = (song, role) => (role === "pad" ? song.pad : song.tracks[role]);

function measure({ seed, role, sampled }) {
  const song = generateSong(seed);
  delete song.fx; // its level as the notes and the generator have it
  for (const r of Object.keys(song.tracks)) if (r !== role) song.tracks[r].level = 0;
  const part = renderStems(seed, song, { samples: sampled }).parts[role];
  if (!part) return null;
  const { lufs, peak } = loudness(part), level = role === "pad" ? padLevel(song) : song.tracks[role].level, peaks = [];
  if (!(lufs > -65)) return null;
  for (let f = 0; f + SR / 100 <= part.l.length; f += SR / 100) {
    let m = 0;
    for (let i = f; i < f + SR / 100; i++) m = Math.max(m, Math.abs(part.l[i]), Math.abs(part.r[i]));
    if (m > 10 ** ((peak - 40) / 20)) peaks.push(20 * Math.log10(m));
  }
  peaks.sort((a, b) => a - b);
  const gain = 20 * Math.log10(level);
  return [lufs - gain - DENSITY[role] * density(song, role), peaks[Math.floor(peaks.length * 0.95)] - gain];
}

if (isWorker) work(measure);
else {
  const jobs = [], count = {};
  for (let i = 0; i < SEEDS; i++) {
    const seed = `levels:${i}`, song = generateSong(seed);
    for (const role of PARTS) {
      const t = trackOf(song, role);
      if (role !== "pad" && !(t.level > 0)) continue;
      if (role === "pad" && !song.form.some((f) => (f.pad ?? 1) > 0)) continue;
      for (const sampled of t.sample ? [true, false] : [false]) {
        const sound = sampled ? `sample:${t.sample}` : t.kit.preset, key = `${role}/${sound}`;
        if ((count[key] || 0) >= (sampled ? WANT_RECORDED : WANT)) continue;
        count[key] = (count[key] || 0) + 1;
        jobs.push({ seed, role, sampled, sound });
      }
    }
  }
  console.log(`${Object.keys(count).length} sounds, ${jobs.length} parts to play`);
  const got = await inParallel(new URL(import.meta.url), jobs, {}, Math.max(1, Math.min(26, availableParallelism() - 6))), out = {};
  const r1 = (v) => Math.round(v * 10) / 10;
  for (const role of PARTS) {
    const by = {};
    jobs.forEach((j, i) => { if (j.role === role && got[i]) (by[j.sound] ||= []).push(got[i]); });
    const mid = (rows) => [r1(median(rows.map((x) => x[0]))), r1(median(rows.map((x) => x[1])))];
    out[role] = { "": mid(Object.values(by).flat()) };
    for (const sound of Object.keys(by).sort()) out[role][sound] = mid(by[sound]);
    const off = Object.values(by).flatMap((rows) => rows.map((x) => Math.abs(x[0] - median(rows.map((y) => y[0])))));
    console.log(`${role.padEnd(8)} ${Object.keys(by).length} sounds, half the songs within ${median(off).toFixed(1)} dB of their sound's loudness`);
  }
  writeFileSync(new URL("../src/soundlevels.js", import.meta.url), `// Written by web/tools/measure_sounds.mjs: how loud each sound plays at level 1, by part: [loudness (LUFS), usual peak (dB)].\nexport const SOUND_LEVELS = {\n${PARTS.map((r) => `  ${r}: {\n${Object.entries(out[r]).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v).replace(",", ", ")},\n`).join("")}  },\n`).join("")}};\n`);
}
