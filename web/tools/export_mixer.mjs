// Writes tests/fixtures/mixer.json: the notes the website plays for some
// blends of grid songs (no song form, as the app plays them), which the app's
// BeaconMixer must reproduce (tests/mixer_check.gd).
//   node web/tools/export_mixer.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { blend, Harmony, stepEvents } from "../src/mixer.js";

const root = new URL("../../", import.meta.url);
const { songs } = JSON.parse(readFileSync(new URL("songs/grid.json", root)));
const ids = Object.keys(songs);
const BARS = 16;
const cases = [];
for (let i = 0; i < 25; i++) {
  // One song alone, or two or three with uneven shares.
  const shares = [[1], [0.6, 0.4], [0.5, 0.3, 0.2]][i % 3];
  const blended = shares.map((w, k) => ({ id: ids[(i + k * 7) % 25], w }));
  const active = blended.map((a) => ({ ...a, song: songs[a.id] }));
  const mix = blend(active), harmony = new Harmony(), notes = [], pad = [];
  for (let bar = 0; bar < BARS; bar++) {
    harmony.update(active, bar);
    pad.push(harmony.chordVoices(bar, 3, 4));
    for (let step = 0; step < 16; step++) for (const e of stepEvents(active, mix, harmony, bar, step)) notes.push([bar, step, e.role, e.id, e.voice || "", e.notes, e.vel, e.gate, e.late || 0]);
  }
  cases.push({ active: blended, pad, notes });
}
writeFileSync(new URL("tests/fixtures/mixer.json", root), JSON.stringify({ bars: BARS, cases }));
console.log(`mixer fixture: ${cases.length} blends, ${cases.reduce((n, c) => n + c.notes.length, 0)} notes`);
