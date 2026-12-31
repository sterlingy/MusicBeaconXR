// How one section turns into the next: fades, parts that stop early or ring out,
// a last chord, and effects that move over bars (src/form.js, src/moves.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSong, validateSong } from "../src/song.js";
import { songPosition, secondsPerBar, totalBars } from "../src/form.js";
import { blend, stepEvents, Harmony } from "../src/mixer.js";
import { mixFx } from "../src/mixfx.js";
import { movesAt, movedBy, pointAt } from "../src/moves.js";
import { padGain } from "../src/kit/kitplayer.js";
import { holds } from "../src/soundsets.js";
import { look, packOf } from "../tools/section_changes.mjs";

/** A plain song with a form of its own: every part plays everywhere unless told not to. */
export function made(form, extra = {}) {
  const s = JSON.parse(JSON.stringify(generateSong("changes:base", { family: "song" })));
  const all = { drums: 1, bass: 1, keys: 1, lead: 1, pluck: 1, texture: 1 };
  for (const t of Object.values(s.tracks)) t.level = 0.5;
  delete s.fx.moves;
  return { ...s, ring: undefined, sections: {}, form: form.map((f) => ({ pad: 1, ...f, layers: { ...all, ...f.layers } })), ...extra };
}
/** Where a song is at `bar` of its form (with a fraction). */
export function posAt(s, bar) {
  const spb = secondsPerBar(s), total = totalBars(s);
  let t = 0;
  while (songPosition(s, (t + 0.5) * spb).bar !== Math.floor(bar) % total) t++;
  return songPosition(s, (t + 0.5) * spb, bar % 1);
}

test("a part comes up over its fade, and goes, stops early or stays as the form says", () => {
  const s = made([{ section: "verse", bars: 8, enter: { keys: 0.25, pad: 0.5 }, fadeIn: { keys: 4 }, leave: { lead: 0.5 }, fadeOut: { lead: 2, bass: 4 } }, { section: "chorus", bars: 8, layers: { bass: 0 } }]);
  assert.deepEqual(validateSong(s), []);
  const at = (role, bar) => { const p = posAt(s, bar); return role === "pad" ? p.pad : p.layers[role]; };
  assert.equal(at("keys", 1.9), 0);
  assert.ok(at("keys", 2) > 0 && at("keys", 2) < 0.06, "it starts almost silent");
  for (let b = 2; b < 6; b += 0.25) assert.ok(at("keys", b + 0.25) > at("keys", b));
  assert.equal(at("keys", 6), 1);
  assert.deepEqual([at("pad", 3.5), at("pad", 4)], [0, 1]);
  assert.ok(at("lead", 2) === 1 && at("lead", 3) < 0.5 && at("lead", 3.9) < 0.07 && at("lead", 4) === 0);
  assert.ok(at("bass", 4) === 1 && at("bass", 7.9) < 0.07 && at("bass", 8) === 0);
  assert.equal(posAt(s, 2).moving, true);
  assert.equal(posAt(s, 0).moving, false, "nothing to follow inside a bar where nothing moves");
  // Every song stays as it was without the new fields.
  const plain = made([{ section: "verse", bars: 8, enter: { keys: 0.5 } }]);
  assert.deepEqual([posAt(plain, 3.5).layers.keys, posAt(plain, 4).layers.keys, posAt(plain, 4).moving, posAt(plain, 4).rings, posAt(plain, 4).moves], [0, 1, false, null, null]);
});

test("with ring, a part that stops plays no new notes and its last ones die away", () => {
  const s = made([{ section: "verse", bars: 4 }, { section: "chorus", bars: 4, layers: { keys: 0, lead: 0, drums: 0 }, pad: 0 }], { ring: 2 });
  s.form[0].fadeOut = { lead: 2 };
  const heard = (song, bar) => {
    const pos = posAt(song, bar), active = [{ id: "a", w: 1, song, pos }], mix = blend(active), h = new Harmony();
    h.update(active, 0);
    h.pos = pos;
    return { gain: mix.roles.keys.gain, lead: mix.roles.lead.gain, pad: padGain(active), notes: Array.from({ length: 16 }, (_, i) => stepEvents(active, mix, h, Math.floor(bar), i)).flat() };
  };
  const before = heard(s, 3), after = heard(s, 4), later = heard(s, 5), over = heard(s, 6);
  assert.ok(before.notes.some((n) => n.role === "keys"));
  for (const x of [after, later, over]) assert.ok(!x.notes.some((n) => ["keys", "lead", "drums"].includes(n.role)), "no new notes");
  assert.ok(Math.abs(after.gain - before.gain) < 1e-9 && later.gain < after.gain && later.gain > 0 && over.gain === 0);
  assert.ok(after.pad > later.pad && later.pad > 0 && over.pad === 0);
  assert.equal(after.lead, 0, "a part that faded out is gone already");
  assert.equal(heard({ ...s, ring: undefined }, 4).gain, 0, "without ring it stops, as before");
});

test("a section can end on a chord of its own", () => {
  const s = made([{ section: "verse", bars: 8, last: { d: 4, m: "harmonicMinor" } }, { section: "chorus", bars: 4 }]);
  assert.deepEqual(validateSong(s), []);
  const chords = Array.from({ length: 8 }, (_, b) => { const p = posAt(s, b); return p.progression[p.barInSection % p.progression.length]; });
  assert.deepEqual(chords.slice(0, 7), Array.from({ length: 7 }, (_, i) => s.progression[i % s.progression.length]));
  assert.deepEqual(chords[7], { d: 4, m: "harmonicMinor" });
  assert.equal(posAt(s, 1).progression, posAt(s, 2).progression, "the same list all through, so lines keep their octave");
  assert.equal(posAt(s, 8).progression, s.progression);
});

test("a move goes from point to point and is over by itself", () => {
  assert.deepEqual([pointAt([[2, 1], [4, 5]], 1.9), pointAt([[2, 1], [4, 5]], 3), pointAt([[2, 1], [4, 5]], 4), pointAt([[2, 1], [4, 5]], 4.01)], [null, 3, 5, null]);
  const s = made([{ section: "verse", bars: 8, moves: [{ what: "reverb", points: [[6, 1], [8, 5]] }, { what: "low", points: [[6, 0], [8, -9]] }, { what: "echo", part: "lead", points: [[7, 4], [8, 4]] }, { what: "filter", part: "keys", points: [[0, -2], [8, 0]] }, { what: "cut", part: "bass", points: [[6, 20], [8, 200]] }] }, { section: "chorus", bars: 8 }]);
  assert.deepEqual(validateSong(s), []);
  for (const [i, t] of Object.values(s.tracks).entries()) Object.assign(t.params, { "reverb.send": 0.3, "delay.send": 0.3 });
  const fx = (song, bar, opts) => { const active = [{ id: "a", w: 1, song, pos: posAt(song, bar) }], mix = blend(active); return { ...mixFx(active, mix, opts), bright: mix.roles.keys.bright }; };
  const still = { ...s, form: s.form.map(({ moves, ...f }) => f) }, same = (a, b) => assert.deepEqual(a, b);
  const now = fx(s, 7.5), was = fx(still, 7.5);
  assert.ok(Math.abs(now["part2.reverb"] / was["part2.reverb"] - 4) < 1e-9);
  assert.ok(Math.abs(now["part3.echo"] / was["part3.echo"] - 4) < 1e-9 && now["part2.echo"] === was["part2.echo"]);
  assert.ok(Math.abs(now["eq.low"] - was["eq.low"] + 6.75) < 1e-9);
  assert.ok(now["part1.eq_low_cut"] > 100 && was["part1.eq_low_cut"] === 20);
  assert.ok(now.bright < was.bright && fx(s, 1).bright < now.bright, "the filter opens through the section");
  same(fx(s, 8), fx(still, 8)); // the next downbeat is dry and full again
  same({ ...fx(s, 7.5, { effects: false }), bright: 0 }, { ...fx(still, 7.5, { effects: false }), bright: 0 });
  // Where you are is all that counts: arriving in the middle hears what everyone hears.
  same(fx(JSON.parse(JSON.stringify(s)), 7.25), fx(s, 7.25));
});

test("two songs' moves count by their share of the part, and a song's own moves go round", () => {
  const a = [{ keys: { echo: 5, cut: 80 } }, null];
  assert.equal(movedBy(a, [0.5, 0.5], "keys", "echo"), 3);
  assert.ok(Math.abs(movedBy(a, [0.5, 0.5], "keys", "cut") - 40) < 1e-9, "halfway from 20 to 80 Hz");
  assert.equal(movedBy(a, [0, 0], "keys", "echo"), 1);
  const s = made([{ section: "verse", bars: 16 }]);
  s.fx.moves = [{ what: "reverb", points: [[0, 1], [4, 3], [8, 1]], every: 8 }];
  assert.deepEqual(validateSong(s), []);
  for (const bar of [2, 10]) assert.equal(movesAt(s, { bar, total: 16 }).all.reverb, 2);
  assert.equal(posAt(s, 10).moving, true);
});

test("a move or a fade with the wrong shape is refused", () => {
  const bad = (f, extra) => validateSong(made([{ section: "verse", bars: 8, ...f }], extra)).length;
  for (const f of [{ moves: [{ what: "volume", points: [[0, 1], [1, 1]] }] }, { moves: [{ what: "low", points: [[4, 0], [2, -3]] }] }, { moves: [{ what: "high", part: "keys", points: [[0, 0], [4, 6]] }] }, { moves: [{ what: "filter", points: [[0, 0], [4, 1]] }] }, { moves: [{ what: "reverb", points: [[0, 1]] }] }, { moves: {} }, { leave: { keys: 2 } }, { fadeIn: { flute: 2 } }, { last: "V" }]) assert.ok(bad(f) > 0, JSON.stringify(f));
  assert.ok(bad({}, { ring: 20 }) > 0);
  assert.equal(bad({}), 0);
});

test("every built-in song changes section without parts all starting or stopping at once", () => {
  const ways = {}, songs = [...packOf(), ...packOf("songs/grid.json")];
  let steps = 0, changes = 0;
  for (const [id, s] of songs) {
    assert.deepEqual(validateSong(s), [], id);
    const { lines, changes: n } = look(s);
    changes += n;
    for (const x of lines) for (const w of x.why) { assert.equal(w, "step", `${id} bar ${x.bar}: ${x.section} ${w}`); steps++; }
    assert.ok(s.ring >= 1);
    for (const f of s.form) {
      for (const m of f.moves || []) (ways[s.family] ||= new Set()).add(m.part ? `part ${m.what}` : m.what);
      for (const [r, x] of Object.entries(f.leave || {})) assert.ok(x > (f.enter?.[r] ?? 0), `${id}: ${r} leaves before it comes in`);
      // Ending on the far value is a cut on the next downbeat; nothing stays moved after that.
      for (const m of f.moves || []) assert.ok(m.points.at(-1)[0] <= f.bars, id);
    }
  }
  assert.ok(steps < changes * 0.02, `${steps} level steps with no lead-in in ${changes} changes`);
  assert.ok(ways.song.size >= 5 && ways.groove.size >= 5 && ways.journey.size >= 5 && ways.ambient.size >= 2, "more than one way of doing it");
});

test("section changes never put two pads together or a part where its notes don't fit", () => {
  for (const [id, s] of packOf()) {
    const held = ["keys", "pluck", "texture"].filter((r) => s.tracks[r].level > 0 && holds(r, s.tracks[r].kit?.preset));
    for (let b = 0, f; b < totalBars(s); b += f.bars) {
      f = posAt(s, b).index; f = s.form[f];
      const spans = [...held, "pad"].filter((r) => (r === "pad" ? f.pad ?? 1 : f.layers[r]) > 0).map((r) => [Math.round((f.enter?.[r] ?? 0) * f.bars), Math.round((f.leave?.[r] ?? 1) * f.bars)]).sort((x, y) => x[0] - y[0]);
      for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] >= spans[i - 1][1], `${id} ${f.section}: two held sounds at once`);
    }
  }
});
