// How one section of a song turns into the next. The arrangement (song.js arrange,
// compose.js shapeForm, soundsets.js placePads) says which parts play where; this
// goes over every change last and keeps them from all starting and stopping on the
// same beat. Only the form changes: never a note, a chord that's sung over or a sound.
//
// - At a change at most two parts start or stop on the beat. The rest come up over a
//   few bars, before or after it, or go the same way; one or two may play on into the
//   next section. The lead never stops on the beat the bass starts.
// - A beat that was playing carries on into a build.
// - A part that stops dies away (song.ring) instead of being cut.
// - The way into a bigger section, or down into a quiet one, is prepared by one of a
//   handful of means (UP and DOWN below), never one of the last two, and each
//   song leaves one of them out. A drop may still hit.
// - An ambient piece has no hits: its sections overlap over many bars.
//
// General arranging practice, not taken from any song. It draws from its own stream
// (seed + "|changes"), so the rest of a song doesn't depend on it. The app's twin is
// scripts/beacon/song_changes.gd (tests/fixtures/song_gen.json keeps them equal).

import { kitInstrument } from "./kitsounds.js";
import { linesFit, partLines, sampled } from "./ranges.js";
import { holds } from "./soundsets.js";

const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
/** Per family: how many bars a fade takes (one of), the longest a part's last notes ring, and how many parts may start or stop on one beat. */
const WAYS = {
  song: { fades: [2, 3, 4], ring: 1, hits: 2 }, groove: { fades: [2, 4, 4], ring: 1, hits: 2 },
  journey: { fades: [4, 4, 6, 8], ring: 1, hits: 2 }, ambient: { fades: [6, 8, 8], ring: 2, hits: 0 },
};
/** Ways into a bigger section, and down into a smaller one. */
const UP = ["swell", "thin", "open", "breath", "throw", "chord"], DOWN = ["wash", "dull", "throw", "veil"];
/** The parts whose start belongs on the beat, first ones first. */
const HITS_IN = ["drums", "lead", "bass", "keys", "pluck", "pad", "texture"];
/** The chord that leads home, by mode. */
const HOME = { major: 4, lydian: 4, mixolydian: { d: 4, m: "major" }, minor: { d: 4, m: "harmonicMinor" }, dorian: { d: 4, m: "harmonicMinor" }, phrygian: { d: 4, m: "harmonicMinor" }, harmonicMinor: 4 };

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const r4 = (x) => Math.round(x * 10000) / 10000;

export function smoothChanges(r, song) {
  const form = song.form, ways = WAYS[song.family] || WAYS.song, calm = song.family === "ambient";
  const trackOf = (p) => (p === "pad" ? song.pad || {} : song.tracks[p]), sounding = PARTS.filter((p) => p === "pad" || song.tracks[p].level > 0);
  const level = (f, p) => (p === "pad" ? f.pad ?? 1 : f.layers[p] || 0);
  const padLike = (p) => p === "pad" || (["keys", "pluck", "texture"].includes(p) && holds(p, trackOf(p).kit?.preset));
  const from = (f, p) => Math.round((f.enter?.[p] ?? 0) * f.bars), to = (f, p) => Math.round((f.leave?.[p] ?? 1) * f.bars);
  const starts = (f, p) => level(f, p) > 0 && from(f, p) === 0, ends = (f, p) => level(f, p) > 0 && to(f, p) === f.bars;
  const put = (f, key, p, v) => { (f[key] ||= {})[p] = v; };
  const move = (f, what, points, part) => { (f.moves ||= []).push(part ? { what, part, points } : { what, points }); };
  const setLevel = (f, p, v) => { if (p === "pad") f.pad = v; else f.layers[p] = v; };
  /** Whether a part's lines still fit its sounds with one more kind of section to play in. */
  const fits = (p) => {
    if (p === "drums") return true;
    const t = trackOf(p), lines = partLines(song, p);
    return linesFit(p, lines, t.kit?.preset || "") && (!t.sample || linesFit(p, lines, sampled(t.sample)));
  };
  /** How many bars of a section have one part alone, with no more than a quiet pad: a song's one real drop needs two. */
  const alone = (f, more, a, b) => Array.from({ length: f.bars }, (_, k) => {
    const on = sounding.filter((p) => (p === more ? k >= a && k < b : level(f, p) > 0 && k >= from(f, p) && k < to(f, p)));
    return on.filter((p) => p !== "pad").length === 1 && !(on.includes("pad") && (more === "pad" || f.pad >= 0.5)) ? 1 : 0;
  }).reduce((x, y) => x + y, 0);
  /** Has a part play for part of a section it rests in, unless it's one pad too many there or doesn't fit. */
  const lend = (f, p, v, a, b) => {
    if (level(f, p) > 0 || (padLike(p) && sounding.some((x) => x !== p && padLike(x) && level(f, x) > 0 && from(f, x) < b && to(f, x) > a))) return false;
    if (["break", "bridge"].includes(f.section) && alone(f) >= 2 && alone(f, p, a, b) < 2) return false;
    setLevel(f, p, v);
    if (fits(p)) return true;
    setLevel(f, p, 0);
    return false;
  };
  /** Ends a section on the chord that leads home, if every part can play it. */
  const lead = (f) => {
    f.last = HOME[song.key.mode];
    if (!sounding.every(fits)) delete f.last;
  };
  const fadeOf = (f, most = 64) => Math.max(1, Math.min(pick(r, ways.fades), most, f.bars >> 1));
  /** Whether a part has a filter to open; the others get a treble move of the same feel. */
  const colour = (f, p, points) => {
    const t = trackOf(p);
    if (!t.sample && ["Prism", "Undertow", "Lumen", "Driftwood"].includes(kitInstrument(p, t.kit?.preset))) move(f, "filter", points, p);
    else move(f, "high", points.map(([at, x]) => [at, Math.max(-12, Math.min(0, r4(x * 6)))]), p);
  };

  /** The bass may already swoop into the change (express.js): one lead-in is enough for it. */
  const swoops = [song.tracks.bass.pattern, song.tracks.bass.patternB].some((bars) => bars?.some((bar) => bar.some((e) => e?.turn)));
  song.ring = ways.ring;
  const never = pick(r, UP), neverDown = pick(r, DOWN);
  let last = "", lastButOne = "";

  // A beat that was playing goes on into a build, and through one that had none.
  for (let i = 1; i < form.length; i++) {
    const f = form[i], was = form[i - 1], next = form[i + 1];
    if (f.section !== "pre" || calm || !ends(was, "drums")) continue;
    if (level(f, "drums") > 0) { if (f.enter) delete f.enter.drums; }
    else if (next && starts(next, "drums")) f.layers.drums = r4(0.9 * level(next, "drums"));
  }

  // Parts that come in inside a section come up instead of starting, one at a time.
  for (const f of form) {
    const late = sounding.filter((p) => level(f, p) > 0 && from(f, p) > 0), taken = [];
    for (const p of late) {
      let at = from(f, p);
      while (taken.includes(at) && at + 2 < f.bars) at += f.bars >= 16 ? 2 : 1;
      taken.push(at);
      f.enter[p] = r4(at / f.bars);
      const room = f.bars - at;
      if (calm) put(f, "fadeIn", p, Math.min(pick(r, ways.fades), room));
      else if (p === "drums") put(f, "fadeIn", p, Math.min(song.family === "journey" ? 2 : 1, room));
      else if (p === "bass") put(f, "fadeIn", p, Math.min(f.bars >= 8 ? 4 : 1, room));
      else if (p !== "lead" || r() < 0.4 || sounding.filter((x) => starts(f, x)).length < 3) put(f, "fadeIn", p, Math.min(pick(r, ways.fades), room));
    }
  }

  for (let i = 1; i < form.length; i++) {
    const a = form[i - 1], b = form[i], L = a.bars;
    const ins = HITS_IN.filter((p) => sounding.includes(p) && starts(b, p) && !ends(a, p)), outs = PARTS.filter((p) => sounding.includes(p) && ends(a, p) && !starts(b, p));
    const stays = sounding.filter((p) => ends(a, p) && starts(b, p)), size = (f) => sounding.reduce((n, p) => n + (starts(f, p) ? level(f, p) : 0), 0);
    const up = b.section === "chorus" || (b.section === "pre" && a.section !== "chorus") || size(b) > size(a);
    // With little that plays on, something has to reach across, or there's a hole where the fades meet.
    const thin = stays.filter((p) => from(a, p) < L / 2).length < 2;
    let hits = ways.hits, lent = 0;

    // What starts. First choice on the beat: the beat, the tune and the bass; the others grow in before it, or after.
    const hard = [];
    for (const p of ins) {
      const early = r() < 0.5, n = fadeOf(early ? a : b, calm && padLike(p) && outs.some(padLike) ? 3 : 64), // one held sound after another: before the first has died away
         first = p === "drums" || p === "lead" || (p === "bass" && b.section === "chorus");
      if (hits > 0 && (first || !(stays.length + hard.length))) { hits--; hard.push(p); continue; }
      const len = p === "drums" || p === "bass" ? (calm ? n : Math.min(n, 2)) : n;
      if ((early || thin || p === "bass" || p === "drums") && lent < (a.section === "intro" ? 1 : 2) && lend(a, p, r4(0.9 * level(b, p)), L - Math.min(len, L >> 1), L)) {
        const over = Math.min(len, L >> 1);
        lent++;
        put(a, "enter", p, r4((L - over) / L));
        put(a, "fadeIn", p, over);
      } else put(b, "fadeIn", p, len);
    }

    // What stops. The beat and the bass may stop dead; the others fade before it, or play on a while, the main idea first.
    const order = [...new Set(["drums", "bass", song.fx?.front || "lead", "lead", "keys", "pluck", "texture", "pad"])].filter((p) => outs.includes(p)), gone = [];
    let carried = 0;
    const cut = calm ? 0 : Math.min(hits, up ? 1 : 2);
    for (const p of order) {
      const on = r() < (calm ? 0.6 : 0.4), n = fadeOf(on ? b : a, !on && !calm && a.section === "chorus" ? 4 : 64), len = p === "drums" || p === "bass" ? (calm ? n : Math.min(n, 2)) : n;
      if (gone.filter((x) => x.hard).length < cut && (p === "drums" || p === "bass")) { gone.push({ p, hard: true }); continue; }
      if ((calm || on || (thin && !carried && p !== "drums" && p !== "bass")) && carried < (calm ? 3 : 2) && len < b.bars && lend(b, p, r4(0.9 * level(a, p)), 0, len)) {
        carried++;
        put(b, "leave", p, r4(len / b.bars));
        put(b, "fadeOut", p, len);
        gone.push({ p, on: len });
      } else if (calm) gone.push({ p }); // it rings on under what comes up
      else {
        put(a, "fadeOut", p, Math.min(len, to(a, p) - from(a, p)));
        gone.push({ p });
      }
    }

    // What leads into it.
    const playing = (f, p) => level(f, p) > 0, tune = ["lead", "pluck"].find((p) => ends(a, p) && playing(a, p) && from(a, p) < L - 2 && !(trackOf(p).params?.["delay.send"] < 0.05)), echoes = song.fx?.echo?.amount !== 0;
    const colours = ["keys", "pluck", "texture", "bass"].filter((p) => !(p === "bass" && swoops) && ends(a, p) && from(a, p) <= L >> 1 && !(a.fadeOut?.[p] > 0) && !(a.fadeIn?.[p] > 0));
    const roll = r(), deep = r(), choice = r();
    if (calm) {
      // Slow: a little more room around the change, or a veil that lifts.
      const span = Math.min(4, L >> 1, b.bars >> 1);
      if (roll < 0.5) { const x = r4(1.6 + deep); move(a, "reverb", [[L - span, 1], [L, x]]); move(b, "reverb", [[0, x], [span, 1]]); }
      else for (const p of colours.filter((x) => starts(b, x)).slice(0, 2)) { const x = r4(-0.6 - 0.6 * deep); colour(a, p, [[L - span, 0], [L, x]]); colour(b, p, [[0, x], [span, 0]]); }
      continue;
    }
    // A beat that starts here gets a bar to itself first, now and then.
    if (hard.includes("drums") && L >= 4 && deep < 0.6 && lend(a, "drums", r4(0.85 * b.layers.drums), L - 1, L)) put(a, "enter", "drums", r4((L - 1) / L));
    const full = !["intro", "break"].includes(a.section) && ends(a, "drums") && PARTS.filter((p) => sounding.includes(p) && ends(a, p) && !(a.fadeOut?.[p] > 0)).length > 3; // enough left to take something away from
    const can = {
      swell: true, thin: full, open: colours.length > 0 && L >= 4,
      breath: full && !swoops && song.family !== "journey" && // a journey's bass never stops for a bar
         stays.includes("bass") && from(a, "bass") < L - 1 && hard.length < 2,
      throw: !!tune && echoes, wash: gone.some((x) => x.p !== "drums" && x.p !== "bass"), dull: gone.some((x) => !["drums", "bass", "pad"].includes(x.p)), veil: colours.some((p) => p !== "bass" && starts(b, p)),
      chord: ["song", "groove"].includes(song.family) && !ends(a, "lead") && !ends(a, "bass") && b.section !== "outro",
    };
    const offered = (up ? UP : DOWN).filter((x) => can[x] && x !== last && x !== lastButOne && x !== (up ? never : neverDown)), way = offered.length ? offered[Math.floor(choice * offered.length)] : up ? "swell" : "";
    if (!way || (roll > 0.8 && b.section !== "chorus" && hard.length + gone.filter((x) => x.hard).length < 2)) { lastButOne = last; last = ""; continue; } // some changes need no more
    lastButOne = last;
    last = way;
    const n = Math.min(L >> 1, deep < 0.5 ? 2 : 4) || 1;
    if (way === "swell") move(a, "reverb", [[L - n, 1], [L, r4(3 + 2 * deep)]]);
    else if (way === "thin") move(a, "low", [[L - n, 0], [L, r4(-4 - 3 * deep)]]);
    else if (way === "open") for (const p of colours.slice(0, 2)) colour(a, p, [[L - Math.min(L, 2 * n), 0], [L - Math.min(L, 2 * n) + 1, r4(-0.8 - 0.6 * deep)], [L, 0.2]]);
    else if (way === "breath") { put(a, "leave", "bass", r4((L - 1) / L)); if (deep < 0.5 && !ends(a, "lead") && ["song", "groove"].includes(song.family)) lead(a); }
    else if (way === "throw") move(a, "echo", [[L - 1.5, 1], [L - 1, r4(3 + 2 * deep)], [L, r4(3 + 2 * deep)]], tune);
    else if (way === "chord") lead(a);
    else if (way === "wash") for (const x of gone) { if (x.p === "drums" || x.p === "bass") continue; if (x.on) move(b, "reverb", [[0, 1], [x.on, r4(4 + 2 * deep)]], x.p); else move(a, "reverb", [[L - n, 1], [L, r4(4 + 2 * deep)]], x.p); }
    else if (way === "dull") for (const x of gone) { if (["drums", "bass", "pad"].includes(x.p)) continue; if (x.on) colour(b, x.p, [[0, 0], [x.on, r4(-1.2 - 0.8 * deep)]]); else colour(a, x.p, [[L - n, 0], [L, r4(-1.2 - 0.8 * deep)]]); }
    else if (way === "veil") for (const p of colours.filter((x) => x !== "bass" && starts(b, x)).slice(0, 2)) { colour(a, p, [[L - n, 0], [L, r4(-0.8 - 0.6 * deep)]]); colour(b, p, [[0, r4(-0.8 - 0.6 * deep)], [Math.min(4, b.bars), 0]]); }
  }
}
