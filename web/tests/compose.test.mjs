// How the songs are written (src/compose.js): node --test web/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateSong, validateSong, chordTone, chordNotes, voicedChord } from "../src/song.js";
import { blend, foldIntoRange, Harmony, partOctave, phraseBars, pickSource, stepEvents } from "../src/mixer.js";
import { KIT_FAMILIES } from "../src/kitsounds.js";
import { songPosition, secondsPerBar, totalBars } from "../src/form.js";
import { holds } from "../src/soundsets.js";

const mod7 = (x) => ((x % 7) + 7) % 7;
/** A lead pattern's notes in order: {bar, step, midi, d, g}. */
function tune(song, pattern, progression) {
  return pattern.flatMap((bar, b) => bar.flatMap((e, step) => (e ? [{ bar: b, step, midi: chordTone(song.key, progression[b % progression.length], e.d, partOctave(song, "lead") + e.o), d: e.d, g: e.g }] : [])));
}

test("leads: one high point, chord notes where it counts, no wild leaps, room to breathe", () => {
  for (let i = 0; i < 400; i++) {
    const s = generateSong(`tune:${i}`), t = s.tracks.lead;
    const verse = tune(s, t.pattern, t.free ? [0] : s.progression), chorus = t.free ? verse : tune(s, t.patternB, s.sections.chorus.progression); // (a free part counts from the home note)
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
      assert.ok(pattern.length === 8 || (s.family === "ambient" && pattern.length === 4));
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
  // Most notes, but not nearly all of them: some move beside the kick (src/lowend.js offTheKick).
  assert.ok(on.groove / all.groove > 0.55 && on.groove / all.groove < 0.7, `grooves: ${on.groove} of ${all.groove} with the kick`);
  assert.ok(on.song / all.song > 0.4 && on.song / all.song < 0.6, `songs: ${on.song} of ${all.song} with the kick`);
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
    assert.ok((plain[fam] || 0) < 0.01 * lines[fam], `${fam}: one bar three times in ${plain[fam]} of ${lines[fam]} lines`);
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
    if (!lead.level || !pluck.level || s.family === "ambient") continue; // (ambient loops meet as they fall)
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
    // The lineup as planned, then with its section changes.
    const s = generateSong(`contrast:${i}`, { changes: false }), smooth = generateSong(`contrast:${i}`);
    assert.deepEqual([validateSong(s), validateSong(smooth)], [[], []]);
    const palette = Object.keys(s.tracks).filter((r) => s.tracks[r].level > 0);
    // Parts playing in each bar, from the form as the player reads it.
    const barsOf = (s) => {
      const bars = [];
      for (let b = 0, t = 0; b < totalBars(s) * 2 && bars.length < totalBars(s); b++, t += secondsPerBar(s)) {
        const pos = songPosition(s, t + secondsPerBar(s) / 2);
        if (bars.length || pos.bar === 0) bars.push({ n: palette.filter((r) => pos.layers[r] > 0).length, type: pos.type, pos });
      }
      return bars;
    };
    const bars = barsOf(s), changed = barsOf(smooth), middle = changed.slice(s.form[0].bars, bars.length - s.form.at(-1).bars);
    // (An ambient piece's tune may play in its opening too: src/sparse.js.)
    const tune = s.family === "ambient" ? 1 : 0;
    assert.ok(changed[0].n >= bars[0].n && changed[0].n <= bars[0].n + tune, `${s.title}: it opens as planned`);
    assert.ok(changed.slice(0, s.form[0].bars >> 1).every((b, k) => b.n <= Math.max(bars[k].n, 2) + tune || bars[0].n > 1), `${s.title}: a thin opening stays thin`);
    const drop = middle.filter((b) => ["break", "bridge"].includes(b.type) && b.n === 1 && b.pos.pad < 0.5).length;
    assert.ok(drop >= 2 && drop <= 16 && middle.every((b) => b.n >= 1), `${s.title}: still one real drop, and never silent (${drop} bars alone)`);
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
    } else {
      // Where neither has any harmony and no pad plays, a part that does joins too.
      const bare = opening.length === 3 && opening.filter((r) => ["lead", "drums"].includes(r)).length === 2 && !s.form[0].pad;
      assert.ok(opening.length === 2 || bare, "one part opens and a second joins");
    }
    const inside = bars.slice(s.form[0].bars, bars.length - s.form.at(-1).bars);
    const thin = inside.filter((b) => ["break", "bridge"].includes(b.type) && b.n === 1).length;
    assert.ok(thin >= 2 && thin <= 16, `${s.title}: ${thin} bars alone in the middle`);
    assert.ok(inside.every((b) => b.n >= 1), "never silent");
    const last = inside.filter((b) => b.type === "chorus").at(-1);
    // A texture that sounds like a pad rests while the pad plays.
    const resting = holds("texture", s.tracks.texture.kit.preset) && last?.pos.pad > 0 && palette.includes("texture") ? 1 : 0;
    if (last) assert.equal(last.n, palette.length - resting, "everything in the last chorus");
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
    for (const role of ["lead", "pluck"]) for (const k of ["pattern", "patternB"]) if (old.tracks[role][k]) old.tracks[role][k] = old.tracks[role][k].map((b) => b.map((e) => e && { ...e, o: e.o + 1 }));
    assert.deepEqual(play(old), play(now));
  }
});

test("tunes are eight bars: a question and its answer, or a build", () => {
  const layouts = {}, sames = [];
  for (let i = 0; i < 600; i++) {
    const s = generateSong(`eight:${i}`), t = s.tracks.lead;
    if (s.family === "ambient") continue;
    for (const [k, prog] of [["pattern", s.progression], ["patternB", s.sections.chorus.progression]]) {
      const bars = t[k];
      assert.equal(bars.length, 8);
      const has = (b) => bars[b].some(Boolean), notes = (b) => JSON.stringify(bars[b].map((e) => e && [e.d, e.o, e.v, e.g])), same = (a, b) => notes(a) === notes(b); // (which of them bend may differ)
      const rhythm = (b) => bars[b].map((e) => (e ? "x" : "-")).join("");
      const answers = [0, 1].every((b) => rhythm(b) === rhythm(b + 4)) && [0, 1].some(has); // (a leap up to the high point may start from the last note of the second)
      layouts[`${s.family} ${answers ? "answer" : "build"}`] = (layouts[`${s.family} ${answers ? "answer" : "build"}`] || 0) + 1;
      // The home note when the chord has it, otherwise the chord's root.
      const chord = prog[7 % prog.length], deg = typeof chord === "object" ? chord.d : chord, last = bars[7].findLast(Boolean), home = [0, 2, 4].includes(mod7(-deg));
      assert.equal(mod7(deg + last.d), home ? 0 : mod7(deg), `${s.title}: a firm ending`);
      if (answers) {
        const open = bars[3].findLast(Boolean);
        assert.notEqual(mod7(open.d), 0, "the question ends open");
      }
      const sung = [0, 1, 2, 3, 4, 5, 6, 7].filter(has);
      sames.push(sung.filter((b) => [...Array(b).keys()].some((a) => same(a, b))).length / sung.length);
      const { lead, pluck, bass } = s.tracks;
      if (lead.level > 0) assert.equal(bass[k].length, 8, "the bass follows the whole tune");
      if (lead.level > 0 && pluck.level > 0) assert.equal(pluck[k].length, 8, "and so does the pluck");
    }
  }
  assert.ok(layouts["song answer"] > 50 && layouts["song build"] > 50 && layouts["groove answer"] > 50 && layouts["groove build"] > 50 && !layouts["journey build"], JSON.stringify(layouts));
  const mean = sames.reduce((a, b) => a + b, 0) / sames.length;
  assert.ok(mean > 0.1 && mean < 0.5, `${mean.toFixed(2)} of a tune's bars repeat an earlier one exactly`);
});

/** A tune's notes as scale steps from the tonic: {x, at (16ths from its start), g}. */
const steps = (bars, prog) => bars.flatMap((bar, b) => bar.flatMap((e, s) => (e ? [{ x: (prog[b % prog.length]?.d ?? prog[b % prog.length]) + e.d, at: b * 16 + s, g: e.g }] : [])));

test("tunes: one surprise each, jumps turn back, and some tunes repeat a note or hold long ones", () => {
  const kinds = { moving: 0, repeated: 0, held: 0 }, surprises = [0, 0, 0, 0], seen = { leap: 0, run: 0, strike: 0 };
  let tunes = 0, jumps = 0, turned = 0;
  for (let i = 0; i < 1000; i++) {
    const s = generateSong(`rule:${i}`), t = s.tracks.lead;
    if (s.family === "ambient") continue;
    for (const n of [steps(t.pattern, s.progression), steps(t.patternB, s.sections.chorus.progression)]) {
      tunes++;
      const top = Math.max(...n.map((e) => e.x)), middle = top - 4;
      let leap = 0, run = 0, strike = 0, same = 0, jump = 0;
      assert.ok(n.every((e) => e.x >= top - 8), `${s.title}: a tune fits in a ninth`);
      for (let k = 1; k < n.length; k++) {
        const by = n[k].x - n[k - 1].x, gaps = k > 2 ? [0, 1, 2].map((q) => n[k - q].at - n[k - q - 1].at) : [], last = new Set(n.slice(Math.max(0, k - 3), k + 1).map((e) => e.x)).size;
        if (Math.abs(by) >= 6) leap = 1;
        if (gaps.length && gaps.every((g) => g === 1) && last > 2) run = 1;
        if (gaps.length && gaps.every((g) => g <= 2) && last === 1) strike = 1;
        if (!by) { same++; continue; }
        if (jump) { jumps++; if (by * jump < 0) turned++; }
        jump = Math.abs(by) >= 3 && Math.abs(n[k].x - middle) >= 2 && (n[k].x - middle) * by > 0 ? by : 0;
      }
      const kind = same / (n.length - 1) > 0.35 ? "repeated" : n.reduce((a, e) => a + e.g, 0) / n.length >= 6 ? "held" : "moving";
      kinds[kind]++;
      surprises[leap + run + (kind === "repeated" ? 0 : strike)]++;
      seen.leap += leap; seen.run += run; seen.strike += strike;
    }
  }
  assert.ok(turned / jumps > 0.98, `${turned} of ${jumps} jumps turn back`);
  assert.ok(surprises[1] / tunes > 0.93, `surprises in a tune, none, one, two, three: ${surprises}`);
  for (const k in seen) assert.ok(seen[k] / tunes > 0.15, `${k} in ${seen[k]} of ${tunes} tunes`);
  assert.ok(kinds.repeated / tunes > 0.06 && kinds.held / tunes > 0.06 && kinds.moving / tunes > 0.6, JSON.stringify(kinds));
});

test("the last chorus isn't a copy: most of the tune stays, some of it is new, and only the last chorus plays it", () => {
  let n = 0, kept = 0, sung = 0, endings = 0;
  for (let i = 0; i < 400; i++) {
    const s = generateSong(`last:${i}`), { lead, pluck } = s.tracks, prog = s.sections.chorus.progression;
    if (s.family === "ambient" || !(lead.level > 0)) { assert.equal(lead.patternLast, undefined); continue; }
    n++;
    const a = steps(lead.patternB, prog), b = steps(lead.patternLast, prog), top = Math.max(...a.map((e) => e.x)), had = new Set(a.map((e) => `${e.at}:${e.x}`));
    const same = b.filter((e) => had.has(`${e.at}:${e.x}`)).length;
    assert.notDeepEqual(b, a, s.title);
    assert.ok(b.every((e) => e.x <= top && e.x >= top - 8), `${s.title}: within the chorus's range`);
    assert.ok(b.every((e, k) => !k || e.at >= b[k - 1].at + b[k - 1].g), "notes don't overlap");
    for (const e of b) if (e.at % 8 === 0) assert.ok([0, 2, 4].includes(mod7(lead.patternLast[e.at >> 4][e.at % 16].d)), "chord notes on beats 1 and 3");
    assert.equal(mod7(b.at(-1).x), mod7(a.at(-1).x), "it still comes home");
    kept += same; sung += a.length;
    if (JSON.stringify(lead.patternLast[7]) !== JSON.stringify(lead.patternB[7])) endings++;
    if (pluck.level > 0 && s.family !== "journey") lead.patternLast.forEach((bar, k) => bar.forEach((e, q) => { if (e) assert.equal(pluck.patternLast[k][q], null, "the pluck keeps out of its way"); }));
    // The player: the last chorus has the new notes, the others the usual ones.
    const spb = secondsPerBar(s), L = totalBars(s), choruses = {};
    for (let bar = 0; bar < L; bar++) {
      const pos = songPosition(s, (bar + 0.5) * spb), act = [{ id: "x", w: 1, song: s, pos }], h = new Harmony(), m = blend(act);
      if (pos.type !== "chorus" || pos.barInSection > 7) continue;
      h.update(act, bar); h.pos = pos;
      for (let q = 0; q < 16; q++) for (const e of stepEvents(act, m, h, bar, q)) if (e.role === "lead") (choruses[pos.repeat] ||= []).push(`${pos.barInSection}:${q}:${e.notes[0]}`);
    }
    const all = Object.keys(choruses).map(Number), heard = (k) => choruses[k].sort().join();
    if (all.length > 1) { assert.notEqual(heard(Math.max(...all)), heard(Math.min(...all))); }
  }
  assert.ok(n > 100 && kept / sung > 0.7, `${(kept / sung).toFixed(2)} of the chorus's notes stay`);
  assert.ok(endings / n > 0.4 && endings / n < 0.95, `${endings} of ${n} have a new ending`);
});

test("journeys: the bass and the arpeggio change a note or two at a time, and come back round", () => {
  let n = 0, bass = 0, plucks = 0;
  const every = new Set();
  for (let i = 0; n < 60; i++) {
    const s = generateSong(`evolve:${i}`);
    if (s.family !== "journey") { for (const t of Object.values(s.tracks)) assert.equal(t.evolve, undefined); continue; }
    n++;
    if (s.tracks.bass.evolve && s.tracks.pluck.evolve) assert.notEqual(s.tracks.bass.evolve.bars, s.tracks.pluck.evolve.bars, "they don't turn together");
    for (const role of ["bass", "pluck"]) {
      const t = s.tracks[role], e = t.evolve;
      if (!e || !(t.level > 0)) continue;
      if (role === "bass") bass++; else plucks++;
      every.add(e.bars);
      const spb = secondsPerBar(s), L = totalBars(s), h = new Harmony();
      // The app's loop: each stretch of e.bars against the one before it.
      const heard = (bar) => { const a = [{ id: "x", w: 1, song: s }], m = blend(a); h.update(a, bar); return Array.from({ length: 16 }, (_, q) => stepEvents(a, m, h, bar, q).find((x) => x.role === role)?.notes[0] ?? null); };
      const stretch = (k) => { const out = []; for (let b = 0; b < e.bars; b++) out.push(heard(k * e.bars + b)); return out; };
      const cycle = e.sets.length + 1, all = Array.from({ length: cycle + 1 }, (_, k) => stretch(k));
      assert.deepEqual(all[cycle].map((b) => b.map((x) => x !== null)), all[0].map((b) => b.map((x) => x !== null)), "the rhythm stays");
      assert.deepEqual(all[cycle], all[0], "back where it started");
      for (let k = 1; k <= cycle; k++) {
        const places = new Set();
        all[k].forEach((bar, b) => bar.forEach((x, q) => { if (x !== all[k - 1][b][q]) places.add((b % 2) * 16 + q); }));
        assert.ok(places.size >= 1 && places.size <= 2, `${s.title} ${role}: ${places.size} notes of the two-bar sequence change`);
      }
      // The website: the same changes, counted from the song's start.
      for (let bar = 0; bar < L; bar++) {
        const pos = songPosition(s, (bar + 0.5) * spb), act = [{ id: "x", w: 1, song: s, pos }], m = blend(act), set = e.sets[Math.floor(pos.bar / e.bars) % cycle - 1] || [];
        if (role !== "pluck" || pos.type === "outro" || !(m.roles.pluck.gain > 0.001) || pos.solo) continue; // (it rests while the bass slides alone)
        h.update(act, bar); h.pos = pos;
        const pat = pos.material === "B" ? t.patternB : t.pattern, b = pos.barInSection % pat.length;
        for (const [at, d] of set) if (at >> 4 === b % 2 && pat[b][at % 16]) {
          const want = chordTone(s.key, h.chordDegree(bar), d, 0), got = stepEvents(act, m, h, bar, at % 16).find((x) => x.role === "pluck").notes[0];
          assert.equal((got - want) % 12, 0, `${s.title}: bar ${pos.bar} of the song`);
        }
      }
    }
  }
  assert.ok(bass > 50 && plucks > 20 && every.size === 2, `${bass} basses, ${plucks} plucks`);
});

test("ambient: loops of different lengths with silences, always on the chord, that line up differently each time", () => {
  let n = 0, sung = 0;
  for (let i = 0; n < 60; i++) {
    const s = generateSong(`loops:${i}`);
    if (s.family !== "ambient") { for (const t of Object.values(s.tracks)) assert.equal(t.free, undefined); continue; }
    n++;
    const free = ["lead", "pluck", "texture"], lengths = free.map((x) => s.tracks[x].pattern.length);
    assert.ok(free.every((x) => s.tracks[x].free) && new Set(lengths).size === 3 && lengths.every((x) => x % 2 && x > 4), `${s.title}: ${lengths}`);
    for (const x of free) { const rests = s.tracks[x].pattern.filter((b) => !b.some(Boolean)).length / s.tracks[x].pattern.length; assert.ok(rests >= (x === "texture" ? 0.2 : 0.4) && rests <= 0.8, `${x} rests ${rests}`); }
    assert.deepEqual(validateSong(s), []);
    const spb = secondsPerBar(s), L = totalBars(s), together = new Set();
    for (const web of [true, false]) {
      const h = new Harmony();
      for (let bar = 0; bar < L; bar++) {
        const pos = web ? songPosition(s, (bar + 0.5) * spb) : undefined, act = [{ id: "x", w: 1, song: s, ...(web ? { pos } : {}) }], m = blend(act), at = web ? pos.bar : bar;
        h.update(act, bar);
        if (web) h.pos = pos;
        const c = h.chordDegree(bar), chord = new Set([0, 2, 4].map((d) => chordTone(s.key, c, d) % 12));
        for (let q = 0; q < 16; q++) for (const e of stepEvents(act, m, h, bar, q)) {
          if (!free.includes(e.role)) continue;
          assert.ok(s.tracks[e.role].pattern[at % s.tracks[e.role].pattern.length][q], `${s.title}: ${e.role} keeps to its loop in every section`);
          assert.ok(chord.has(e.notes[0] % 12), `${s.title}: ${e.role} plays a note of the chord`);
          if (e.role === "lead") { sung++; assert.ok(e.notes[0] >= 57 && e.notes[0] <= 84, `${e.notes[0]}`); }
        }
        together.add(lengths.map((x) => at % x).join());
      }
    }
    assert.ok(together.size > 0.9 * L, `${s.title}: ${together.size} of ${L} bars meet in their own way`);
  }
  assert.ok(sung > 200);
});

test("the bass answers a longer tune: it moves where the tune rests, and changes in the second half", () => {
  let fills = 0, rests = 0, busy = 0, sings = 0, changed = 0, n = 0;
  for (let i = 0; i < 600; i++) {
    const s = generateSong(`reply:${i}`), { lead, bass } = s.tracks;
    if (!(lead.level > 0) || !["song", "groove"].includes(s.family)) continue;
    n++;
    const shape = (b) => bass.pattern[b].map((e) => (e ? `${e.d}` : "-")).join();
    if ([0, 1, 2, 3].some((b) => shape(b) !== shape(b + 4))) changed++;
    bass.pattern.forEach((bar, b) => {
      const late = bar.slice(12).filter(Boolean).length;
      if (lead.pattern[b].slice(8).some(Boolean)) { sings++; busy += late; } else { rests++; fills += late; }
    });
  }
  assert.ok(fills / rests > 1.3 * (busy / sings), `${(fills / rests).toFixed(2)} late notes where the tune rests, ${(busy / sings).toFixed(2)} where it sings`);
  assert.ok(changed > 0.9 * n, `${changed} of ${n} lines change`);
});

test("songs stored before tunes grew longer play exactly the notes they did", () => {
  const { songs } = JSON.parse(readFileSync(new URL("../../tests/fixtures/stored_songs.json", import.meta.url)));
  assert.ok(songs.length >= 5);
  for (const { id, song, form, loop } of songs) {
    assert.deepEqual(validateSong(song), []);
    const spb = secondsPerBar(song), h = new Harmony(), notes = [];
    let t0 = 0, hash = 0x811c9dc5, count = 0;
    while (songPosition(song, t0 * spb + spb / 2).bar) t0++;
    for (let bar = 0; bar < totalBars(song); bar++) {
      const pos = songPosition(song, (t0 + bar) * spb + spb / 2), a = [{ id, w: 1, song, pos }], m = blend(a);
      h.update(a, bar);
      h.pos = pos;
      for (let s = 0; s < 16; s++) for (const e of stepEvents(a, m, h, bar, s)) {
        count++;
        for (const c of JSON.stringify([bar, s, e.role, e.voice || "", e.notes, e.vel, e.gate])) hash = Math.imul(hash ^ c.charCodeAt(0), 0x01000193) >>> 0;
      }
    }
    assert.deepEqual({ count, hash }, form, `${song.title}: the whole song`);
    const a = [{ id, w: 1, song }], m = blend(a), g = new Harmony();
    for (let bar = 0; bar < 8; bar++) { g.update(a, bar); for (let s = 0; s < 16; s++) for (const e of stepEvents(a, m, g, bar, s)) notes.push([bar, s, e.role, e.voice || "", e.notes, e.vel, e.gate]); }
    assert.deepEqual(notes, loop, `${song.title}: the app's loop`);
  }
});

/** Which song each part plays, bar by bar, for two songs as the shares move; `web` puts each song on its own clock. */
function turns(songs, bars, web, shares = () => [0.6, 0.4]) {
  const h = new Harmony(), out = [], bpm = songs[0].bpm;
  for (let bar = 0; bar < bars; bar++) {
    const w = shares(bar), t = (bar + 0.5) * (240 / bpm);
    const active = songs.map((song, k) => ({ id: `s${k}`, w: w[k], song, ...(web ? { pos: songPosition(song, t) } : {}) })), mix = blend(active);
    h.update(active, bar);
    if (web) h.pos = active.find((a) => a.id === h.id).pos;
    const from = {};
    for (let s = 0; s < 16; s++) for (const e of stepEvents(active, mix, h, bar, s)) (from[e.role === "drums" ? e.voice : e.role] ||= new Set()).add(e.id);
    out.push({ from, active, mix, parts: structuredClone(h.parts) });
  }
  return out;
}

test("between beacons a tune is never cut in half: a part changes song only when its phrase or section ends", () => {
  let changes = 0, same = 0, both = 0, most = 0;
  for (let i = 0; i < 40; i++) {
    const songs = [0, 1].map((k) => ({ ...generateSong(`blend:${i}:${k}`), bpm: 120 }));
    for (const web of [false, true]) {
      // Standing still, then walking from one to the other and back.
      for (const shares of [undefined, (bar) => { const x = 0.5 + 0.3 * Math.sin(bar / 7); return [x, 1 - x]; }]) {
        const bars = turns(songs, 64, web, shares);
        const was = {};
        bars.forEach(({ from, active, mix, parts }, bar) => {
          for (const [part, ids] of Object.entries(from)) assert.deepEqual([...ids], [parts[part].id], `${part} plays one song in a bar`);
          for (const [part, turn] of Object.entries(parts)) {
            const id = turn?.id, role = part in active[0].song.tracks ? part : "drums";
            if (!id || !(mix.roles[role].gain > 0.001)) { delete was[part]; continue; }
            if (was[part] && was[part] !== id) {
              changes++;
              const k = active.findIndex((a) => a.id === was[part]), share = mix.roles[role].sources[k].share, own = active[k].song.tracks[part]?.free, n = own ? active[k].song.tracks[part].pattern.length : phraseBars(active[k].song);
              const at = !web ? bar : own ? active[k].pos.bar : active[k].pos.barInSection; // (an ambient loop runs on through the sections)
              assert.ok(share < 0.1 || at % n === 0, `${part} left ${active[k].song.title} at bar ${at} of its section, share ${share.toFixed(2)}`);
            }
            was[part] = id;
          }
          if (!web && !shares && from.kick && from.bass && bar % 8 === 0) {
            both++;
            const share = (role, id) => mix.roles[role].sources.find((x) => x.id === id).share;
            most += active.reduce((a, { id }) => a + Math.min(share("drums", id), share("bass", id)), 0); // the most the two can agree
            if ([...from.kick][0] === [...from.bass][0]) same++;
          }
        });
      }
    }
  }
  assert.ok(changes > 300, `${changes} changes`);
  assert.ok(same > most - 0.08 * both, `bass and kick from one song in ${same} of ${both} phrases, shares allow ${most.toFixed(0)}`);
});

test("songs with four-bar phrases still take turns every four bars", () => {
  const { songs } = JSON.parse(readFileSync(new URL("../../tests/fixtures/stored_songs.json", import.meta.url)));
  assert.ok(songs.every(({ song }) => phraseBars(song) === 4));
  const pair = [songs[0].song, songs[1].song], h = new Harmony();
  for (let bar = 0; bar < 64; bar++) {
    const active = pair.map((song, k) => ({ id: `s${k}`, w: [0.6, 0.4][k], song })), mix = blend(active);
    h.update(active, bar);
    for (let s = 0; s < 16; s++) for (const e of stepEvents(active, mix, h, bar, s)) if (e.role === "bass") assert.equal(e.id, pickSource(mix.roles.bass.sources, bar, 1));
  }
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
