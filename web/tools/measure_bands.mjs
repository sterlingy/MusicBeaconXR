// Measures where every sound the songs can choose is strong, so a new song's mix can
// make room (src/space.js): how loud it is at 200 to 500 Hz, where parts pile up into
// mud, and at 1 to 4 kHz, where the lead is heard. Writes web/src/soundbands.js:
// {part: {sound: [dB at 200-500 Hz, dB at 1-4 kHz]}}, both against the sound's loudness;
// "" is the part's typical sound, for one not listed.
//   node web/tools/measure_bands.mjs        (a minute; needs the web sample pack)
// Run it after adding or changing sounds or samples, then export_songs.mjs.
import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { renderStems, loudness, median, db, inParallel, isWorker, work } from "./render_song.mjs";
import { bands, N } from "./space_check.mjs";
import { generateSong } from "../src/song.js";

const SEEDS = 5000, WANT = 4, PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];

function measure({ seed, role, sampled }) {
  const song = generateSong(seed);
  delete song.fx;
  for (const r of Object.keys(song.tracks)) if (r !== role) song.tracks[r].level = 0;
  // Eight bars of the part alone, at full level.
  song.form = [{ section: "verse", bars: 8, pad: role === "pad" ? 1 : 0, layers: { [role]: 1 } }];
  const part = renderStems(seed, song, { samples: sampled }).parts[role];
  if (!part) return null;
  const { lufs } = loudness(part);
  if (!(lufs > -65)) return null;
  const b = bands(part, [[200, 500], [1000, 4000]]).stereo;
  return [0, 1].map((k) => db((2 * b.reduce((a, row) => a + row[k], 0)) / (b.length * N * N * 0.375)) - lufs);
}

if (isWorker) work(measure);
else {
  const jobs = [], count = {};
  for (let i = 0; i < SEEDS; i++) {
    const seed = `bands:${i}`, song = generateSong(seed);
    for (const role of PARTS) {
      const t = role === "pad" ? song.pad : song.tracks[role];
      if (role !== "pad" && !(t.level > 0)) continue;
      for (const sampled of t.sample ? [true, false] : [false]) {
        const sound = sampled ? `sample:${t.sample}` : t.kit.preset, key = `${role}/${sound}`;
        if ((count[key] || 0) >= WANT) continue;
        count[key] = (count[key] || 0) + 1;
        jobs.push({ seed, role, sampled, sound });
      }
    }
  }
  const got = await inParallel(new URL(import.meta.url), jobs, {}, Math.max(1, Math.min(24, availableParallelism() - 6))), out = {}, r1 = (v) => Math.round(v * 10) / 10;
  for (const role of PARTS) {
    const by = {}, mid = (rows) => [0, 1].map((k) => r1(median(rows.map((x) => x[k]))));
    jobs.forEach((j, i) => { if (j.role === role && got[i]) (by[j.sound] ||= []).push(got[i]); });
    out[role] = { "": mid(Object.values(by).flat()) };
    for (const sound of Object.keys(by).sort()) out[role][sound] = mid(by[sound]);
    console.log(`${role.padEnd(8)} ${Object.keys(by).length} sounds, typically ${out[role][""].join(" and ")} dB; half the songs within ${[0, 1].map((k) => median(Object.values(by).flatMap((rows) => rows.map((x) => Math.abs(x[k] - median(rows.map((y) => y[k])))))).toFixed(1)).join(" and ")} dB of their sound`);
  }
  writeFileSync(new URL("../src/soundbands.js", import.meta.url), `// Written by web/tools/measure_bands.mjs: how strong each sound is at 200 to 500 Hz and at 1 to 4 kHz, by part, in dB against its loudness.\nexport const SOUND_BANDS = {\n${PARTS.map((r) => `  ${r}: {\n${Object.entries(out[r]).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v).replace(",", ", ")},\n`).join("")}  },\n`).join("")}};\n`);
}
