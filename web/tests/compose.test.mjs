// How the songs are written (src/compose.js): node --test web/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSong, chordTone, ROLES } from "../src/song.js";

const mod7 = (x) => ((x % 7) + 7) % 7;
const LEAD_OCTAVE = 3;
/** A lead pattern's notes in order: {bar, step, midi, d, g}. */
function tune(song, pattern, progression) {
  return pattern.flatMap((bar, b) => bar.flatMap((e, step) => (e ? [{ bar: b, step, midi: chordTone(song.key, progression[b % progression.length], e.d, LEAD_OCTAVE + e.o), d: e.d, g: e.g }] : [])));
}

test("leads: one high point, chord notes where it counts, no wild leaps, room to breathe", () => {
  for (let i = 0; i < 400; i++) {
    const s = generateSong(`tune:${i}`), t = s.tracks.lead;
    const verse = tune(s, t.pattern, s.progression), chorus = tune(s, t.patternB, s.sections.chorus.progression);
    for (const line of [verse, chorus]) {
      const top = Math.max(...line.map((n) => n.midi));
      assert.equal(line.filter((n) => n.midi === top).length, 1, `${s.title}: one highest note`);
      assert.ok(top <= 86, "never piercing");
      for (const n of line) {
        if (n.step === 0 || n.step === 8) assert.ok([0, 2, 4].includes(mod7(n.d)), `${s.title}: a chord note on beats 1 and 3`);
        assert.ok(n.step + n.g <= 16, "notes end with their bar");
      }
      line.slice(1).forEach((n, k) => assert.ok(Math.abs(n.midi - line[k].midi) <= 16, `${s.title}: ${line[k].midi} to ${n.midi}`));
      const last = line.at(-1);
      assert.ok([0, 2, 4].includes(mod7(last.d)) && last.g >= 4, `${s.title}: ends on a held chord note`);
    }
    assert.ok(t.pattern.some((b) => b.every((e) => !e)), "a verse leaves a bar free");
    assert.ok(Math.max(...chorus.map((n) => n.midi)) >= Math.max(...verse.map((n) => n.midi)) - 2, "the chorus sings at least as high");
  }
});
