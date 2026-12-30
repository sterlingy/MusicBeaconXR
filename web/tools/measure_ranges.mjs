// Measures which notes each sound can play (the lowest and the highest; for a
// bass also the lowest held one), and how long the keys', plucks' and textures'
// sounds live on, and writes both with the lists of sounds: SOUND_RANGES and
// SOUND_TAILS in web/src/kitcatalog.js, "ranges" and "tails" in
// data/kit_catalog.json. The generators and players keep every part but the
// drums inside its ranges (web/src/ranges.js). The design tools do this whenever
// they write the lists; run it alone after changing a preset, SynthKit or the
// recorded instruments. About a minute.
//
//   node web/tools/measure_ranges.mjs          measure and write
//   node web/tools/measure_ranges.mjs --table  print them as they are

import { workerData } from "node:worker_threads";
import { measureSound, PARTS, readLists, writeLists } from "./preset_lab.mjs";
import { isWorker, work } from "./render_song.mjs";

if (isWorker) {
  if (workerData.extra.tool === "measure_ranges") work((job, { lists }) => measureSound(job, lists));
} else if (process.argv.includes("--table")) {
  const { catalog } = readLists(), note = (m) => ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][m % 12] + (Math.floor(m / 12) - 1);
  for (const part of PARTS.filter((p) => catalog.ranges[p])) {
    const family = Object.fromEntries(catalog[part].map((e) => [e[0], e[1]])), tails = catalog.tails[part], bass = part === "bass";
    const cols = ["Sound", "Family", ...(bass ? ["Lowest short", "Lowest held"] : ["Lowest"]), "Highest", ...(tails ? ["Rise (s)", "Held (dB)", "Tail (s)"] : [])];
    console.log(`\n### ${part}\n\n| ${cols.join(" | ")} |\n|${"---|".repeat(cols.length)}`);
    for (const [name, r] of Object.entries(catalog.ranges[part])) console.log(`| ${[name.replace("sample:", "") || "(base sound)", family[name] || (name ? "recorded" : ""), note(r.short), ...(bass ? [note(r.held)] : []), note(r.high), ...(tails?.[name] || [])].join(" | ")} |`);
  }
} else await writeLists(readLists());
