// Mix effects: the same settings as the app, and a mix that never clips.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { cases, FIXTURE } from "../tools/export_mix_fx.mjs";
import { mixFx, songFx, FX_PARTS, LIVE_INPUT, FAMILY_FX } from "../src/mixfx.js";
import { blend } from "../src/mixer.js";
import { generateSong, validateSong } from "../src/song.js";
import * as Remix from "../src/remix.js";

const hasKit = existsSync(new URL("../../addons/synthkit/web/synthkit.wasm", import.meta.url));
const solo = (song) => [{ id: "a", w: 1, song }];

test("the fixture the app is checked against is up to date", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(cases())), JSON.parse(readFileSync(FIXTURE, "utf-8")).cases, "run node web/tools/export_mix_fx.mjs");
});

test("a song's own effects win over its family's, and bad values are ignored", () => {
  const f = songFx({ family: "groove", fx: { duck: 5, reverb: { time: 3 } } });
  assert.equal(f.duck, 5);
  assert.equal(f.reverbTime, 3);
  assert.equal(f.feedback, FAMILY_FX.groove.feedback);
  assert.equal(songFx({ family: "groove", fx: { reverb: { time: NaN } } }).reverbTime, FAMILY_FX.groove.reverb);
  assert.equal(songFx({ family: "nonsense" }).reverbTime, FAMILY_FX.song.reverb);
  const song = generateSong("fx:1");
  song.fx = { reverb: { time: 3 } };
  assert.deepEqual(validateSong(song), []);
  assert.deepEqual(Remix.remixSong(song, { ...Remix.defaults(), on: true, brightness: 0.5 }).fx, song.fx, "Remix keeps a song's effects");
});

test("walking from one song to another turns one room into the other, with no jump", () => {
  const a = generateSong("fx:a", { family: "groove" }), b = generateSong("fx:b", { family: "ambient" });
  const walk = (n) => Array.from({ length: n + 1 }, (_, i) => {
    const active = [{ id: "a", w: 1 - i / n, song: a }, { id: "b", w: i / n, song: b }];
    const mix = blend(active), p = mixFx(active, mix);
    // What a silent part would send doesn't matter (its settings may step there).
    FX_PARTS.forEach((r, j) => { if (r !== "pad") for (const k of ["reverb", "echo"]) p[`part${j}.${k}`] *= Math.min(1, mix.roles[r].gain / 0.05); });
    return p;
  });
  // Ten times finer steps make every move about ten times smaller; a jump would stay as big.
  const biggest = (w, k) => Math.max(...w.slice(1).map((p, i) => Math.abs(p[k] - w[i][k])));
  const coarse = walk(50), fine = walk(500);
  for (const k of Object.keys(coarse[0])) if (k !== "echo.time") {
    const range = Math.max(...fine.map((p) => p[k])) - Math.min(...fine.map((p) => p[k]));
    assert.ok(biggest(fine, k) <= Math.max(1e-9, 0.03 * range), `${k} moves smoothly: ${biggest(fine, k)} in one step of ${range}`);
    assert.ok(biggest(coarse, k) <= Math.max(1e-9, 0.3 * range), `${k} moves smoothly`);
  }
});

test("switched off, only the limiter and the level stay", () => {
  const song = generateSong("fx:g", { family: "groove" }), p = mixFx(solo(song), blend(solo(song)), { effects: false });
  assert.equal(p["limit.on"], 1);
  assert.equal(p["comp.on"], 0);
  assert.equal(p["duck.depth"], 0);
  FX_PARTS.forEach((_, i) => { assert.equal(p[`part${i}.reverb`], 0); assert.equal(p[`part${i}.echo`], 0); });
});

test("a full mix stays under -1 dB, at the engine's own settings", { skip: !hasKit && "addons/synthkit not checked out" }, async () => {
  const { renderStems, mixWithFx, loudness, MixFxCore, wasm } = await import("../tools/render_song.mjs");
  const core = new MixFxCore(wasm, 48000, { log: () => {}, isolated: true }), known = new Set(core.params().map((p) => p.id));
  core.destroy();
  for (const family of ["song", "groove", "journey", "ambient"]) {
    const song = generateSong(`family:${family}:1`, { family }), stems = renderStems("x", song, { samples: false, fromBar: 16, maxBars: 8 });
    for (const id of Object.keys(mixFx(solo(song), blend(solo(song))))) assert.ok(known.has(id), `SynthKit has ${id}`);
    for (const quality of [0, 1, 2]) {
      const m = mixWithFx(song, stems, { quality }), { peak, lufs } = loudness(m);
      assert.ok(peak <= -0.99, `${family} tier ${quality}: peak ${peak.toFixed(2)} dB`);
      assert.ok(lufs > -26 && lufs < -9, `${family} tier ${quality}: ${lufs.toFixed(1)} LUFS`);
    }
    assert.ok(FX_PARTS.length <= LIVE_INPUT);
  }
});
