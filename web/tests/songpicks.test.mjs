// The built-in songs: which one each beacon plays (web/src/songpicks.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateSong, validateSong } from "../src/song.js";
import { makeGridField, makeGlobeField, greatCircleKm } from "../src/beacons.js";
import { AS_HEARD, PILOT, builtInSong } from "../src/songpicks.js";
import { PICKS } from "../src/songpicks_table.js";

const fields = [makeGridField(5, 100), makeGlobeField(10)], plain = (s) => JSON.parse(JSON.stringify(s));
const packs = Object.fromEntries(fields.map((f) => [f.kind, JSON.parse(readFileSync(new URL(`../../songs/${f.kind}.json`, import.meta.url))).songs]));

test("the app's packs hold the songs the website plays, all valid", () => {
  for (const f of fields) {
    assert.equal(Object.keys(packs[f.kind]).length, f.beacons.length);
    for (const b of f.beacons) {
      const s = builtInSong(f.kind, b.id);
      assert.deepEqual(plain(s), packs[f.kind][b.id], `${f.kind}:${b.id}`);
      assert.deepEqual(validateSong(s), []);
    }
  }
});
test("every pick and every pilot song has a beacon, and pilot songs aren't neighbours", () => {
  const globe = new Map(fields[1].beacons.map((b) => [b.id, b.pos]));
  for (const f of fields) for (const id of Object.keys(PICKS[f.kind])) assert.ok(f.beacons.some((b) => b.id === id), id);
  const at = Object.keys(PILOT).map((id) => globe.get(id));
  assert.ok(at.every(Boolean));
  assert.equal(new Set(Object.values(PILOT)).size, 12);
  at.forEach((a, i) => at.slice(i + 1).forEach((b) => assert.ok(greatCircleKm(a, b) > 1600)));
});
test("songs kept as they were heard differ from the rules only where they should", () => {
  for (const [seed, how] of Object.entries(AS_HEARD)) {
    const id = Object.keys(PILOT).find((k) => PILOT[k] === seed), kept = plain(builtInSong("globe", id)), rules = plain(generateSong(seed));
    assert.notDeepEqual(kept, rules);
    assert.equal(kept.title, rules.title);
    if (how.leadReverb) { rules.tracks.lead.params["reverb.send"] = how.leadReverb; assert.deepEqual(kept, rules); }
  }
});
test("neighbours on the globe never share a title", () => {
  const { beacons } = fields[1];
  for (const a of beacons) for (const b of beacons.filter((x) => x !== a).sort((x, y) => greatCircleKm(a.pos, x.pos) - greatCircleKm(a.pos, y.pos)).slice(0, 4)) assert.notEqual(packs.globe[a.id].title, packs.globe[b.id].title, `${a.id} ${b.id}`);
});
