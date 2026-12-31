// Writes tests/fixtures/mixer.json: the notes the website plays for some
// blends of grid songs (no song form, as the app plays them), which the app's
// BeaconMixer must reproduce (tests/mixer_check.gd).
//   node web/tools/export_mixer.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { blend, Harmony, padChord, padBends, stepEvents, FROM_MIX } from "../src/mixer.js";
import { NoteBends } from "../src/bends.js";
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
  const mix = blend(active), harmony = new Harmony(), notes = [], pad = [], moving = new NoteBends(), sent = [], sec = 0.1 + 0.005 * i;
  for (let bar = 0; bar < BARS; bar++) {
    harmony.update(active, bar);
    const chord = padChord(harmony, bar, sounds.pad), at = bar * 16 * sec;
    if (JSON.stringify(chord) !== JSON.stringify(pad.at(-1))) moving.strike("pad", chord, at, 16 * sec, sec);
    else moving.settle("pad", at);
    moving.move("pad", at, sec, padBends(harmony, bar, chord, sounds.pad));
    pad.push(chord);
    for (let step = 0; step < 16; step++) {
      for (const e of stepEvents(active, mix, harmony, bar, step, sounds)) {
        notes.push([bar, step, e.role, e.id, e.voice || "", e.notes, e.vel, e.gate, e.late || 0, e.lift || 0, e.trim || 0, (e.bends || []).map((b) => [b.note, b.pts]), e.vib || 0]);
        if (e.role !== "drums") moving.strike(e.role, e.notes, at + (step + (e.late || 0)) * sec, (e.gate * 0.95 - (e.late || 0)) * sec, sec, e.bends, e.vib);
      }
      sent.push(...moving.take(at + (step + 1) * sec));
    }
  }
  // What the players send to SynthKit's note bend: how many, their sums, and a few of them.
  const sum = (k) => sent.reduce((a, x) => a + x[k], 0);
  cases.push({ active: blended, sounds, pad, notes, sec, bends: [sent.length, sum(1), sum(2), sum(3)], some: sent.filter((_, k) => k % 97 === 0) });
}
writeFileSync(new URL("tests/fixtures/mixer.json", root), JSON.stringify({ bars: BARS, cases }));
console.log(`mixer fixture: ${cases.length} blends, ${cases.reduce((n, c) => n + c.notes.length, 0)} notes, ${cases.reduce((n, c) => n + c.bends[0], 0)} bends`);
