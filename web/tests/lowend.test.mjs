// The low end of a new song: who has the bottom, the cuts, the dip and the kick (src/lowend.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSong, validateSong } from "../src/song.js";
import { bassTone, checkLows, kickPitch, offTheKick } from "../src/lowend.js";
import { kitParams, KIT_READS } from "../src/kitsounds.js";
import { KIT_CATALOG } from "../src/kitcatalog.js";
import { KICKS } from "../src/kicks.js";
import { linesFit, partLines } from "../src/ranges.js";
import { blend } from "../src/mixer.js";
import { mixFx } from "../src/mixfx.js";
import { rng, hashString } from "../src/song.js";

const songs = Array.from({ length: 500 }, (_, i) => generateSong(`low:${i}`)), semis = (a, b) => 12 * Math.log2(a / b);
const plays = (s, p) => s.tracks[p].level > 0 && s.form.some((f) => f.layers[p] > 0), share = (list, f) => list.filter(f).length / list.length;
const fxOf = (list, opt) => { const active = list.map(([w, song], i) => ({ id: `s${i}`, w, song })); return mixFx(active, blend(active), opt); };
const both = songs.filter((s) => s.fx.low), drums = songs.filter((s) => s.tracks.drums.kit.tune.kick);

test("every kit's kick has been measured", () => {
  for (const [name] of KIT_CATALOG.drums) assert.ok(KICKS[name]?.length === 2 && KICKS[name][0] > 25 && KICKS[name][0] < 70 && KICKS[name][1] > 0.1, name);
  assert.ok(KICKS[""] && KICKS["sample:orch_kit"]);
});

test("the kick is on the song's home note or its fifth, nearly always, in its range and never longer than it was", () => {
  assert.ok(drums.length > 300);
  const inKey = (s) => [0, 7].some((n) => { const d = (((69 + semis(s.tracks.drums.kit.tune.kick, 440)) - s.key.root - n) % 12 + 12) % 12; return Math.min(d, 12 - d) < 0.05; });
  const n = share(drums, inKey);
  assert.ok(n > 0.85 && n < 0.99, `${n} in key`);
  for (const s of drums) {
    const { kick, ring } = s.tracks.drums.kit.tune, [own] = KICKS[s.tracks.drums.kit.preset];
    assert.ok(kick >= Math.min(own, 32) && kick <= 56.1, `${s.title} ${kick}`);
    assert.ok(ring === undefined || (ring >= 0.5 && ring < 1), `${s.title} ${ring}`);
  }
  assert.ok(kickPitch(1, 48) > 36);
});

test("one of the two has the bottom, and the cuts come in matching pairs", () => {
  const n = share(both, (s) => s.fx.low.owner === "kick");
  assert.ok(n > 0.25 && n < 0.8, `the kick has it in ${n}`);
  for (const s of both) {
    const { owner } = s.fx.low, [mine, other] = owner === "kick" ? ["drums", "bass"] : ["bass", "drums"], a = s.fx.parts[mine].eq, b = s.fx.parts[other].eq;
    assert.ok(b.low < 0 && b.low >= -3.5 && b.lowFreq <= 100, `${s.title}: ${other} leaves the bottom`);
    assert.ok(a.low === undefined && a.mid < 0 && a.mid >= -3, `${s.title}: ${mine} keeps it, and leaves room above`);
    if (s.fx.bass === "heavy") assert.equal(owner, "bass", s.title);
    for (const eq of [a, b]) for (const k of ["mid", "low"]) assert.ok(!(eq[k] > 0), "only cuts");
  }
});

test("the bass's lows dip a little under the kick, in nearly every song with both", () => {
  const n = share(both, (s) => s.fx.dip);
  assert.ok(n > 0.88 && n < 0.99, `${n}`);
  for (const s of songs) if (s.fx.dip) assert.ok(s.fx.dip.amount > 0.5 && s.fx.dip.amount <= 3 && s.fx.dip.freq >= 100 && s.fx.dip.freq <= 150, s.title);
  const s = both.find((x) => x.fx.dip && x.fx.duck === 0), p = fxOf([[1, s]]);
  assert.ok(p["part1.low_duck"] > 0 && p["part1.low_duck"] <= s.fx.dip.amount && p["part1.low_duck_freq"] > 99);
  assert.equal(p["part0.low_duck"], undefined);
  assert.equal(fxOf([[1, s]], { effects: false })["part1.low_duck"], 0, "not with the effects off");
  assert.ok(fxOf([[1, s]], { pumping: false })["part1.low_duck"] > 0, "it isn't the pumping");
  const quiet = structuredClone(s);
  quiet.tracks.drums.level = 0;
  assert.equal(fxOf([[1, quiet]])["part1.low_duck"], 0, "not without a kick");
});

test("where nearly every bass note was on the kick, some move beside it; the first beat stays, and every note still sounds", () => {
  let moved = 0, crowded = 0;
  for (const s of songs) {
    if (!["song", "groove"].includes(s.family) || !both.includes(s)) continue;
    const t = s.tracks.bass, lines = partLines(s, "bass");
    for (const bar of t.pattern) { assert.ok(bar[0], `${s.title}: a note on beat 1`); bar.forEach((e, i) => { if (e) assert.ok(e.g >= 1 && bar.slice(i + 1, i + Math.ceil(e.g)).every((x) => !x), `${s.title}: one note at a time`); }); }
    if (linesFit("bass", lines, t.kit.preset)) moved++;
    const kicks = s.tracks.drums.pattern.kick, on = t.pattern.flat().filter(Boolean).length, hit = t.pattern.flatMap((b) => b.filter((e, i) => e && kicks[i] >= 0.5)).length;
    if (hit / on > 0.8) crowded++;
  }
  const n = songs.filter((s) => ["song", "groove"].includes(s.family) && both.includes(s)).length;
  assert.ok(crowded > 0 && crowded < n * 0.35, `${crowded} of ${n} still have over 80% on the kick`);
  assert.ok(moved > n * 0.9);
  const j = songs.find((s) => s.family === "journey"), was = JSON.stringify(j.tracks.bass);
  offTheKick(rng(hashString("x")), j);
  assert.equal(JSON.stringify(j.tracks.bass), was, "a journey's bass is between the kicks already");
});

test("a kick with no bass under it has lighter lows, often", () => {
  let bare = 0, light = 0;
  for (const s of songs) for (const f of s.form) {
    const m = (f.moves || []).filter((x) => x.what === "low" && x.part === "drums");
    if (m.length) assert.ok(!(f.layers.bass > 0) && f.layers.drums > 0 && m[0].points.every(([, v]) => v < 0 && v >= -3.5), s.title);
    if (f.layers.drums > 0 && !(f.layers.bass > 0) && plays(s, "drums")) { bare++; if (m.length) light++; }
  }
  assert.ok(light > bare * 0.5 && light < bare, `${light} of ${bare}`);
});

test("the brightest basses play darker beside a kick", () => {
  const list = both.filter((s) => ["Acid Tide", "Deep Current", "Hollow Reed", "Pool Rubber"].includes(s.tracks.bass.kit.preset));
  assert.ok(list.length && list.every((s) => s.tracks.bass.kit.tune.bright <= -0.3));
});

test("a kick another song tuned goes back to the preset's own", () => {
  const base = { "kick.tune": -7.5, "kick.decay": 5, "master.drive": 2, "chat.tone": 5, "ohat.tone": 5 }, get = (id) => base[id];
  const own = kitParams("Pulsar", get, { bright: 0.2 }), tuned = kitParams("Pulsar", get, { kick: 48, ring: 0.5 });
  assert.equal(own["kick.tune"], -7.5);
  assert.equal(own["kick.decay"], 5);
  assert.equal(tuned["kick.tune"], 0);
  assert.equal(tuned["kick.decay"], 2.5);
  for (const id of ["kick.tune", "kick.decay"]) assert.ok(KIT_READS.Pulsar.includes(id));
});

test("wrong fields are refused, and a song without them plays as it did", () => {
  for (const bad of [{ low: "kick" }, { low: { owner: "lead" } }, { dip: { amount: 40 } }, { dip: { amount: 2, freq: 5 } }, { dip: 3 }]) assert.ok(checkLows(bad).length, JSON.stringify(bad));
  assert.deepEqual(checkLows({}), []);
  const s = structuredClone(both[0]);
  s.tracks.drums.kit.tune.kick = 500;
  assert.ok(validateSong(s).length);
  const old = structuredClone(both[0]);
  delete old.fx.dip; delete old.fx.low; delete old.fx.parts.drums.eq; delete old.fx.parts.bass.eq;
  for (const f of old.form) f.moves = (f.moves || []).filter((m) => m.part !== "drums");
  const p = fxOf([[1, old]]);
  for (const id of ["part0.eq_low", "part0.eq_mid", "part1.eq_low", "part1.eq_mid", "part1.low_duck"]) assert.equal(p[id] + 0, 0, id);
  assert.equal(p["part0.eq_mid_q"], 0.7);
  assert.ok(bassTone(both[0]) > 30);
});
