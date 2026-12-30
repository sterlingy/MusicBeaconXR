// Measures which notes each bass sound can play (the lowest short note, the
// lowest held one and the highest) and writes them with the lists of sounds:
// SOUND_RANGES in web/src/kitcatalog.js, "ranges" in data/kit_catalog.json. The
// generators and players keep basses inside them (web/src/ranges.js). The
// design tools do this whenever they write the lists; run it alone after
// changing a bass preset, SynthKit's bass or the recorded basses.
//
//   node web/tools/measure_ranges.mjs          measure and write
//   node web/tools/measure_ranges.mjs --table  print the ranges as they are

import { readLists, writeLists } from "./preset_lab.mjs";

const lists = readLists();
if (process.argv.includes("--table")) {
  const note = (m) => ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][m % 12] + (Math.floor(m / 12) - 1), family = Object.fromEntries(lists.catalog.bass.map((e) => [e[0], e[1]]));
  console.log("| Sound | Family | Lowest short | Lowest held | Highest |\n|---|---|---|---|---|");
  for (const [name, r] of Object.entries(lists.catalog.ranges.bass)) console.log(`| ${name.replace("sample:", "") || "(base sound)"} | ${family[name] || (name ? "recorded" : "")} | ${note(r.short)} | ${note(r.held)} | ${note(r.high)} |`);
} else writeLists(lists);
