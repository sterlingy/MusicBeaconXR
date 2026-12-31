// The thin places of a new song, last of all: a kick that would stand out where little
// else plays steps back a little (often, not always), a bass left alone with a quiet
// partner is balanced against it, and an ambient piece has something to follow from the
// start and no very long silences in its tune. It writes:
//   form[i].kick: 0..1       // how hard the kick is played in that section (1 without it)
//   form[i].layers           // a little less bass, a little more of what plays with it
// and, in ambient pieces, may let the tune play in the opening and answer itself quietly
// in the middle of its longest silence.
//
// How loud things are is estimated (songmix.js loudnessOf); web/tools/space_check.mjs
// measures it. It has a stream of its own (seed + "|thin"). General arranging practice,
// not taken from any song. The app's twin is scripts/beacon/song_sparse.gd. The app has
// no sections, so there only the ambient answer is heard.

import { loudnessOf } from "./songmix.js";
import { linesFit, partLines, sampled } from "./ranges.js";
import { holds } from "./soundsets.js";

// ---------- the rules to change by ear

/** The kick: in a section with FEW tuned parts or fewer, where the drums are more than OVER dB louder than the rest, it's played softer by EASE of the difference, up to EASE_MOST dB. ODDS of such sections; the others keep their kick, which can be just what a bare passage wants. */
const FEW = 3, OVER = 0, EASE = 0.6, EASE_MOST = 4, ODDS = 0.7;
/** A lone bass: with two partners or fewer, all of them together over ALONE dB under it, for at least LONG bars. It comes down by up to DOWN dB and they come up by up to UP, in BALANCED of such sections (a groove is carried by its bass: half of that, BY_BASS); and the kick there is more likely to step back too. */
const ALONE = 2.5, LONG = 4, DOWN = 3, UP = 4, BALANCED = 0.9, BY_BASS = 0.5;
/** Ambient openings: how often a tune that would only start later plays in the intro too, from which bar, and how loud beside the rest. */
const EARLY = 0.75, EARLY_AT = [0, 1, 2], EARLY_LEVEL = 0.8;
/** Ambient silences: how often a tune that rests this many bars or more, with no pluck beside it, answers itself in the middle, and how loud. */
const ANSWERS = 0.75, SILENT = 4, SOFTER = 0.7;

const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"], clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 10000) / 10000, sum = (list) => 10 * Math.log10(list.reduce((n, v) => n + 10 ** (v / 10), 1e-9));

export function fillThin(r, song) {
  const form = song.form, level = (f, p) => (p === "pad" ? f.pad ?? 1 : f.layers[p] || 0);
  const start = (f, p) => Math.round((f.enter?.[p] ?? 0) * f.bars), stop = (f, p) => Math.round((f.leave?.[p] ?? 1) * f.bars);
  // How loud each part is at a layer of 1: its loudness is over the sections it plays in.
  const full = {};
  for (const p of PARTS) {
    const loud = loudnessOf(song, p);
    if (loud === null) continue;
    let e = 0, bars = 0;
    for (const f of form) if (level(f, p) > 0) { e += f.bars * level(f, p) ** 2; bars += f.bars; }
    if (bars) full[p] = loud - 10 * Math.log10(e / bars);
  }
  const has = (p) => p in full;

  // A tune in an ambient opening, before anything below counts who plays.
  if (song.family === "ambient") {
    const roll = r(), at = EARLY_AT[Math.floor(r() * EARLY_AT.length)], answer = r(), [a, b] = form, tunes = ["lead", "pluck"].filter((p) => has(p) && song.tracks[p].free);
    if (roll < EARLY && a.section === "intro" && b && tunes.length && !tunes.some((p) => level(a, p) > 0 && start(a, p) <= 2)) {
      const p = tunes.find((q) => level(a, q) > 0) || tunes.find((q) => level(b, q) > 0), t = p && song.tracks[p], was = p && a.layers[p];
      // Never a second held sound beside the one that's there.
      const held = (q) => q === "pad" || (["keys", "pluck", "texture"].includes(q) && holds(q, song.tracks[q].kit?.preset));
      if (p && !(held(p) && [a, b].some((f) => PARTS.some((q) => q !== p && held(q) && has(q) && level(f, q) > 0)))) {
        a.layers[p] = Math.max(was || 0, r2(EARLY_LEVEL * Math.max(...Object.values(a.layers))));
        const lines = partLines(song, p);
        if (!was && !(linesFit(p, lines, t.kit?.preset || "") && (!t.sample || linesFit(p, lines, sampled(t.sample))))) a.layers[p] = was;
        else {
          // A full opening starts all together.
          const wait = PARTS.filter((q) => q !== p && q !== "pad" && level(a, q) > 0 && start(a, q) === 0).length >= 3 ? 0 : at;
          if (wait > 0) (a.enter ||= {})[p] = r4(wait / a.bars);
          else if (a.enter) delete a.enter[p];
          if (a.fadeIn) delete a.fadeIn[p];
          for (const k of ["enter", "fadeIn"]) if (b[k] && level(b, p) > 0) delete b[k][p]; // it's already there
        }
      }
    }
    const { lead } = song.tracks, L = lead.pattern.length;
    if (has("lead") && lead.free && !has("pluck") && answer < ANSWERS) {
      // The longest silence as the loop goes round, and the bar after it, where the tune starts again.
      let most = 0, from = 0;
      for (let b = 0; b < L; b++) if (lead.pattern[b].some(Boolean)) {
        let n = 0;
        while (n < L && !lead.pattern[(b + 1 + n) % L].some(Boolean)) n++;
        if (n > most) { most = n; from = b; }
      }
      if (most >= SILENT) {
        const into = (from + 1 + (most >> 1)) % L, first = lead.pattern[(from + 1 + most) % L];
        lead.pattern[into] = first.map((e) => (e ? { ...e, v: r2(e.v * SOFTER) } : null));
        const m = lead.pattern[into].find(Boolean);
        delete m.slide; // it comes out of silence
      }
    }
    return;
  }

  for (const f of form) {
    const roll = r(), balance = r() < BALANCED, on = Object.keys(full).filter((p) => level(f, p) > 0), loud = (p) => full[p] + 20 * Math.log10(level(f, p));
    /** How much of the section a part is there for. */
    const there = (p) => (stop(f, p) - start(f, p)) / f.bars, tuned = on.filter((p) => p !== "drums" && p !== "bass"), long = tuned.filter((p) => there(p) >= 0.5);
    let eased = false;
    if (balance && on.includes("bass") && there("bass") * f.bars >= LONG && long.length <= 2 && tuned.length) {
      const partners = long.length ? long : tuned, over = loud("bass") - sum(partners.map(loud)) - ALONE;
      if (over > 0) {
        const part = song.family === "groove" ? BY_BASS : 1, down = part * Math.min(DOWN, over / 2);
        eased = true;
        f.layers.bass = r2(f.layers.bass * 10 ** (-down / 20));
        for (const p of partners) {
          const v = Math.min(1, r2(level(f, p) * 10 ** (part * Math.min(UP, over - down) / 20)));
          if (p !== "pad") f.layers[p] = v;
          else f.pad = f.pad < 0.5 ? Math.min(0.49, v) : v; // a quiet pad stays one: a bass alone with it can be the song's one drop
        }
      }
    }
    if (on.includes("drums") && long.length <= FEW) {
      const rest = on.filter((p) => p !== "drums" && there(p) >= 0.5), over = loud("drums") - (rest.length ? sum(rest.map(loud)) : loud("drums") - 6) - OVER;
      // A quarter of the difference in velocity is about a fifth of it in level: 16, not 20.
      if (over > 0.5 && roll < (eased ? (1 + ODDS) / 2 : ODDS) && f.section !== "chorus") f.kick = r2(10 ** (-clamp(EASE * over, 0, EASE_MOST) / 16));
    }
  }
}
