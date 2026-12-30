// Measures how far under the written note each bass sound really plays, and how
// much louder it gets when it's moved up, and writes both with the lists of
// sounds (BASS_DEPTH in web/src/kitcatalog.js, bassDepth in
// data/kit_catalog.json). The players use it to keep short low notes from
// turning into pops (web/src/mixer.js lineLift). The design tools do this
// whenever they write the lists; run it alone after changing a bass preset or
// SynthKit's bass.
//
//   node web/tools/measure_bass.mjs

import { readLists, writeLists, bassDepths } from "./preset_lab.mjs";

const lists = readLists();
if (process.argv.includes("--dry")) for (const [name, d] of Object.entries(bassDepths(lists))) console.log(`${(name || "(base sound)").padEnd(18)} ${d[0]} octave(s) under the note; ${d[1]} dB one octave up, ${d[2]} dB two`);
else writeLists(lists);
