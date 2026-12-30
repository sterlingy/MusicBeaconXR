// Every part's notes stay inside the measured range of the sound that plays
// them (src/ranges.js). A bass: never so low that a short note is heard as a
// pop, never so high that it stops being a bass or glares. The others: out of
// the bass's octave, and neither shrill nor thin nor far from what was recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blend, Harmony, stepEvents, targetTempo, mixSound, padChord, foldIntoRange, FROM_MIX } from "../src/mixer.js";
import { songPosition } from "../src/form.js";
import { KIT_SOUNDS } from "../src/kitsounds.js";
import { KIT_CATALOG, SOUND_RANGES, SOUND_TAILS } from "../src/kitcatalog.js";
import { inRange, tooLow, soundRange, sampled, placeLine, noteInRange, bassLines, partLines, settle, linesFit as fitsPart } from "../src/ranges.js";
import { generateSong, SAMPLE_CHOICES } from "../src/song.js";

const pack = (f) => Object.entries(JSON.parse(readFileSync(new URL(`../../songs/${f}.json`, import.meta.url))).songs);
const songs = [...pack("grid"), ...pack("globe")];
const linesFit = (lines, sound) => fitsPart("bass", lines, sound);
const SOUNDS = [...KIT_SOUNDS.bass.map((s) => s[0]), "", ...SAMPLE_CHOICES.bass.map(sampled)];

/** Every bass note of `active` ([{id, w, song}]): each section of the leading song's form once, and the verse loop the app plays. */
function bassNotes(active, bass = FROM_MIX) {
  const out = [], lead = active[0].song, seen = new Set();
  const play = (where, bars, posAt) => {
    const h = new Harmony();
    for (let bar = 0; bar < bars; bar++) {
      const now = active.map((a) => ({ ...a, pos: posAt?.(a.song, bar) })), mix = blend(now);
      h.update(now, bar);
      h.pos = now.find((a) => a.id === h.id).pos || null;
      for (let s = 0; s < 16; s++) for (const e of stepEvents(now, mix, h, bar, s, { bass })) if (e.role === "bass") {
        const range = soundRange("bass", bass === FROM_MIX ? mixSound(mix.roles.bass) : bass);
        out.push({ ...e, where, bar, midi: e.notes[0], range, sec: (e.gate * 0.95 * 15) / targetTempo(active) });
      }
    }
  };
  play("loop", 16);
  const spb = 240 / lead.bpm;
  let t = 0;
  for (const f of lead.form || []) {
    const at = t;
    t += f.bars;
    if (seen.has(f.section)) continue;
    seen.add(f.section);
    let start = 0; // the form's own bar 0 isn't at time 0
    while (songPosition(lead, start * spb + spb / 2).bar !== at) start++;
    play(f.section, f.bars, (song, bar) => songPosition(song, (start + bar) * spb + spb / 2));
  }
  return out;
}
const outside = (n) => !inRange(n.range, n.midi, n.sec);
const says = (n) => `${n.where} bar ${n.bar}: note ${n.midi} for ${n.sec.toFixed(2)} s, range ${JSON.stringify(n.range)}`;

test("every bass sound has a measured range, wide enough to hold any note", () => {
  assert.deepEqual(Object.keys(SOUND_RANGES.bass).sort(), [...SOUNDS].sort());
  assert.equal(KIT_CATALOG.bass.length + 5, SOUNDS.length);
  for (const [name, r] of Object.entries(SOUND_RANGES.bass)) {
    assert.ok(r.held <= r.short && r.high - r.short >= 11, `${name} ${JSON.stringify(r)}`);
    assert.ok(r.up.length === 2 && r.up.every((v) => Math.abs(v) < 15), name);
  }
});

test("every built-in song's bass stays in its sound's range, in every section, and no line but an outro's is split", () => {
  let notes = 0;
  for (const [id, song] of songs) {
    for (const n of bassNotes([{ id, w: 1, song }])) { notes++; assert.ok(!outside(n), `${id} ${song.title}, ${song.tracks.bass.kit?.preset}: ${says(n)}`); }
    const lines = bassLines(song), { kit, sample } = song.tracks.bass;
    assert.ok(linesFit(lines, kit.preset), `${id} ${song.title}: a line doesn't fit ${kit.preset}`);
    if (sample) assert.ok(linesFit(lines, sampled(sample)), `${id} ${song.title}: a line doesn't fit ${sample}`);
  }
  assert.ok(notes > 10000);
});

test("new songs choose a bass sound their lines fit", () => {
  for (let i = 0; i < 600; i++) {
    const song = generateSong(`ranges:${i}`), { kit, sample } = song.tracks.bass, lines = bassLines(song);
    assert.ok(linesFit(lines, kit.preset) && (!sample || linesFit(lines, sampled(sample))), `ranges:${i} on ${kit.preset}, ${sample}`);
  }
});

test("any bass sound swapped into a song, and any blend, stays in range too", () => {
  for (const [id, song] of songs.filter((_, i) => i % 40 === 0)) {
    for (const sound of SOUNDS) for (const n of bassNotes([{ id, w: 1, song }], sound)) assert.ok(!outside(n), `${id} on ${sound || "the base sound"}: ${says(n)}`);
  }
  // Walking between beacons: one song's bass in another's key, at a tempo between them.
  for (let i = 0; i < 60; i++) {
    const active = [0.55, 0.45].map((w, k) => { const [id, song] = songs[(i * 11 + k * 137) % songs.length]; return { id, w, song }; });
    for (const sound of ["Coral Octave", "Riptide Pluck", "Hollow Reed", "Fizz Felt", "", sampled("tuba")]) for (const n of bassNotes(active, sound)) assert.ok(!outside(n), `${active.map((a) => a.id)} on ${sound}: ${says(n)}`);
  }
});

test("a line moves whole, by the fewest octaves, and no further than it must", () => {
  let moved = 0;
  for (const [id, song] of songs) for (const line of bassLines(song)) {
    const range = soundRange("bass", song.tracks.bass.kit.preset), { up, out } = placeLine(line, range);
    assert.equal(out, 0);
    if (!up) continue;
    moved++;
    assert.ok(line.some(([m, sec]) => !inRange(range, m, sec)), `${id} moved for nothing`);
    if (up > 1) assert.ok(line.some(([m, sec]) => !inRange(range, m + 12 * (up - 1), sec)), `${id} moved too far`);
  }
  assert.ok(moved > 100);
  // A line too wide for every recorded bass keeps its synth.
  assert.ok(songs.filter(([, s]) => s.tracks.bass.sample).length > 100);
  const r = { short: 52, held: 45, high: 65, up: [-2, -4] };
  assert.ok(!tooLow(r, 46, 1) && tooLow(r, 46, 0.05) && tooLow(r, 44, 9) && !tooLow(r, 52, 0.01));
  for (let m = 12; m < 100; m++) { const n = noteInRange(r, m, 0.05); assert.ok(inRange(r, n, 0.05) && (n - m) % 12 === 0, `${m} to ${n}`); }
  assert.deepEqual(placeLine([[40, 0.05], [45, 0.05]], r), { up: 1, out: 0 });
});

// ---------------------------------------------------------------- the other parts

const OTHERS = ["keys", "lead", "pluck", "texture", "pad"];
const named = (part) => [...KIT_SOUNDS[part].map((s) => s[0]), ...new Set((SAMPLE_CHOICES[part] || []).map(sampled))];
const soundsOf = (song, part) => { const t = part === "pad" ? song.pad : song.tracks[part]; return [t.kit.preset, ...(t.sample ? [sampled(t.sample)] : [])]; };

/** Plays songs through the leading song's whole form, or its verse loop, calling each(part, notes, event) for every note and pad chord. */
function play(active, sounds, each, { form = true, bars = 16 } = {}) {
  const lead = active[0].song, spb = 240 / lead.bpm, h = new Harmony(), pad = sounds.pad ?? FROM_MIX;
  for (let bar = 0; bar < (form ? lead.form.reduce((n, f) => n + f.bars, 0) : bars); bar++) {
    const now = active.map((a) => (form ? { ...a, pos: songPosition(a.song, bar * spb + spb / 2) } : a)), mix = blend(now);
    h.update(now, bar);
    h.pos = now.find((a) => a.id === h.id).pos || null;
    each("pad", padChord(h, bar, pad), { bar, pos: h.pos, mix });
    for (let s = 0; s < 16; s++) for (const e of stepEvents(now, mix, h, bar, s, sounds)) if (e.role !== "drums") each(e.role, e.notes, { ...e, bar, step: s, pos: h.pos, mix });
  }
}

test("every sound of the other parts has a measured range, and the keys, plucks and textures a tail", () => {
  for (const part of OTHERS) {
    assert.deepEqual(Object.keys(SOUND_RANGES[part]).sort(), named(part).sort(), part);
    for (const [name, r] of Object.entries(SOUND_RANGES[part])) assert.ok(r.short === r.held && r.high - r.short >= 17 && !r.up[0] && !r.up[1], `${name} ${JSON.stringify(r)}`);
  }
  assert.deepEqual(Object.keys(SOUND_TAILS), ["keys", "pluck", "texture"]);
  for (const part in SOUND_TAILS) {
    assert.deepEqual(Object.keys(SOUND_TAILS[part]).sort(), named(part).sort(), part);
    for (const [name, [rise, held, tail]] of Object.entries(SOUND_TAILS[part])) assert.ok(rise >= 0 && rise < 2 && held <= 0 && tail >= 0 && tail <= 5, name);
  }
  // An organ holds, a piano dies away, a drone takes its time.
  assert.ok(SOUND_TAILS.keys["Neon Organ"][1] > -6 && SOUND_TAILS.keys["sample:piano"][1] < -15 && SOUND_TAILS.texture["Velvet Drone"][0] > 0.5);
  assert.equal(soundRange("texture", ""), null, "a part on its base sound plays as it's written");
});

test("every built-in song's parts stay in their sounds' ranges, in every section", () => {
  const n = {};
  for (const [id, song] of songs) {
    for (const part of OTHERS) for (const sound of soundsOf(song, part)) assert.ok(fitsPart(part, partLines(song, part), sound), `${id} ${song.title}: the ${part} doesn't fit ${sound}`);
    const check = (part, notes, { bar, pos, lift }) => {
      if (part === "bass" || pos?.type === "outro") return;
      const sound = soundsOf(song, part).at(-1), r = soundRange(part, sound);
      n[part] = (n[part] || 0) + 1;
      if (lift) n.moved = (n.moved || 0) + 1;
      for (const m of notes) assert.ok(inRange(r, m, 1), `${id} ${song.title} ${pos?.type || "loop"} bar ${bar}: ${part} note ${m} on ${sound}, ${JSON.stringify(r)}`);
    };
    play([{ id, w: 1, song }], {}, check);
    play([{ id, w: 1, song }], {}, check, { form: false });
  }
  for (const part of OTHERS) assert.ok(n[part] > 5000, `${part} ${n[part]}`);
  assert.ok(n.moved > 100, "some lines move");
});

test("new songs choose sounds their lines fit, for every part", () => {
  for (let i = 0; i < 600; i++) {
    const song = generateSong(`part ranges:${i}`);
    for (const part of OTHERS) for (const sound of soundsOf(song, part)) assert.ok(fitsPart(part, partLines(song, part), sound), `part ranges:${i}: the ${part} doesn't fit ${sound}`);
  }
});

test("on any swapped sound, and in any blend, a line moves whole, only when it then fits, and never into the bass's octave", () => {
  let moved = 0, kept = 0;
  const compare = (active, sounds, form) => {
    const plain = [], now = [];
    play(active, Object.fromEntries([...OTHERS, "bass"].map((p) => [p, p === "bass" ? sounds.bass ?? FROM_MIX : ""])), (part, notes, e) => plain.push([part, notes, e]), { form });
    play(active, sounds, (part, notes, e) => now.push([part, notes, e]), { form });
    assert.equal(now.length, plain.length);
    const by = {};
    now.forEach(([part, notes, e], i) => {
      if (part === "bass") return assert.deepEqual(notes, plain[i][1], "the bass doesn't mind the other parts' sounds");
      const up = (notes[0] - plain[i][1][0]) / 12, r = soundRange(part, sounds[part]);
      assert.ok(notes.every((m, k) => m === plain[i][1][k] + 12 * up), `${part}: a chord keeps its voicing`);
      assert.ok((part === "pluck" || part === "texture" ? [0, 1, -1] : [0, 1]).includes(up), `${part} moved ${up}`);
      if (up) { moved++; assert.ok(notes.every((m) => inRange(r, m, 1)), `${part} moved but doesn't fit ${sounds[part]}`); } else kept++;
      // One move for the whole line: the same while the section and the song playing it stay the same.
      const key = `${part}|${e.id ?? ""}|${e.pos ? `${e.pos.type}${e.pos.repeat}` : ""}|${JSON.stringify(e.mix.roles.keys.params.octave)}`;
      if (part !== "pad" && active.length === 1) assert.equal((by[key] ??= up), up, `${part} split its line on ${sounds[part]}`);
    });
  };
  const pickOf = (list, i) => list[i % list.length];
  songs.filter((_, i) => i % 9 === 0).forEach(([id, song], i) => { for (let k = 0; k < 3; k++) compare([{ id, w: 1, song }], Object.fromEntries(OTHERS.map((p, j) => [p, pickOf(named(p), i * 3 + k + j)])), k > 0); });
  for (let i = 0; i < 80; i++) {
    const active = [0.55, 0.45].map((w, k) => { const [id, song] = songs[(i * 13 + k * 211) % songs.length]; return { id, w, song }; });
    compare(active, Object.fromEntries(OTHERS.map((p, j) => [p, pickOf(named(p), i + j)])), i % 2 > 0);
  }
  assert.ok(moved > 500 && kept > 10000, `${moved} moved, ${kept} not`);
});

test("a part's line goes up before down, tunes and chords never go down, and one that can't fit whole stays", () => {
  const r = { short: 60, held: 60, high: 80, up: [0, 0] }, line = (...ms) => ms.map((m) => [m, 1]);
  assert.deepEqual(settle("lead", line(55, 65), r), { up: 1, out: 0 });
  assert.deepEqual(settle("lead", line(75, 85), r), { up: 0, out: 1 });
  assert.deepEqual(settle("pluck", line(75, 85), r), { up: -1, out: 0 });
  assert.deepEqual(settle("texture", line(50, 79), r), { up: 0, out: 1 });
  assert.equal(foldIntoRange("texture", 20), 20);
});
