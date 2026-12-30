// Every bass note stays inside the measured range of the sound that plays it
// (src/ranges.js): never so low that a short note is heard as a pop, never so
// high that it stops being a bass or glares.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blend, Harmony, stepEvents, targetTempo, mixBass, BASS_FROM_MIX } from "../src/mixer.js";
import { songPosition } from "../src/form.js";
import { KIT_SOUNDS } from "../src/kitsounds.js";
import { KIT_CATALOG, SOUND_RANGES } from "../src/kitcatalog.js";
import { inRange, tooLow, soundRange, sampled, placeLine, noteInRange, bassLines, linesFit } from "../src/ranges.js";
import { generateSong, SAMPLE_CHOICES } from "../src/song.js";

const pack = (f) => Object.entries(JSON.parse(readFileSync(new URL(`../../songs/${f}.json`, import.meta.url))).songs);
const songs = [...pack("grid"), ...pack("globe")];
const SOUNDS = [...KIT_SOUNDS.bass.map((s) => s[0]), "", ...SAMPLE_CHOICES.bass.map(sampled)];

/** Every bass note of `active` ([{id, w, song}]): each section of the leading song's form once, and the verse loop the app plays. */
function bassNotes(active, bass = BASS_FROM_MIX) {
  const out = [], lead = active[0].song, seen = new Set();
  const play = (where, bars, posAt) => {
    const h = new Harmony();
    for (let bar = 0; bar < bars; bar++) {
      const now = active.map((a) => ({ ...a, pos: posAt?.(a.song, bar) })), mix = blend(now);
      h.update(now, bar);
      h.pos = now.find((a) => a.id === h.id).pos || null;
      for (let s = 0; s < 16; s++) for (const e of stepEvents(now, mix, h, bar, s, bass)) if (e.role === "bass") {
        const range = soundRange("bass", bass === BASS_FROM_MIX ? mixBass(mix.roles.bass) : bass);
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
  assert.equal(soundRange("lead", "Comet Tail"), null, "other parts have no ranges yet");
});
