// How much room a new song's parts get: space.js, clarity.js and sparse.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSong, validateSong } from "../src/song.js";
import { songPosition, secondsPerBar, totalBars } from "../src/form.js";
import { blend, stepEvents, Harmony } from "../src/mixer.js";
import { mixFx, FX_PARTS } from "../src/mixfx.js";
import { REVERB_SEND, ECHO_SEND } from "../src/songmix.js";

const songs = Array.from({ length: 300 }, (_, i) => generateSong(`space:${i}`)), at = (role) => FX_PARTS.indexOf(role);
const plays = (s, p) => s.tracks[p].level > 0 && s.form.some((f) => f.layers[p] > 0);
const fxOf = (song, more = {}) => { const active = [{ id: "a", w: 1, song, ...more }]; return mixFx(active, blend(active)); };

/** The song at a bar of its form (the site starts each song somewhere of its own). */
function posAt(s, bar) {
  const spb = secondsPerBar(s);
  for (let t = 0; ; t++) { const p = songPosition(s, (t + 0.5) * spb); if (p.bar === bar % totalBars(s)) return p; }
}

test("every new song is valid, and the same twice", () => {
  songs.forEach((s, i) => assert.deepEqual(validateSong(s), [], s.title + i));
  for (let i = 0; i < 20; i++) assert.deepEqual(generateSong(`space:${i}`), songs[i]);
});

test("a lead is never dry, and the low end always is", () => {
  let dry = 0, leads = 0;
  for (const s of songs) {
    if (plays(s, "lead")) {
      const t = s.tracks.lead, kind = t.sample ? "sampled" : "synth", dB = (v) => 20 * Math.log10(Math.max(v, 1e-4));
      leads++;
      if (dB(t.params["reverb.send"] * REVERB_SEND[kind] * s.fx.reverb.amount) < -26 && dB(t.params["delay.send"] * ECHO_SEND[kind] * s.fx.echo.amount) < -22) dry++;
    }
    for (const m of [...(s.fx.moves || []), ...s.form.flatMap((f) => f.moves || [])]) if (["reverb", "echo"].includes(m.what)) assert.ok(!["bass", "drums"].includes(m.part) || m.points.every(([, v]) => v <= 6), s.title);
    const p = fxOf(s);
    assert.ok(p[`part${at("bass")}.reverb`] < 0.05 && p[`part${at("bass")}.echo`] === 0, `${s.title}: a dry bass`);
  }
  assert.ok(dry <= leads * 0.03, `${dry} dry leads of ${leads}`);
});

test("echo and reverb on last notes: often, never two of a kind at once, and never by a bass that slides alone", () => {
  let thrown = 0, sections = 0;
  for (const s of songs) for (const f of s.form) {
    sections++;
    const own = (f.moves || []).filter((m) => ["reverb", "echo"].includes(m.what) && m.part && m.part !== "drums" && m.part !== "bass");
    if (own.length) thrown++;
    for (const m of own) {
      assert.ok(m.points.at(-1)[0] <= f.bars + 1e-6, `${s.title}: ends with its section`);
      for (const x of own) if (x !== m && x.what === m.what && x.part === m.part) assert.ok(x.points[0][0] >= m.points.at(-1)[0] || m.points[0][0] >= x.points.at(-1)[0], `${s.title}: two moves at once`);
    }
  }
  assert.ok(thrown > sections * 0.2 && thrown < sections * 0.8, `${thrown} of ${sections}`);
});

test("room between the parts: only cuts, none on the part in front (the kick and the bass have rules of their own: lowend.test.mjs)", () => {
  let cut = 0;
  for (const s of songs) for (const [p, x] of Object.entries(s.fx.parts)) {
    if (!x.eq || p === "bass" || p === "drums") continue;
    cut++;
    assert.notEqual(p, "lead");
    for (const k of ["mid", "low", "room"]) assert.ok(!(x.eq[k] > 0) && !(x.eq[k] < -4), `${s.title} ${p} ${k}`);
    if (p === s.fx.front) assert.ok(x.eq.mid === undefined && x.eq.low === undefined && x.eq.room === undefined, `${s.title}: ${p} is in front`);
  }
  assert.ok(cut > songs.length);
  for (const bad of [{ mid: 9 }, { lowFreq: 900 }, { cut: "x" }, 3]) {
    const s = structuredClone(songs[0]);
    s.fx.parts.keys = { ...s.fx.parts.keys, eq: bad };
    assert.ok(validateSong(s).length, JSON.stringify(bad));
  }
});

test("room for the lead opens only while the lead plays", () => {
  const s = songs.find((x) => plays(x, "lead") && Object.values(x.fx.parts).some((p) => p.eq?.room)), role = Object.keys(s.fx.parts).find((p) => s.fx.parts[p].eq?.room);
  const quiet = structuredClone(s);
  quiet.tracks.lead.level = 0;
  assert.ok(fxOf(s)[`part${at(role)}.eq_mid`] <= s.fx.parts[role].eq.room + 1e-9);
  assert.equal(fxOf(quiet)[`part${at(role)}.eq_mid`] + 0, 0);
});

test("a softer kick is only a softer kick, in some of the thin sections and never in a chorus", () => {
  let eased = 0, able = 0;
  const hits = (song, i) => {
    let bar = 0;
    for (let k = 0; k < i; k++) bar += song.form[k].bars;
    const out = [], h = new Harmony();
    for (let b = bar; b < bar + song.form[i].bars; b++) {
      const active = [{ id: "a", w: 1, song, bar: b, pos: posAt(song, b) }], mix = blend(active);
      h.update(active, b);
      for (let n = 0; n < 16; n++) out.push(...stepEvents(active, mix, h, b, n));
    }
    return out;
  };
  for (const s of songs) s.form.forEach((f, i) => {
    if (f.section === "chorus") assert.equal(f.kick, undefined);
    if (f.layers.drums > 0 && f.section !== "chorus") able++;
    if (f.kick === undefined) return;
    eased++;
    assert.ok(f.kick >= 0.5 && f.kick < 1);
  });
  assert.ok(eased > able * 0.15 && eased < able * 0.6, `${eased} of ${able}`);
  const s = songs.find((x) => x.form.some((f) => f.kick < 0.8 && f.section === "verse")), i = s.form.findIndex((f) => f.kick < 0.8 && f.section === "verse"), plain = structuredClone(s);
  delete plain.form[i].kick;
  const [soft, hard] = [hits(s, i), hits(plain, i)];
  assert.equal(soft.length, hard.length);
  assert.notDeepEqual(soft, hard);
  assert.deepEqual(soft.filter((e) => e.role !== "drums"), hard.filter((e) => e.role !== "drums"));
});

test("songs from before play as they did", () => {
  // Without the new fields the mix sends exactly what it sent: the engine's own predelay, a flat EQ, a full kick.
  for (const s of songs.slice(0, 40)) {
    const old = structuredClone(s);
    delete old.fx.reverb.predelay;
    for (const p of Object.values(old.fx.parts)) delete p.eq;
    for (const f of old.form) { delete f.kick; delete f.moves; }
    delete old.fx.moves;
    const p = fxOf(old);
    assert.equal(p["reverb.predelay"], 18);
    FX_PARTS.forEach((_, i) => assert.deepEqual(["eq_low_cut", "eq_low", "eq_low_freq", "eq_mid", "eq_mid_freq", "eq_high"].map((k) => p[`part${i}.${k}`] + 0), [20, 0, 110, 0, 1000, 0]));
    assert.equal(songPosition(old, 1).kick, undefined);
  }
});
