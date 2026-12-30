// No bass may sound too low: many bass sounds play an octave or two under the
// written note, and a short note down there is heard as a pop (mixer.js lineLift).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { blend, Harmony, stepEvents, targetTempo, foldIntoRange, noteLift, BASS_FROM_MIX, BASS_SAMPLED, LOW_HZ, FLOOR_HZ, LOW_WAVES } from "../src/mixer.js";
import { songPosition } from "../src/form.js";
import { KIT_SOUNDS, bassDepth } from "../src/kitsounds.js";
import { KIT_CATALOG, BASS_DEPTH } from "../src/kitcatalog.js";

const pack = (f) => Object.entries(JSON.parse(readFileSync(new URL(`../../songs/${f}.json`, import.meta.url))).songs);
const songs = [...pack("grid"), ...pack("globe")];

/** Every bass note of `active` ([{id, w, song}]): each section of the leading song's form once, and the verse loop the app plays. */
function bassNotes(active, bass) {
  const out = [], lead = active[0].song, seen = new Set();
  const play = (where, bars, posAt) => {
    const h = new Harmony();
    for (let bar = 0; bar < bars; bar++) {
      const now = active.map((a) => ({ ...a, pos: posAt?.(a.song, bar) })), mix = blend(now);
      h.update(now, bar);
      h.pos = now.find((a) => a.id === h.id).pos || null;
      for (let s = 0; s < 16; s++) for (const e of stepEvents(now, mix, h, bar, s, bass)) if (e.role === "bass") {
        const sound = bass !== BASS_FROM_MIX ? bass : mix.roles.bass.sample ? BASS_SAMPLED : mix.roles.bass.kits[0].preset;
        out.push({ ...e, where, bar, hz: 440 * 2 ** ((e.notes[0] - 69) / 12 - (sound === BASS_SAMPLED ? 0 : bassDepth(sound)[0])), sec: (e.gate * 0.95 * 15) / targetTempo(active) });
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
const tooLow = (n) => n.hz < FLOOR_HZ || (n.hz < LOW_HZ && n.hz * n.sec < LOW_WAVES - 1e-9);
const says = (n) => `${n.where} bar ${n.bar}: ${n.hz.toFixed(1)} Hz for ${(n.hz * n.sec).toFixed(1)} waves`;

test("every bass sound has a measured depth", () => {
  assert.deepEqual(Object.keys(BASS_DEPTH).sort(), ["", ...KIT_CATALOG.bass.map((e) => e[0])].sort());
  for (const [name, d] of Object.entries(BASS_DEPTH)) assert.ok(d.length === 3 && [0, 1, 2].includes(d[0]) && Math.abs(d[1]) < 15 && Math.abs(d[2]) < 15, name);
});

test("no built-in song plays a bass note that's too low, in any section", () => {
  let notes = 0, lifted = 0;
  for (const [id, song] of songs) {
    for (const n of bassNotes([{ id, w: 1, song }], BASS_FROM_MIX)) {
      notes++;
      if (n.lift) lifted++;
      assert.ok(!tooLow(n), `${id} ${song.title}, ${song.tracks.bass.kit?.preset}: ${says(n)}`);
    }
  }
  assert.ok(notes > 10000 && lifted > notes / 10 && lifted < notes * 0.8, `${lifted} of ${notes} notes moved up`);
});

test("nor does any bass sound swapped into a song, a song with none, or a blend", () => {
  const some = songs.filter((_, i) => i % 40 === 0);
  for (const [id, song] of some) {
    for (const sound of [...KIT_SOUNDS.bass.map((s) => s[0]), "", BASS_SAMPLED]) for (const n of bassNotes([{ id, w: 1, song }], sound)) assert.ok(!tooLow(n), `${id} on ${sound || "the base sound"}: ${says(n)}`);
  }
  // Walking between beacons: one song's bass in another's key, at a tempo between them.
  for (let i = 0; i < 60; i++) {
    const active = [0.55, 0.45].map((w, k) => { const [id, song] = songs[(i * 11 + k * 137) % songs.length]; return { id, w, song }; });
    for (const sound of ["Coral Octave", "Sub Floor", "Fizz Felt", ""]) for (const n of bassNotes(active, sound)) assert.ok(!tooLow(n), `${active.map((a) => a.id)} on ${sound}: ${says(n)}`);
  }
});

test("a line moves up whole: its shape stays, only as far as it must, and recorded basses never move", () => {
  let moved = 0;
  for (const [id, song] of songs.filter((_, i) => i % 12 === 0)) {
    const active = [{ id, w: 1, song }], low = bassNotes(active, BASS_SAMPLED), high = bassNotes(active, "Coral Octave");
    assert.ok(low.every((n) => !n.lift && !n.trim));
    assert.equal(low.length, high.length);
    const by = {};
    high.forEach((n, i) => {
      assert.equal(n.notes[0], low[i].notes[0] + 12 * (n.lift || 0));
      assert.equal(n.trim || 0, n.lift ? bassDepth("Coral Octave")[n.lift] : 0);
      (by[n.where] ||= []).push([n, low[i]]);
    });
    for (const [where, line] of Object.entries(by)) {
      const ups = new Set(line.map(([n]) => n.lift || 0));
      assert.equal(ups.size, 1, `${id} ${where}: the line split`);
      if (ups.has(0)) continue;
      const chords = (song.sections?.[where]?.progression || song.progression).length, form = song.form.find((f) => f.section === where);
      // (A part that enters late, or a short section, may not play the note that's too low.)
      const bars = where === "loop" ? 16 : form.enter?.bass ? 0 : form.bars;
      if (bars >= Math.max(4, chords)) assert.ok(line.some(([n]) => tooLow({ ...n, hz: n.hz / 2 })), `${id} ${where}: one octave less would do`);
      moved++;
    }
  }
  assert.ok(moved > 10);
  assert.equal(noteLift(36, 1, 1), 0, "a long note may go deeper");
  assert.equal(noteLift(36, 1, 0.05), 1, "a short one may not");
  assert.equal(noteLift(28, 1, 9), 1, "nothing goes under the floor");
  assert.equal(foldIntoRange("bass", 28), 28);
});
