// Sound sets (src/soundsets.js): sounds that go together, one pad-like part at a time, and less pad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SOUND_SETS, PAD_PLANS, holds, inSet } from "../src/soundsets.js";
import { KIT_FAMILIES, KIT_PARTS, KIT_SOUNDS, RETIRED } from "../src/kitsounds.js";
import { generateSong, validateSong, ROLES, SAMPLE_CHOICES } from "../src/song.js";
import { songPosition, secondsPerBar } from "../src/form.js";
import * as R from "../src/remix.js";

const STYLES = Object.keys(SOUND_SETS), CHORDS = ["keys", "pluck", "texture"];
const songs = STYLES.flatMap((family) => Array.from({ length: 400 }, (_, i) => generateSong(`sets:${i}`, { family })));
const familyOf = (role, name) => KIT_FAMILIES[role].find((f) => f.sounds.some(([n]) => n === name)).family;
const setOf = (s) => SOUND_SETS[s.family].find((x) => x.name === s.set);
/** The parts that sound like a pad with these layers: held sounds, and the pad (recorded ones too). */
const padLike = (s, layers, pad) => [...CHORDS.filter((r) => s.tracks[r].level > 0 && layers[r] > 0 && holds(r, s.tracks[r].kit.preset)), ...(pad > 0 ? ["pad"] : [])];

test("every set names real sounds for every part, and every sound is in a set", () => {
  const used = Object.fromEntries(KIT_PARTS.map((p) => [p, new Set()])), recorded = {};
  for (const style of STYLES) {
    const sets = SOUND_SETS[style];
    assert.ok(sets.length >= 5 && sets.length <= 8 && new Set(sets.map((s) => s.name)).size === sets.length, style);
    for (const s of sets) {
      for (const role of KIT_PARTS) {
        for (const x of s[role]) assert.ok(KIT_FAMILIES[role].some((f) => f.family === x || f.sounds.some(([n]) => n === x)), `${s.name}: no ${role} called ${x}`);
        for (const f of KIT_FAMILIES[role]) for (const [n] of f.sounds) if (inSet(s, role, f.family, n)) used[role].add(n);
      }
      for (const [role, ids] of Object.entries(s.recorded || {})) if (role !== "odds") for (const id of ids) { assert.ok(SAMPLE_CHOICES[role].includes(id), `${s.name}: ${id}`); (recorded[role] ||= new Set()).add(id); }
      // Keys or plucks that sound like a pad never share a set with textures that do.
      const can = (role) => KIT_FAMILIES[role].some((f) => f.sounds.some(([n]) => inSet(s, role, f.family, n) && holds(role, n)));
      assert.ok(!((can("keys") || can("pluck")) && can("texture")), `${s.name}: two parts could sound like a pad`);
      assert.equal(can("keys"), s.pads === false, `${s.name}: held keys leave no room for a pad`);
    }
  }
  for (const role of KIT_PARTS) assert.deepEqual(KIT_SOUNDS[role].map(([n]) => n).filter((n) => !used[role].has(n) && !RETIRED[role]?.includes(n)), [], role);
  for (const [role, ids] of Object.entries(SAMPLE_CHOICES)) assert.deepEqual([...new Set(ids)].filter((id) => !recorded[role].has(id)), [], role);
});

test("a song's sounds come from the set it names, and songs on one set differ", () => {
  let outside = 0, sounds = 0;
  const seen = {}, looks = {};
  for (const s of songs) {
    const set = setOf(s);
    assert.ok(set && s.energy >= set.energy[0] && s.energy <= set.energy[1], `${s.title}: ${s.set}`);
    assert.deepEqual(validateSong(s), []);
    for (const role of KIT_PARTS) {
      const t = role === "pad" ? s.pad : s.tracks[role];
      sounds++;
      if (!inSet(set, role, familyOf(role, t.kit.preset), t.kit.preset)) { outside++; assert.ok(!holds(role, t.kit.preset), "a sound from outside the set never holds"); }
      if (t.sample) assert.ok(set.recorded[role].includes(t.sample), `${s.set}: ${t.sample}`);
    }
    const key = `${s.family} ${s.set}`;
    seen[key] = (seen[key] || 0) + 1;
    (looks[key] ||= new Set()).add(KIT_PARTS.map((r) => (r === "pad" ? s.pad : s.tracks[r]).kit.preset).join());
  }
  assert.ok(outside / sounds < 0.01, `${outside} of ${sounds} sounds from outside the set (only where nothing in it can play the notes)`);
  for (const style of STYLES) for (const x of SOUND_SETS[style]) assert.ok(seen[`${style} ${x.name}`] >= 15, `${style} ${x.name}: ${seen[`${style} ${x.name}`]} of 400`);
  for (const [k, n] of Object.entries(seen)) assert.ok(looks[k].size > n * 0.9, `${k}: ${looks[k].size} different line-ups in ${n} songs`);
});

test("one pad-like part at a time: in every bar of the song, and in a player that loops the verse with every part", () => {
  for (const s of songs) {
    const spb = secondsPerBar(s), bars = s.form.reduce((n, f) => n + f.bars, 0);
    for (let b = 0; b < bars; b++) {
      const pos = songPosition(s, (b + 0.5) * spb), on = padLike(s, pos.layers, pos.pad);
      assert.ok(on.length <= 1, `${s.title} (${s.set}) bar ${b}: ${on}`);
    }
    const loop = Object.fromEntries(CHORDS.map((r) => [r, s.tracks[r].loop ?? 1]));
    assert.ok(padLike(s, loop, s.pad.loop ?? 1).length <= 1, `${s.title} (${s.set}) looped`);
    if (holds("keys", s.tracks.keys.kit.preset)) assert.ok(s.form.every((f) => f.pad === 0) && s.pad.loop === 0, `${s.title}: no pad with an organ`);
  }
});

test("less pad: about a quarter of songs have none and a third only lift the choruses, ambient keeps more, and nothing is left empty", () => {
  const share = {}, silent = (s, f) => { // whether a section has a bar without any notes but the bass's or drums'
    const on = (r, k) => (r === "pad" ? f.pad : f.layers[r]) > 0 && k >= Math.round((f.enter?.[r] ?? 0) * f.bars) && k < Math.round((f.leave?.[r] ?? 1) * f.bars);
    return Array.from({ length: f.bars }, (_, k) => k).some((k) => !["pad", ...ROLES].some((r) => on(r, k)));
  };
  // The plan for the pad, before section changes let a part play on or start early (changes.test.mjs checks those).
  const planned = STYLES.flatMap((family) => Array.from({ length: 400 }, (_, i) => generateSong(`sets:${i}`, { family, changes: false })));
  for (const s of songs) for (const f of s.form) assert.ok(!silent(s, f), `${s.title}: a silent bar in the ${f.section}`);
  for (const s of planned) {
    const on = s.form.filter((f) => f.pad > 0), verses = on.filter((f) => f.section === "verse").length, c = (share[s.family] ||= { none: 0, lifts: 0, full: 0 });
    c[!on.length ? "none" : (s.family === "ambient" ? on.length === 1 : on.every((f) => ["pre", "chorus"].includes(f.section))) ? "lifts" : "full"]++;
    if (holds("pluck", s.tracks.pluck.kit.preset) && s.tracks.pluck.level > 0) assert.equal(s.pad.loop, 0, `${s.title}: long bells leave no room for a pad in the loop`);
    else assert.equal(s.pad.loop === 0, !(verses && s.form.every((f) => f.section !== "verse" || f.pad > 0)), `${s.title}: the loop follows the verses`);
    const drop = s.form.some((f) => f.section === "break") ? null : s.form.findLast((f) => f.section === "bridge"); // the song's one thin moment
    for (const f of s.form) {
      const has = (r) => f.layers[r] > 0;
      assert.ok(ROLES.some(has), `${s.title}: a silent ${f.section}`);
      assert.ok(f.pad > 0 || CHORDS.some(has) || has("bass"), `${s.title}: no harmony in the ${f.section}`);
      if (!(f.pad > 0) && f !== drop && !["intro", "break", "outro"].includes(f.section) && CHORDS.some((r) => s.tracks[r].level > 0)) assert.ok(CHORDS.some(has), `${s.title}: only the bass has notes in the ${f.section}`);
    }
  }
  const all = (k) => STYLES.reduce((n, st) => n + share[st][k], 0) / songs.length;
  assert.ok(all("none") > 0.18 && all("none") < 0.32, `none ${all("none")}`);
  assert.ok(all("lifts") > 0.25 && all("lifts") < 0.42, `choruses only ${all("lifts")}`);
  for (const st of ["song", "groove", "journey"]) assert.ok(share.ambient.full > share[st].full, `ambient keeps more pad than ${st}`);
  assert.deepEqual(Object.keys(PAD_PLANS), STYLES);
});

test("the set's name and the loop levels are optional, and Remix keeps a resting pad resting", () => {
  const s = generateSong("sets:optional"), bare = structuredClone(s);
  delete bare.set; delete bare.pad.loop; for (const t of Object.values(bare.tracks)) delete t.loop;
  assert.deepEqual(validateSong(bare), []);
  assert.ok(validateSong({ ...s, set: 5 }).length && validateSong({ ...s, set: "x".repeat(41) }).length && validateSong({ ...s, pad: { loop: 2 } }).length);
  const on = Object.assign(R.defaults(), { on: true }), quiet = songs.find((x) => x.pad.loop === 0), pads = (x) => ({ ...on, parts: { ...on.parts, pad: { level: 1, swap: R.SWAPS.pad.indexOf(x) } } });
  assert.deepEqual(R.remixSong(quiet, pads("synth")).pad, { loop: 0 });
  assert.equal(R.remixSong(quiet, pads("sample:horn")).pad.loop, 0);
});
