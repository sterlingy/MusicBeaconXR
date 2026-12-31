// The song editor's own code (src/editor.js), clicked through a stand-in page: node --test web/tests
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SongEditor } from "../src/editor.js";
import { generateSong, validateSong } from "../src/song.js";

/** Just enough of a page: finds the tags the editor writes and lets a test click them. */
class Page {
  set innerHTML(html) {
    this.html = html;
    this.tags = [...html.matchAll(/<(button|input|select|b)\b([^>]*)>/g)].map(([, , attrs]) => {
      const el = { dataset: {}, on: {}, cls: "", value: "", addEventListener(k, f) { this.on[k] = f; } };
      for (const [, k, v] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) {
        if (k.startsWith("data-")) el.dataset[k.slice(5)] = v ?? "";
        if (k === "class") el.cls = v;
        if (k === "value") el.value = v;
        if (k === "aria-pressed") el.pressed = v === "true";
      }
      return el;
    });
  }
  querySelectorAll(q) {
    if (q[0] === ".") return this.tags.filter((t) => t.cls.split(" ").includes(q.slice(1)));
    const [, k, v] = q.match(/^\[data-([\w-]+)(?:="([^"]*)")?\]$/);
    return this.tags.filter((t) => k in t.dataset && (v === undefined || t.dataset[k] === v));
  }
  querySelector(q) { return this.querySelectorAll(q)[0] || null; }
  click(q) { const el = this.querySelector(q); assert.ok(el, `no ${q} to click`); el.on.click({ target: el }); }
}
function edit(song) {
  const page = new Page(), sent = [], ed = new SongEditor(page, { onChange: (s) => sent.push(s) });
  ed.open(song);
  return { page, ed, last: () => sent.at(-1), sent };
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const find = (family, more = () => true) => { for (let i = 0; ; i++) { const s = generateSong(`editor:${i}`); if (s.family === family && s.tracks.lead.level > 0 && more(s)) return s; } };
const cellAt = (page, step) => page.querySelectorAll(".cell").filter((c) => +c.dataset.k.split(":")[1] === step && c.pressed);

test("an eight-bar tune: every bar shows, and changing one note changes only that note", () => {
  const song = find("song"), { page, last } = edit(song);
  page.click('[data-role="lead"]');
  assert.equal(page.querySelectorAll("[data-bar]").length, 8);
  for (let bar = 0; bar < 8; bar++) {
    page.click(`[data-bar="${bar}"]`);
    const shown = page.querySelectorAll(".cell").filter((c) => c.pressed).map((c) => +c.dataset.k.split(":")[1]).sort((a, b) => a - b);
    assert.deepEqual(shown, song.tracks.lead.pattern[bar].flatMap((e, i) => (e ? [i] : [])), `bar ${bar + 1} as written`);
  }
  // Take the last note of bar 8 out.
  const step = song.tracks.lead.pattern[7].findLastIndex(Boolean);
  page.click(`[data-k="${cellAt(page, step)[0].dataset.k}"]`);
  const want = plain(song.tracks.lead.pattern);
  want[7][step] = null;
  assert.deepEqual(plain(last().tracks.lead.pattern), want);
  assert.deepEqual(plain({ ...last(), author: "", tracks: { ...last().tracks, lead: 0 } }), plain({ ...song, author: "", tracks: { ...song.tracks, lead: 0 } }), "nothing else changes");
  assert.deepEqual(validateSong(last()), []);
  // Put one in bar 6 of the chorus, then clear bar 5.
  page.click('[data-mat="B"]');
  page.click('[data-bar="5"]');
  page.click('[data-k="3:15"]');
  assert.equal(last().tracks.lead.patternB.length, 8);
  assert.equal(last().tracks.lead.patternB[5][15].d, 3);
  page.click('[data-bar="4"]');
  page.click('[data-act="clearbar"]');
  assert.ok(last().tracks.lead.patternB[4].every((e) => !e));
  assert.deepEqual(plain(last().tracks.lead.patternB[0]), plain(song.tracks.lead.patternB[0]), "the bar it was a copy of stays");
  page.click('[data-act="copybar"]');
  assert.equal(last().tracks.lead.patternB.length, 8, "copying a bar to all of them keeps all eight");
  assert.ok(last().tracks.lead.patternB.flat().every((e) => !e));
});

test("the last chorus has a tab of its own where a part has its own notes there, and can go back to the chorus's", () => {
  const song = find("song"), { page, last } = edit(song);
  page.click('[data-role="keys"]');
  page.click('[data-mat="B"]');
  assert.equal(page.querySelector('[data-mat="L"]'), null, "the keys play every chorus alike");
  page.click('[data-role="lead"]');
  page.click('[data-mat="L"]');
  page.click('[data-bar="7"]');
  page.click('[data-act="clearbar"]');
  assert.ok(last().tracks.lead.patternLast[7].every((e) => !e));
  assert.deepEqual(plain(last().tracks.lead.patternB), plain(song.tracks.lead.patternB), "the other choruses stay");
  page.click('[data-role="keys"]'); // back to a part without one: the chorus's notes
  page.click('[data-k="k:15"]');
  assert.ok(last().tracks.keys.patternB[3][15] && !song.tracks.keys.patternB[3][15]);
  assert.equal(last().tracks.keys.patternLast, undefined);
  page.click('[data-role="lead"]');
  page.click('[data-act="samelast"]');
  assert.equal(last().tracks.lead.patternLast, undefined);
  assert.deepEqual(validateSong(last()), []);
});

test("a journey's bass says that it changes, and can stay as written", () => {
  const song = find("journey"), { page, last } = edit(song);
  assert.ok(song.tracks.bass.evolve);
  page.click('[data-role="bass"]');
  page.click('[data-bar="1"]');
  page.click('[data-act="clearbar"]');
  assert.deepEqual(plain(last().tracks.bass.evolve), plain(song.tracks.bass.evolve), "editing notes keeps the changes");
  page.click('[data-act="steady"]');
  assert.equal(last().tracks.bass.evolve, undefined);
  assert.equal(page.querySelector('[data-act="steady"]'), null);
  assert.deepEqual(validateSong(last()), []);
});

test("an ambient loop shows all its bars, in every section alike", () => {
  const song = find("ambient"), { page, last } = edit(song), n = song.tracks.texture.pattern.length;
  page.click('[data-role="texture"]');
  page.click('[data-mat="B"]');
  assert.ok(page.querySelector(`[data-bar="${n - 1}"]`) && !page.querySelector(`[data-bar="${n}"]`));
  page.click(`[data-bar="${n - 1}"]`);
  page.click('[data-k="0:8"]');
  const t = last().tracks.texture;
  assert.equal(t.pattern.length, n);
  assert.ok(t.pattern[n - 1][8] && t.free && !t.patternB);
  assert.deepEqual(validateSong(last()), []);
});

test("switching parts keeps the bar where both have it, and saving without a change keeps every note", () => {
  const song = find("song"), { page, ed, last } = edit(song);
  page.click('[data-role="lead"]');
  page.click('[data-bar="6"]');
  page.click('[data-role="keys"]'); // four bars
  assert.equal(page.querySelectorAll("[data-bar]").length, 4);
  assert.equal(ed.bar, 3);
  page.click('[data-role="drums"]');
  assert.equal(page.querySelectorAll("[data-bar]").length, 0);
  ed._commit();
  assert.deepEqual(plain({ ...last(), author: "" }), plain({ ...song, author: "" }));
});

test("songs stored with four bars open, edit and save as they did", () => {
  const { songs } = JSON.parse(readFileSync(new URL("../../tests/fixtures/stored_songs.json", import.meta.url)));
  for (const { song } of songs) {
    const { page, ed, last } = edit(song);
    ed._commit();
    assert.deepEqual({ ...last(), author: "" }, { ...song, author: "" });
    page.click('[data-role="lead"]');
    assert.equal(page.querySelectorAll("[data-bar]").length, 4);
    page.click('[data-bar="3"]');
    page.click('[data-k="7:15"]');
    const want = plain(song.tracks.lead.pattern), had = want[3][15];
    want[3][15] = had && Math.max(0, Math.min(7, had.d)) === 7 ? null : { d: 7, o: 0, v: 0.75, g: 1 };
    assert.deepEqual(plain(last().tracks.lead.pattern), want);
  }
});

test("a note that slides or bends keeps it when it's moved, is marked, and a part can be played straight", () => {
  const moves = (e) => e && (e.slide || e.bend), song = find("groove", (s) => s.tracks.bass.level > 0 && s.tracks.bass.pattern.some((b) => b.some((e) => moves(e) && e.d >= 0 && e.d < 7))), { page, last } = edit(song);
  page.click('[data-role="bass"]');
  const bar = song.tracks.bass.pattern.findIndex((b) => b.some((e) => moves(e) && e.d >= 0 && e.d < 7)), step = song.tracks.bass.pattern[bar].findIndex((e) => moves(e) && e.d >= 0 && e.d < 7), was = song.tracks.bass.pattern[bar][step];
  page.click(`[data-bar="${bar}"]`);
  assert.ok(page.html.includes("slides or bends"));
  page.click(`[data-k="${was.d + 1}:${step}"]`);
  assert.deepEqual(plain(last().tracks.bass.pattern[bar][step]), plain({ ...was, d: was.d + 1, o: 0 }));
  assert.deepEqual(validateSong(last()), []);
  page.click('[data-act="straight"]');
  assert.ok(!["pattern", "patternB"].some((k) => last().tracks.bass[k].some((b) => b.some((e) => moves(e) || e?.turn))));
  assert.equal(page.querySelector('[data-act="straight"]'), null);
});

test("the arrangement keeps a song's fades and moves until you change that part or take them out", () => {
  const song = find("journey", (s) => s.form.some((f) => Object.keys(f.fadeOut || {}).some((r) => r !== "pad" && f.leave?.[r] < 1)) && s.form.some((f) => f.moves)), { page, last } = edit(song);
  assert.match(page.html, /↗/);
  assert.match(page.html, /↘/);
  const i = song.form.findIndex((f) => Object.keys(f.fadeOut || {}).some((r) => r !== "pad" && f.leave?.[r] < 1)), role = Object.keys(song.form[i].fadeOut).find((r) => r !== "pad" && song.form[i].leave?.[r] < 1);
  // The same form typed again changes nothing.
  const field = page.querySelector('[data-f="form"]');
  field.value = song.form.map((f) => `${f.section} ${f.bars}`).join(", ");
  field.on.change({ target: field });
  assert.deepEqual(plain(last().form), plain(song.form));
  page.click(`[data-arr="${i}:${role}"]`);
  for (const k of ["leave", "fadeIn", "fadeOut"]) assert.equal(last().form[i][k]?.[role], undefined, k);
  assert.ok(!(last().form[i].moves || []).some((m) => m.part === role));
  assert.deepEqual(validateSong(last()), []);
  page.click('[data-act="plainform"]');
  assert.ok(last().form.every((f) => !f.fadeIn && !f.fadeOut && !f.leave && !f.moves && f.last === undefined) && last().ring === undefined);
  assert.deepEqual(validateSong(last()), []);
});
