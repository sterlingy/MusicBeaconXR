// Writes tests/fixtures/mixer.json: the notes the website plays for some
// blends of grid songs (no song form, as the app plays them), which the app's
// BeaconMixer must reproduce (tests/mixer_check.gd).
//   node web/tools/export_mixer.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { blend, Harmony, padChord, stepEvents, FROM_MIX } from "../src/mixer.js";
import { sampled } from "../src/ranges.js";
import { KIT_SOUNDS } from "../src/kitsounds.js";
import { SAMPLE_CHOICES } from "../src/song.js";

const root = new URL("../../", import.meta.url);
const { songs } = JSON.parse(readFileSync(new URL("songs/grid.json", root)));
const ids = Object.keys(songs);
const BARS = 16;
const cases = [];
for (let i = 0; i < 25; i++) {
  // One song alone, or two or three with uneven shares.
  const shares = [[1], [0.6, 0.4], [0.5, 0.3, 0.2]][i % 3];
  const blended = shares.map((w, k) => ({ id: ids[(i + k * 7) % 25], w }));
  // Then every third blend with every part on other sounds, as after Swap sound or while a new one loads.
  const active = blended.map((a) => ({ ...a, song: songs[a.id] })), turn = Math.floor(i / 3) % 3;
  const other = (part) => { const recorded = SAMPLE_CHOICES[part], at = (list) => list[(i * 7) % list.length]; return turn === 1 ? at(KIT_SOUNDS[part])[0] : i % 2 ? sampled(part === "bass" ? "tuba" : recorded ? at(recorded) : "none") : ""; };
  const sounds = Object.fromEntries(["bass", "keys", "lead", "pluck", "texture", "pad"].map((part) => [part, turn ? other(part) : FROM_MIX]));
  const mix = blend(active), harmony = new Harmony(), notes = [], pad = [];
  for (let bar = 0; bar < BARS; bar++) {
    harmony.update(active, bar);
    pad.push(padChord(harmony, bar, sounds.pad));
    for (let step = 0; step < 16; step++) for (const e of stepEvents(active, mix, harmony, bar, step, sounds)) notes.push([bar, step, e.role, e.id, e.voice || "", e.notes, e.vel, e.gate, e.late || 0, e.lift || 0, e.trim || 0]);
  }
  cases.push({ active: blended, sounds, pad, notes });
}
writeFileSync(new URL("tests/fixtures/mixer.json", root), JSON.stringify({ bars: BARS, cases }));
console.log(`mixer fixture: ${cases.length} blends, ${cases.reduce((n, c) => n + c.notes.length, 0)} notes`);
