// How the songs are written (src/compose.js): node --test web/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateSong, validateSong, chordTone, chordNotes, voicedChord } from "../src/song.js";
import { blend, foldIntoRange, Harmony, partOctave, stepEvents } from "../src/mixer.js";
import { KIT_FAMILIES } from "../src/kitsounds.js";
import { songPosition, secondsPerBar, totalBars } from "../src/form.js";

const mod7 = (x) => ((x % 7) + 7) % 7;
/** A lead pattern's notes in order: {bar, step, midi, d, g}. */
function tune(song, pattern, progression) {
  return pattern.flatMap((bar, b) => bar.flatMap((e, step) => (e ? [{ bar: b, step, midi: chordTone(song.key, progression[b % progression.length], e.d, partOctave(song, "lead") + e.o), d: e.d, g: e.g }] : [])));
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

test("chords lead smoothly: the same notes as the chord, close to the chord before", () => {
  let stacked = 0, led = 0;
  for (let i = 0; i < 200; i++) {
    const s = generateSong(`chords:${i}`);
    for (const p of [s.progression, s.sections.chorus.progression, s.sections.bridge.progression]) for (const size of [3, 4]) {
      for (let k = 0; k < p.length; k++) {
        const plain = chordNotes(s.key, p[k], 3, size), v = voicedChord(s.key, p, k, 3, size);
        assert.deepEqual(v.map((n) => n % 12).sort(), plain.map((n) => n % 12).sort(), "the chord's own notes");
        assert.ok(v.every((n, j) => j === 0 || n > v[j - 1]) && v[0] >= 48 && v.at(-1) <= 80, `in the middle register: ${v}`);
        assert.deepEqual(voicedChord(s.key, p, k + p.length, 3, size), v, "every time round is the same");
        if (!k) continue;
        const before = chordNotes(s.key, p[k - 1], 3, size), vb = voicedChord(s.key, p, k - 1, 3, size);
        plain.forEach((n, j) => { stacked += Math.abs(n - before[j]); led += Math.abs(v[j] - vb[j]); });
      }
    }
  }
  assert.ok(led < stacked / 3, `notes move ${led} semitones in all, stacked from the root ${stacked}`);
});

test("bass: with the kick in songs and grooves, between its beats in journeys, one note at a time", () => {
  const on = {}, all = {};
  for (let i = 0; i < 400; i++) {
    const s = generateSong(`bass:${i}`), t = s.tracks.bass;
    for (const [pattern, kick] of [[t.pattern, s.tracks.drums.pattern.kick], [t.patternB, s.tracks.drums.patternB.kick]]) {
      assert.equal(pattern.length, 4);
      for (const bar of pattern) {
        let until = 0;
        bar.forEach((e, step) => {
          if (!e) return;
          assert.ok(step >= until && step + e.g <= 16, "notes don't overlap");
          until = step + e.g;
          all[s.family] = (all[s.family] || 0) + 1;
          if (kick[step] >= 0.5) on[s.family] = (on[s.family] || 0) + 1;
        });
        if (s.family !== "journey") assert.equal(bar[0].d, 0, "the root on beat 1");
      }
    }
  }
  assert.ok(on.groove / all.groove > 0.7, `grooves: ${on.groove} of ${all.groove} with the kick`);
  assert.ok(on.song / all.song > 0.45, `songs: ${on.song} of ${all.song} with the kick`);
  assert.equal(on.journey || 0, 0, "journeys leave the kick's beats to it");
});

test("bass: a two-bar riff with more than roots, in a range small speakers can play", () => {
  const n = {}, roots = {}, plain = {}, riffs = {}, lines = {};
  for (let i = 0; i < 600; i++) {
    const s = generateSong(`riff:${i}`), t = s.tracks.bass, fam = s.family;
    for (const [pattern, prog] of [[t.pattern, s.progression], [t.patternB, s.sections.chorus.progression]]) {
      const shape = pattern.map((b) => b.map((e) => (e ? `${e.d}:${e.g}` : "-")).join());
      lines[fam] = (lines[fam] || 0) + 1;
      if (shape[0] === shape[1] && shape[1] === shape[2]) plain[fam] = (plain[fam] || 0) + 1;
      (riffs[fam] ||= new Set()).add(shape[0] + shape[1]);
      pattern.forEach((bar, b) => bar.forEach((e) => {
        if (!e) return;
        const m = chordTone(s.key, prog[b % prog.length], e.d, 2 + e.o);
        assert.ok(m >= 33 && m <= 55, `${s.title}: ${m}`);
        assert.equal(foldIntoRange("bass", m), m, "heard at the octave it's written");
        n[fam] = (n[fam] || 0) + 1;
        if (mod7(e.d) === 0) roots[fam] = (roots[fam] || 0) + 1;
      }));
    }
    if (fam === "journey") assert.ok(t.pattern.slice(0, 3).flat().some((e) => e && e.d !== 0), "a sequence has a note that moves");
  }
  for (const fam of ["song", "groove"]) {
    assert.equal(plain[fam] || 0, 0, `${fam}: never one bar three times`);
    const share = roots[fam] / n[fam];
    assert.ok(share > 0.6 && share < 0.8, `${fam}: ${share.toFixed(2)} roots`);
    assert.ok(riffs[fam].size > lines[fam] * 0.9, `${fam}: ${riffs[fam].size} riffs in ${lines[fam]} lines`);
  }
});

test("bass sounds lean towards the lines they suit, and every family is still used", () => {
  const pace = {};
  for (let i = 0; i < 1500; i++) {
    const s = generateSong(`suit:${i}`), t = s.tracks.bass;
    if (!t.level) continue;
    const fam = KIT_FAMILIES.bass.find((f) => f.sounds.some(([name]) => name === t.kit.preset)).family;
    (pace[fam] ||= []).push([...t.pattern, ...t.patternB].flat().filter(Boolean).length / 8);
  }
  const mean = (fams) => { const a = fams.flatMap((f) => pace[f]); return a.reduce((x, y) => x + y, 0) / a.length; };
  for (const f of KIT_FAMILIES.bass) assert.ok(pace[f.family]?.length > 20, `${f.family}: ${pace[f.family]?.length || 0} songs`);
  const quick = mean(["Pluck", "Rubber", "Octave", "Engine", "Reed"]), slow = mean(["Sub", "Felt", "Warmth", "Tar"]), sparse = mean(["Dub", "Breath", "Swell"]);
  // (Swell suits energetic songs, so its lines aren't as sparse as Dub's and Breath's.)
  assert.ok(quick > slow + 1 && quick > sparse + 1 && mean(["Dub", "Breath"]) < slow + 0.5, `notes a bar: ${quick.toFixed(1)}, ${slow.toFixed(1)}, ${sparse.toFixed(1)}`);
});

test("lead and pluck leave each other room", () => {
  let both = 0;
  for (let i = 0; i < 600; i++) {
    const s = generateSong(`room:${i}`), { lead, pluck } = s.tracks;
    if (!lead.level || !pluck.level) continue;
    both++;
    for (const k of ["pattern", "patternB"]) lead[k].forEach((bar, b) => bar.forEach((e, step) => {
      if (e && s.family !== "journey") assert.equal(pluck[k][b][step], null, `${s.title}: both start on bar ${b} step ${step}`);
    }));
    const loud = (bars) => bars.flat().filter(Boolean).reduce((a, e, _, all) => a + e.v / all.length, 0);
    const sung = pluck.pattern.filter((_, b) => lead.pattern[b].some(Boolean)), free = pluck.pattern.filter((_, b) => !lead.pattern[b].some(Boolean));
    if (sung.flat().some(Boolean) && free.flat().some(Boolean)) assert.ok(loud(sung) < loud(free), "the pluck answers in the gaps");
  }
  assert.ok(both > 100);
});

test("contrast: full choruses and one real drop in every song, grooves and journeys open thin, and some of the others open fuller", () => {
  let fuller = 0, able = 0;
  for (let i = 0; i < 400; i++) {
    const s = generateSong(`contrast:${i}`);
    assert.deepEqual(validateSong(s), []);
    const palette = Object.keys(s.tracks).filter((r) => s.tracks[r].level > 0);
    // Parts playing in each bar, from the form as the player reads it.
    const bars = [];
    for (let b = 0, t = 0; b < totalBars(s) * 2 && bars.length < totalBars(s); b++, t += secondsPerBar(s)) {
      const pos = songPosition(s, t + secondsPerBar(s) / 2);
      if (bars.length || pos.bar === 0) bars.push({ n: palette.filter((r) => pos.layers[r] > 0).length, type: pos.type, pos });
    }
    // Thin: one part, and a second joins. Fuller: three or more from the first bar, with at most two gone in the next section.
    const opening = palette.filter((r) => s.form[0].layers[r] > 0), added = opening.filter((r) => s.form[1].layers[r] > 0);
    const mayFill = s.family === "song" || s.family === "ambient";
    if (mayFill) able++;
    if (bars[0].n > 1) {
      fuller++;
      assert.ok(mayFill, `${s.title}: a ${s.family} always opens with one part`);
      assert.ok(bars[0].n >= 3 && bars[0].n === opening.length, "everything in a fuller opening starts at once");
      assert.ok(added.length >= opening.length - 2, "a fuller opening leads into the next section");
      if (s.form[1].section === "verse") for (const r of added) assert.equal(s.form[1].enter?.[r], undefined, `${r} plays on into the verse`);
    } else assert.equal(opening.length, 2, "one part opens and a second joins");
    const inside = bars.slice(s.form[0].bars, bars.length - s.form.at(-1).bars);
    const thin = inside.filter((b) => ["break", "bridge"].includes(b.type) && b.n === 1).length;
    assert.ok(thin >= 2 && thin <= 16, `${s.title}: ${thin} bars alone in the middle`);
    assert.ok(inside.every((b) => b.n >= 1), "never silent");
    const last = inside.filter((b) => b.type === "chorus").at(-1);
    if (last) assert.equal(last.n, palette.length, "everything in the last chorus");
    for (const b of inside) if (b.type === "break") assert.ok(b.pos.pad < 0.5, "a quiet pad under the drop");
  }
  assert.ok(fuller / able > 0.25 && fuller / able < 0.45, `${fuller} of ${able} open fuller`);
});

test("octaves: new songs write lead and pluck where they sound, and older stored songs still sound the same", () => {
  const play = (song) => {
    const active = [{ id: "x", w: 1, song }], mix = blend(active), h = new Harmony(), out = [];
    for (let bar = 0; bar < 4; bar++) { h.update(active, bar); for (let s = 0; s < 16; s++) out.push(...stepEvents(active, mix, h, bar, s)); }
    return out;
  };
  for (let i = 0; i < 50; i++) {
    const now = generateSong(`octave:${i}`), old = structuredClone(now);
    assert.equal(now.realOctaves, true);
    delete old.realOctaves;
    for (const role of ["lead", "pluck"]) for (const k of ["pattern", "patternB"]) old.tracks[role][k] = old.tracks[role][k].map((b) => b.map((e) => e && { ...e, o: e.o + 1 }));
    assert.deepEqual(play(old), play(now));
  }
});

test("between beacons a part plays one song's phrase at a time, and parts written together stay together", () => {
  let same = 0, phrases = 0, most = 0;
  for (let i = 0; i < 40; i++) {
    const active = [0.6, 0.4].map((w, k) => ({ id: `s${k}`, w, song: generateSong(`blend:${i}:${k}`) })), mix = blend(active), h = new Harmony();
    // The most two parts can agree is the overlap of their shares, which differ because each song has its own levels.
    const share = (role, id) => mix.roles[role].sources.find((x) => x.id === id)?.share ?? 0, overlap = active.reduce((a, { id }) => a + Math.min(share("drums", id), share("bass", id)), 0);
    for (let phrase = 0; phrase < 8; phrase++) {
      const from = {};
      for (let bar = phrase * 4; bar < phrase * 4 + 4; bar++) {
        h.update(active, bar);
        for (let s = 0; s < 16; s++) for (const e of stepEvents(active, mix, h, bar, s)) (from[e.role === "drums" ? e.voice : e.role] ||= new Set()).add(e.id);
      }
      for (const [part, ids] of Object.entries(from)) assert.equal(ids.size, 1, `${part} mixes songs inside a phrase`);
      if (from.kick && from.bass) { phrases++; most += overlap; if ([...from.kick][0] === [...from.bass][0]) same++; }
    }
  }
  assert.ok(same > most - 0.05 * phrases, `bass and kick from one song in ${same} of ${phrases} phrases, shares allow ${most.toFixed(0)}`);
});

test("only grooves swing: every part's off-beat 16ths are late together, and never past their own end", () => {
  let grooves = 0;
  for (let i = 0; i < 200; i++) {
    const song = generateSong(`swing:${i}`), straight = { ...song, swing: 0 };
    if (song.family !== "groove") { assert.equal(song.swing, undefined); continue; }
    grooves++;
    assert.ok(song.swing >= 0.08 && song.swing <= 0.16, `swing ${song.swing}`);
    assert.deepEqual(validateSong(song), []);
    const play = (songs) => { const a = songs.map((x, k) => ({ id: `s${k}`, w: 1 / songs.length, song: x })), h = new Harmony(), out = []; for (let bar = 0; bar < 4; bar++) { h.update(a, bar); for (let s = 0; s < 16; s++) out.push(...stepEvents(a, blend(a), h, bar, s).map((e) => ({ ...e, step: s }))); } return out; };
    const notes = play([song]), half = play([song, straight]);
    for (const e of notes) { assert.equal(e.late || 0, e.step % 2 ? song.swing : 0); assert.ok(e.gate * 0.95 - (e.late || 0) > 0.2, `${e.role} note too short`); }
    for (const e of half) assert.ok(Math.abs((e.late || 0) - (e.step % 2 ? song.swing / 2 : 0)) < 1e-9, "halfway to a straight song, half the swing");
    assert.deepEqual(notes.map(({ late, ...e }) => e), play([straight]), "swing moves notes and changes nothing else");
  }
  assert.ok(grooves > 20);
});
