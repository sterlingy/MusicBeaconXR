// Notes that move while they sound: what the generator writes (src/express.js),
// what the mixer makes of it (src/mixer.js) and what reaches SynthKit
// (src/bends.js): node --test web/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateSong, validateSong, MODES } from "../src/song.js";
import { blend, Harmony, stepEvents, padChord, padBends } from "../src/mixer.js";
import { NoteBends, bendAt, bendReach, BEND_CLEAR } from "../src/bends.js";
import { songPosition, secondsPerBar, totalBars } from "../src/form.js";
import { SOUND_RANGES } from "../src/kitcatalog.js";
import { bendFloor, sampled, soundRange } from "../src/ranges.js";
import { KitPart } from "../src/kit/kitplayer.js";
import { remixSong, defaults } from "../src/remix.js";

const songs = Array.from({ length: 160 }, (_, i) => generateSong(`express:${i}`));
const BARS = ["pattern", "patternB", "patternLast"], FIELDS = ["slide", "bend", "turn", "vib", "to"];
const moving = (e) => FIELDS.some((k) => e[k]);
const notesOf = (t) => BARS.flatMap((k) => (Array.isArray(t[k]) ? t[k].flat().filter(Boolean) : []));

/** Plays songs together as the engine does. `heard({role, note, at, off, late, bends})` for each note, and every bend sent. */
function play(active, { bars = 16, sounds = {}, soundsAt = null, form = true } = {}) {
  const h = new Harmony(), nb = new NoteBends(), notes = [], sent = [], sec = 0.125;
  let held = [];
  for (let bar = 0; bar < bars; bar++) {
    const act = active(bar).map((a) => ({ ...a, pos: form ? songPosition(a.song, (bar + 0.5) * secondsPerBar(a.song)) : undefined })), mix = blend(act), s = soundsAt ? soundsAt(bar) : sounds;
    h.update(act, bar);
    h.pos = act.find((a) => a.id === h.id)?.pos ?? null;
    const chord = padChord(h, bar, s.pad), t = bar * 16 * sec;
    if (chord.join() !== held.join()) { nb.strike("pad", chord, t, 16 * sec, sec); for (const n of chord) notes.push({ role: "pad", note: n, at: t, bends: true }); held = chord; }
    else nb.settle("pad", t);
    nb.move("pad", t, sec, padBends(h, bar, chord, s.pad));
    for (let q = 0; q < 16; q++) {
      for (const e of stepEvents(act, mix, h, bar, q, s)) {
        if (e.role === "drums") { assert.ok(!e.bends && !e.vib); continue; }
        const at = t + (q + (e.late || 0)) * sec;
        nb.strike(e.role, e.notes, at, (e.gate * 0.95 - (e.late || 0)) * sec, sec, e.bends, e.vib);
        for (const n of e.notes) notes.push({ role: e.role, note: n, at, gate: e.gate, bends: (e.bends || []).find((b) => b.note === n)?.pts, vib: e.vib, sound: s[e.role] });
      }
      sent.push(...nb.take(t + (q + 1) * sec).map(([role, note, x, time]) => ({ role, note, x, time })));
    }
  }
  return { notes, sent, h };
}

test("new songs move: the bass most, plain notes in the majority, and never the piano or drums", () => {
  const share = {};
  for (const s of songs) {
    assert.deepEqual(validateSong(s), [], s.title);
    for (const [role, t] of Object.entries(s.tracks)) {
      const all = notesOf(t), some = all.filter(moving).length;
      if (role === "drums") { assert.ok(!JSON.stringify(t.pattern).includes("bend")); continue; }
      if (!(t.level > 0) || !bendReach(role, t.sample ? `sample:${t.sample}` : t.kit.preset, s.inTune)) { assert.equal(some, 0, `${s.title}: ${role} on ${t.sample || t.kit.preset} stays put`); continue; }
      (share[`${role} ${s.family}`] ||= []).push(some / all.length);
    }
    assert.ok(!(s.tracks.keys.sample === "piano" && notesOf(s.tracks.keys).some(moving)));
  }
  const mean = (k) => share[k].reduce((a, b) => a + b, 0) / share[k].length;
  for (const f of ["song", "groove"]) {
    assert.ok(mean(`bass ${f}`) > 0.12 && mean(`bass ${f}`) < 0.4, `bass in a ${f}: ${mean(`bass ${f}`).toFixed(2)}`);
    assert.ok(mean(`lead ${f}`) < 0.25 && mean(`keys ${f}`) < 0.15 && mean(`pluck ${f}`) < 0.1);
  }
  assert.ok(mean("bass journey") < 0.1, "a journey's running bass only a little");
});

test("strings that sound flat stay put, unless the song has them in tune and SynthKit can", () => {
  for (const flat of ["Ember Palm", "Muted Pluck", "Hush Koto", "Scale Koto"]) {
    assert.equal(bendReach("pluck", flat), 0, flat);
    assert.ok(bendReach("pluck", flat, true) > 0, flat);
  }
  const song = songs.find((s) => !s.tracks.pluck.sample && s.tracks.pluck.level > 0 && bendReach("pluck", s.tracks.pluck.kit.preset, true) && !bendReach("pluck", s.tracks.pluck.kit.preset) && notesOf(s.tracks.pluck).some(moving));
  assert.ok(song, "a song whose flat strings move, now they're in tune");
  const bends = (s, sounds) => play(() => [{ id: "a", w: 1, song: s }], { bars: totalBars(s), sounds }).notes.filter((n) => n.role === "pluck" && n.bends).length;
  assert.ok(bends(song) > 0);
  assert.equal(bends(song, { inTune: false }), 0, "a player that can't tune them plays the notes plain");
  assert.equal(bends({ ...song, inTune: undefined }), 0, "and so does a song without the field");
  // The setting goes back after every preset load, only on Driftwood, only where SynthKit has it.
  const run = (tunes, inTune, instrument = "Driftwood") => {
    const set = {}, part = new KitPart("pluck", { setParam: (id, v) => { set[id] = v; } }, null, null, { instrument, tunes });
    Object.assign(part, { kitName: "Ember Palm", kitInTune: inTune });
    part.setParams();
    return set["model.in_tune"];
  };
  assert.deepEqual([run(true, true), run(true, false), run(false, true), run(true, true, "Prism")], [1, 0, undefined, undefined]);
});

test("the notes are the ones the song has without it; only the bass holds some longer or leaves a passing one out", () => {
  const old = JSON.parse(readFileSync(new URL("../../tests/fixtures/stored_songs.json", import.meta.url))).songs;
  for (const { song } of old) for (const [role, t] of Object.entries(song.tracks)) if (role !== "drums") assert.ok(!notesOf(t).some(moving), "stored songs have none");
  for (const s of songs) for (const k of BARS) for (const bar of s.tracks.bass[k] || []) {
    const at = bar.flatMap((e, i) => (e ? [i] : []));
    at.forEach((i, n) => assert.ok(bar[i].g <= (at[n + 1] ?? 32) - i, "bass notes don't overlap"));
  }
});

test("a move ends on the scale, and starts there or on the note before it", () => {
  let n = 0;
  for (const s of songs.slice(0, 80)) {
    const last = {}, scale = new Set([...MODES[s.key.mode], ...Object.values(s.sections).concat({ progression: s.progression }).flatMap((x) => (x.progression || []).flatMap((c) => (c.m ? MODES[c.m] : [])))].map((x) => (x + s.key.root) % 12));
    for (const e of play(() => [{ id: "a", w: 1, song: s }], { bars: 24 }).notes) {
      if (Array.isArray(e.bends)) {
        n++;
        for (const [, x] of e.bends) assert.ok(scale.has((((e.note + x) % 12) + 12) % 12), `${s.title}: ${e.role} ${e.note} by ${x}`);
        assert.ok(e.bends.every(([, x]) => Math.abs(x) <= 12) && e.bends.every(([t], i) => !i || t >= e.bends[i - 1][0]));
        if (e.role === "bass" && Math.abs(e.bends[0][1]) > 3) assert.equal(e.note + e.bends[0][1], last.bass, "a slide starts where the last note ended (a scoop is a scale step, up to 3 semitones in harmonic minor)");
      }
      last[e.role] = e.note + (Array.isArray(e.bends) ? e.bends.at(-1)[1] : 0);
    }
  }
  assert.ok(n > 1000, `${n} moves`);
});

/** Every bend sent must belong to the note that is sounding: none within 5 ms before a strike, and none on a note struck plain. */
function clean({ notes, sent }, what) {
  const by = {};
  for (const n of notes) (by[`${n.role} ${n.note}`] ||= []).push(n);
  for (const b of sent) {
    const all = by[`${b.role} ${b.note}`], k = all.findLastIndex((n) => n.at <= b.time + 1e-9);
    assert.ok(k >= 0, `${what}: a bend before its note`);
    assert.ok(all[k].bends || all[k].vib, `${what}: ${b.role} ${b.note} bent ${b.x.toFixed(2)} though it was struck plain`);
    if (all[k + 1]) assert.ok(b.time <= all[k + 1].at - BEND_CLEAR + 1e-6, `${what}: a bend runs into the next note`);
  }
}

test("no later note is left bent: alone, swung, blended, walking between beacons, changing sounds, and remixed", () => {
  const live = songs.filter((s) => s.tracks.bass.level > 0), groove = live.find((s) => s.swing), sum = (w, ...ss) => ss.map((song, i) => ({ id: `b${i}`, w: w[i], song }));
  clean(play(() => sum([1], groove), { bars: 64 }), "swung");
  for (let i = 0; i < 30; i++) {
    const [a, b, c] = [live[i], live[(i * 3 + 1) % live.length], live[(i * 5 + 2) % live.length]];
    clean(play(() => sum([1], a), { bars: 40 }), "alone");
    clean(play(() => sum([1], a), { form: false }), "as the app plays it");
    clean(play(() => sum([0.5, 0.3, 0.2], a, b, c), { bars: 24 }), "blended");
    clean(play((bar) => sum([Math.max(0.02, 1 - bar / 20), Math.min(0.98, bar / 20)], a, b), { bars: 24 }), "walking");
    clean(play(() => sum([1], a), { bars: 24, soundsAt: (bar) => ({ bass: bar % 3 ? "Acid Tide" : "sample:bassoon", lead: bar % 2 ? "sample:flute" : "Comet Tail", pluck: bar % 4 ? "Ember Palm" : "Dew Koto" }) }), "other sounds");
    clean(play(() => sum([1], remixSong(a, { ...defaults(), on: true, energy: i % 2 ? -1 : 1, key: 3, mood: i % 3 - 1 })), { bars: 24 }), "remixed");
  }
});

test("a bass moves only where its lowest strong tone is at 55 Hz or above, on the song's own sound or another", () => {
  let n = 0;
  for (const s of songs.filter((x) => x.tracks.bass.level > 0)) for (const other of [null, "Deep Current", "sample:contrabass"]) {
    const t = s.tracks.bass, own = t.sample ? `sample:${t.sample}` : t.kit.preset, sound = other || own, { short } = SOUND_RANGES.bass[sound];
    for (const e of play(() => [{ id: "a", w: 1, song: s }], { bars: 16, sounds: { bass: sound } }).notes) {
      if (e.role !== "bass" || !Array.isArray(e.bends)) continue;
      n++;
      assert.ok(Math.min(0, ...e.bends.map(([, x]) => x)) + e.note >= short + 5, `${s.title}: ${sound} ${e.note} ${JSON.stringify(e.bends)}`);
    }
  }
  assert.ok(n > 1000, `${n}`);
});

test("no low move anywhere: every built-in and pilot song, start to end, each part on its own sound", () => {
  const built = ["grid", "globe"].flatMap((k) => Object.values(JSON.parse(readFileSync(new URL(`../../songs/${k}.json`, import.meta.url))).songs));
  const pilot = [546, 227, 311, 439, 90, 160, 77, 105, 262, 334, 499, 154].map((n) => generateSong(`pilot:${n}`)), n = {};
  for (const s of [...built, ...pilot]) {
    const h = new Harmony(), sounds = Object.fromEntries([...Object.entries(s.tracks), ["pad", s.pad]].map(([r, t]) => [r, t?.sample ? sampled(t.sample) : t?.kit?.preset || ""]));
    const see = (role, { note, pts }) => {
      // The other parts' ranges start where their lowest strong tone is E2 (82 Hz); a fifth under that is 55 Hz.
      const range = soundRange(role, sounds[role]), floor = role === "bass" ? bendFloor(range) : range.short - 7;
      n[role] = (n[role] || 0) + 1;
      assert.ok(note + Math.min(0, ...pts.map(([, x]) => x)) >= floor, `${s.title}: ${role} on ${sounds[role]}, ${note} ${JSON.stringify(pts)}`);
    };
    for (let bar = 0; bar < totalBars(s); bar++) {
      const pos = songPosition(s, (bar + 0.5) * secondsPerBar(s)), act = [{ id: "a", w: 1, song: s, pos }], mix = blend(act);
      h.update(act, bar);
      h.pos = pos;
      for (let q = 0; q < 16; q++) for (const e of stepEvents(act, mix, h, bar, q, sounds)) for (const b of e.bends || []) see(e.role, b);
      for (const b of padBends(h, bar, padChord(h, bar, sounds.pad), sounds.pad) || []) see("pad", b);
    }
  }
  assert.ok(n.bass > 10000 && n.lead > 5000, JSON.stringify(n));
});

test("sounds that don't bend play the same notes plain: piano, mallets, the flat Driftwood strings", () => {
  for (const [role, sound] of [["keys", "sample:piano"], ["bass", "River Tar"], ["keys", "Velvet Felt Keys"], ["pluck", "Ember Palm"], ["pluck", "Hush Koto"], ["pluck", "sample:glock"], ["pluck", "Marimba"], ["drums", ""]]) assert.equal(bendReach(role, sound), 0, sound);
  for (const [role, sound] of [["bass", ""], ["bass", "Acid Tide"], ["lead", "Comet Tail"], ["pluck", "Dew Koto"], ["bass", "sample:contrabass"], ["pad", "Amber Hearth"]]) assert.ok(bendReach(role, sound) > 0, sound || role);
  const s = songs.find((x) => x.tracks.keys.level > 0 && notesOf(x.tracks.keys).some(moving)), at = (keys) => play(() => [{ id: "a", w: 1, song: s }], { bars: 32, sounds: { keys } }).notes.filter((n) => n.role === "keys");
  assert.ok(at("Prism Keys").some((n) => n.bends));
  assert.ok(!at("sample:piano").some((n) => n.bends));
});

test("a slide reaches back only to a near note, and a turn waits for the way into a bigger section", () => {
  const bar = (...at) => { const b = Array(16).fill(null); for (const [s, e] of at) b[s] = { o: 1, v: 0.8, g: 2, ...e }; return b; };
  const song = (pattern) => ({ ...structuredClone(songs[0]), key: { root: 0, mode: "major" }, progression: [0], form: undefined, sections: undefined, swing: 0, tracks: { bass: { level: 1, params: {}, pattern } } });
  const bends = (pattern, extra = {}) => play(() => [{ id: "a", w: 1, song: { ...song(pattern), ...extra } }], { bars: 2, form: !!extra.form, sounds: { bass: "Acid Tide" } }).notes.filter((n) => n.role === "bass").map((n) => n.bends);
  assert.deepEqual(bends([bar([0, { d: 0, g: 4 }], [4, { d: 4, slide: 1 }])]).slice(0, 2), [undefined, [[0, -7], [1, 0]]]);
  assert.equal(bends([bar([0, { d: 0, g: 1 }], [8, { d: 4, slide: 1 }])])[1], undefined, "after a long rest it starts fresh");
  assert.equal(bends([bar([0, { d: 0, g: 4 }], [4, { d: 0, slide: 1 }])])[1], undefined, "nowhere to slide from the same note");
  const form = [{ section: "break", bars: 1 }, { section: "chorus", bars: 1 }], turned = bends([bar([0, { d: 0, bend: [[0, -1], [1, 0]], turn: [[0, 0], [2, 7]] }])], { form, patternB: undefined, sections: { break: { energy: 0.2 }, chorus: { energy: 1 } } });
  assert.deepEqual(turned.filter((b) => b?.at(-1)[1] === 12).length, 1, "once: at the end of the breakdown");
  assert.deepEqual(turned.filter((b) => b?.at(-1)[1] === 0).length, 1);
});

test("the line of bends: starts bent, eases, ends exactly, every 5 ms", () => {
  assert.equal(bendAt([[0, -2], [0.1, 0]], 0), -2);
  assert.equal(bendAt([[0, -2], [0.1, 0]], 0.05), -1);
  assert.equal(bendAt([[0, -2], [0.1, 0]], 3), 0);
  const nb = new NoteBends();
  nb.strike("bass", [40], 1, 0.5, 0.125, [{ note: 40, pts: [[0, -2], [1, 0]] }]);
  const out = [...nb.take(1.06), ...nb.take(1.2)];
  assert.deepEqual(out[0], ["bass", 40, -2, 1]);
  assert.deepEqual(out.at(-1), ["bass", 40, 0, 1.125]);
  assert.ok(out.every((e, i) => !i || (e[3] - out[i - 1][3] < 0.0051 && e[2] >= out[i - 1][2])));
  assert.equal(nb.live.length, 0);
  // A pad note that ends its bar bent comes back if the chord goes on.
  nb.strike("pad", [60, 64], 2, 2, 0.125);
  nb.move("pad", 2, 0.125, [{ note: 64, pts: [[12, 0], [16, 2]] }]);
  nb.take(4.01);
  nb.settle("pad", 4);
  assert.deepEqual(nb.take(5).at(-1), ["pad", 64, 0, 4.4]);
  // And one struck anew is forgotten.
  nb.strike("pad", [60, 64], 6, 2, 0.125, [{ note: 64, pts: [[0, 0], [2, 1]] }]);
  nb.take(7);
  nb.strike("pad", [62, 65], 7, 2, 0.125);
  nb.settle("pad", 9);
  assert.deepEqual(nb.take(10), []);
});

test("a SynthKit without note bends plays the notes plain and is never asked to bend", () => {
  const log = [], synth = { context: { currentTime: 0 }, noteOn: (n) => log.push(`on ${n}`), noteOff() {}, noteBend: (n, x) => log.push(`bend ${n} ${x}`) }, channel = { input: { gain: { setTargetAtTime() {} } } };
  const old = new KitPart("bass", synth, channel), now = new KitPart("bass", synth, channel, null, { bends: true });
  old.note(40, 1, 0.5, 0.8);
  old.bend(40, -2, 1);
  assert.deepEqual(log, ["on 40"]);
  now.bend(40, -2, 1);
  assert.deepEqual(log, ["on 40", "bend 40 -2"]);
});

test("songs with a badly formed move are refused", () => {
  const s = songs.find((x) => x.tracks.bass.level > 0), step = s.tracks.bass.pattern[0].findIndex(Boolean);
  for (const bad of [{ bend: "up" }, { bend: [[0]] }, { bend: [[2, 0], [1, 1]] }, { bend: [[0, 90]] }, { slide: -1 }, { vib: 5 }, { turn: [] }, { tone: 9 }]) {
    const x = structuredClone(s);
    Object.assign(x.tracks.bass.pattern[0][step], bad);
    assert.equal(validateSong(x).length, 1, JSON.stringify(bad));
  }
  assert.equal(validateSong({ ...s, pad: { ...s.pad, moves: [{ to: 99 }] } }).length, 1);
});
