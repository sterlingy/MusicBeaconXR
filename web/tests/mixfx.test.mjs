// Mix effects: the same settings as the app, and a mix that never clips.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { cases, FIXTURE } from "../tools/export_mix_fx.mjs";
import { mixFx, songFx, FX_PARTS, LIVE_INPUT, FAMILY_FX } from "../src/mixfx.js";
import { blend } from "../src/mixer.js";
import { generateSong, validateSong } from "../src/song.js";
import { chooseMix, checkMix, partGain, sampledTrim, MIX_RULES, STYLES } from "../src/songmix.js";
import { SOUND_SETS } from "../src/soundsets.js";
import { SOUND_LEVELS } from "../src/soundlevels.js";
import * as Remix from "../src/remix.js";

const hasKit = existsSync(new URL("../../addons/synthkit/web/synthkit.wasm", import.meta.url));
const solo = (song) => [{ id: "a", w: 1, song }];

test("the fixture the app is checked against is up to date", () => {
  // Powers and logarithms may differ in the last digit from one version of Node to the next: a number that close is the same.
  const settle = (got, want) => {
    if (typeof got === "number" && typeof want === "number") return Math.abs(got - want) <= 1e-9 * Math.max(1, Math.abs(want)) ? want : got;
    if (got && want && typeof got === "object" && typeof want === "object") for (const k of Object.keys(got)) if (k in want) got[k] = settle(got[k], want[k]);
    return got;
  };
  const want = JSON.parse(readFileSync(FIXTURE, "utf-8")).cases;
  assert.deepEqual(settle(JSON.parse(JSON.stringify(cases())), want), want, "run node web/tools/export_mix_fx.mjs");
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
    // Nor does a compressor's setting while the part, or the compressed share of it, is silent: it only has to fade in from nothing.
    const unset = { threshold: -24, ratio: 3, attack: 20, release: 120, makeup: 0, mix: 0 };
    ["drums", "bass"].forEach((r, j) => {
      const heard = Math.min(1, mix.roles[r].gain / 0.05), wet = p[`part${j}.comp`] * p[`part${j}.comp_mix`];
      // What counts is how far under the part the compressor starts.
      p[`part${j}.comp_threshold`] -= p[`part${j}.comp`] * 20 * Math.log10(Math.max(mix.roles[r].gain, 1e-4));
      for (const [k, v] of Object.entries(unset)) p[`part${j}.comp_${k}`] = (p[`part${j}.comp_${k}`] - v) * heard * wet;
      p[`part${j}.drive`] *= heard;
      delete p[`part${j}.comp`];
    });
    // Nor a silent part's EQ, or the frequency of a dip that isn't there.
    FX_PARTS.forEach((r, j) => {
      const heard = r === "pad" ? 1 : Math.min(1, mix.roles[r].gain / 0.05), e = `part${j}.eq_`;
      for (const [k, v] of [["mid", 1000], ["low", 110]]) {
        p[`${e}${k}_freq`] = (p[`${e}${k}_freq`] - v) * heard * Math.abs(p[e + k]);
        p[e + k] *= heard;
      }
      p[`${e}low_cut`] = (p[`${e}low_cut`] - 20) * heard;
    });
    FX_PARTS.forEach((r, j) => { if (r !== "pad") for (const k of ["reverb", "echo"]) p[`part${j}.${k}`] *= Math.min(1, mix.roles[r].gain / 0.05); });
    return p;
  });
  // Ten times finer steps make every move about ten times smaller; a jump would stay as big.
  const biggest = (w, k) => Math.max(...w.slice(1).map((p, i) => Math.abs(p[k] - w[i][k])));
  const coarse = walk(50), fine = walk(500);
  // The echo's time and the wait before the reverb are the loudest song's: neither can glide.
  for (const k of Object.keys(coarse[0])) if (k !== "echo.time" && k !== "reverb.predelay") {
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
  for (const i of [0, 1]) { assert.equal(p[`part${i}.comp`], 0); assert.equal(p[`part${i}.drive`], 0); }
  assert.equal(p["eq.low"], 0);
  assert.equal(p["eq.high"], 0);
  const pumps = { ...song, fx: { ...song.fx, duck: 3 } };
  assert.ok(mixFx(solo(pumps), blend(solo(pumps)))["duck.depth"] > 2);
  assert.equal(mixFx(solo(pumps), blend(solo(pumps)), { pumping: false })["duck.depth"], 0);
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

test("a song from before songs had a mix plays as it did", () => {
  const { fx, ...old } = generateSong("fx:g", { family: "groove" });
  assert.ok(fx.parts.drums);
  const mix = blend(solo(old)), p = mixFx(solo(old), mix);
  for (const role of Object.keys(mix.roles)) { assert.equal(mix.roles[role].gain, old.tracks[role].level); assert.equal(mix.roles[role].sampledTrim, 0); }
  assert.equal(partGain(old, "pad"), 1);
  assert.equal(p["out.gain"], 8);
  assert.equal(p["duck.depth"], FAMILY_FX.groove.duck);
  assert.equal(p["reverb.time"].toFixed(6), FAMILY_FX.groove.reverb.toFixed(6));
  for (const id of ["eq.low", "eq.high", "part0.comp", "part1.comp", "part0.drive", "part1.drive"]) assert.equal(p[id], 0, id);
});

test("new songs have their own mix: as often as the rules say, inside the ranges, the main idea in front", () => {
  const n = {}, seen = {};
  for (let i = 0; i < 1600; i++) {
    const s = generateSong(`mix:${i}`), rules = MIX_RULES[s.family], c = (n[s.family] ||= { all: 0, bass: 0, heavy: 0, pump: 0, dry: 0 });
    assert.deepEqual(checkMix(s.fx), []);
    c.all++;
    if (s.fx.parts.bass) c.bass++;
    if (s.fx.bass === "heavy") c.heavy++;
    if (s.fx.duck > 0) { c.pump++; assert.ok(s.fx.duck >= rules.duck[0] && s.fx.duck <= rules.duck[1]); }
    if (s.fx.echo.amount === 0) c.dry++;
    assert.ok(s.fx.reverb.time >= rules.room[0] && s.fx.reverb.time <= rules.room[1]);
    assert.ok(Math.abs(s.fx.tone.low) <= 1.5 && s.fx.tone.high <= 0 && s.fx.tone.high >= -2, "the tone never adds treble");
    if (s.fx.parts.lead) assert.equal(s.fx.front, "lead");
    for (const [role, p] of Object.entries(s.fx.parts)) assert.equal(p.sampled != null, !!(role === "pad" ? s.pad : s.tracks[role]).sample, `${s.title} ${role}`);
    (seen[s.set] ||= []).push(Math.log(s.fx.reverb.time / rules.room[0]) / Math.log(rules.room[1] / rules.room[0]));
  }
  for (const [family, c] of Object.entries(n)) {
    const r = MIX_RULES[family], near = (got, of, want, what) => assert.ok(Math.abs(got / of - want) < 4.5 * Math.sqrt(0.25 / of), `${family}: ${what} ${got} of ${of}`);
    if (c.bass) near(c.heavy, c.bass, r.heavy, "bass-heavy");
    near(c.pump, c.all, r.pump, "pumping");
    near(c.dry, c.all, r.dry, "no echo");
  }
  assert.equal(n.ambient.heavy + n.ambient.pump + n.song.pump, 0);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  for (const sets of Object.values(SOUND_SETS)) {
    for (const s of sets) assert.ok(s.warmth >= -1 && s.warmth <= 1, s.name);
    const by = [...sets].sort((a, b) => a.warmth - b.warmth);
    assert.ok(mean(seen[by[0].name]) < mean(seen[by.at(-1).name]), "a warm set has longer rooms than a dry one");
  }
});

test("every sound a set offers has been measured, and the recorded piano comes up to the synth it replaces", () => {
  for (let i = 0; i < 1200; i++) {
    const s = generateSong(`levels-check:${i}`);
    for (const role of FX_PARTS) {
      const t = role === "pad" ? s.pad : s.tracks[role];
      if (role !== "pad" && !(t.level > 0)) continue;
      assert.ok(SOUND_LEVELS[role][t.kit.preset], `${role}: ${t.kit.preset} (run web/tools/measure_sounds.mjs)`);
      if (t.sample) assert.ok(SOUND_LEVELS[role][`sample:${t.sample}`], `${role}: ${t.sample}`);
      if (t.sample === "piano") assert.ok(sampledTrim(s, role) > 0, "the piano is turned up");
    }
  }
});

test("a mix with values out of range is refused, and odd ones don't break the sound", () => {
  const song = generateSong("fx:1");
  for (const fx of [{ bass: "huge" }, { parts: { kazoo: { trim: 1 } } }, { parts: { bass: { trim: 90 } } }, { drums: { style: "punch", amount: 1 } }, { tone: { high: 9 } }, { out: 40 }, [], 3]) assert.ok(validateSong({ ...song, fx }).length, JSON.stringify(fx));
  const odd = { ...song, fx: { parts: { bass: { trim: "x", peak: null } }, bassComp: { style: "firm" }, tone: "warm" } };
  for (const v of Object.values(mixFx(solo(odd), blend(solo(odd))))) assert.ok(Number.isFinite(v));
  assert.ok(STYLES.drums.glue && chooseMix.length === 3);
});
