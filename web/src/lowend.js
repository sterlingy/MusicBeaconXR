// The low end of a new song: kick and bass each get their own place in it.
//
// Two steps. offTheKick() works on the notes, before slides and bends are written
// (express.js): where nearly every bass note starts with the kick, a few move beside it,
// so the two take turns. shareLows() works on the sound, last of all:
//   song.tracks.drums.kit.tune.kick: Hz        // the kick's pitch, on the song's home note or its fifth
//   song.tracks.drums.kit.tune.ring: 0.5..1    // how long it rings, against the preset
//   song.fx.low = { owner: "kick" | "bass" }   // who has the lowest octave (in words, for people)
//   song.fx.parts.drums.eq, song.fx.parts.bass.eq   // cuts in matching pairs (fields: clarity.js)
//   song.fx.dip = { amount: dB, freq: Hz, release: ms }   // the bass's lows make way under each kick, nothing above `freq`
//   form[i].moves                              // a lighter kick where no bass plays
// The EQ only cuts. mixfx.js plays it. The dip is not the pumping (fx.duck): that is a
// sound of its own, for the synths, in some songs only.
//
// Each step has a stream of its own (seed + "|pocket", "|lows"). General mixing practice
// (the sources are in the studio's notes on kick and bass), not taken from any song. The
// app's twin is scripts/beacon/song_low_end.gd.

import { loudnessOf } from "./songmix.js";
import { SOUND_BANDS } from "./soundbands.js";
import { KICKS } from "./kicks.js";
import { LOW_HZ, linesFit, noteInRange, partLine, partLines, placeLine, sampled, soundRange } from "./ranges.js";

// ---------- the rules to change by ear

/** The notes: a two-bar riff with more than CROWDED of its notes on the kick moves some of them, in MOVES_OFF of such songs, until about ENOUGH are left there. A groove is held together by them, so it keeps more. */
const CROWDED = 0.68, MOVES_OFF = 0.8, ENOUGH = { song: 0.6, groove: 0.66 };
/** The kick's pitch: TUNED of the songs have it on the home note or, a little less gladly (FIFTH semitones), the fifth, in KICK_HZ, near where the sound had it and, a little, away from the bass's own tone (APART semitones). One that is deeper already may stay so, from DEEP_FROM. The rest keep the sound's own. */
const TUNED = 0.92, FIFTH = 1.5, APART = 2, KICK_HZ = [36.5, 56], DEEP_FROM = 32, HEAVY_FROM = 43;
/** Its length: gone (20 dB down) after RING of the usual gap to the next kick, SHORT_BUSY of that under a busy bass, RING_MOST seconds at most, LONELY of it where the bass seldom plays with it. Never under RING_LEAST, nor less than HALF of its own. */
const RING = 0.7, SHORT_BUSY = 0.85, RING_MOST = 0.45, LONELY = 0.6, RING_LEAST = 0.15, HALF = 0.5;
/** Who has the bottom: the bass in bass-heavy songs, else the deeper one; when they're within CLOSE semitones, now and then (SWAP) the other. */
const CLOSE = 5, SWAP = 0.15;
/** The pair of cuts (dB): the other one's lowest octave (a shelf), and the owner where the other one is strongest (a narrow bell). */
const BOTTOM = [2, 3.5], SLOT = [1.8, 3], SLOT_Q = 2.5;
/** Mud, as in clarity.js: at 200 to 500 Hz a drum kit or bass within NEAR dB of everything together comes down by TAKE of what it's over that. Recorded basses have their body there: half. The owner of the bottom has its bell for this too when the other one is FAR semitones off, out of its way already. */
const NEAR = 9, FAR = 10, TAKE = 0.6, LEAST = 0.6, MOST = 2.5, MUD_AT = { drums: 310, bass: 260 };
/** The dip under each kick (dB), in nearly every song with both; less where the bass has the bottom. */
const DIP = [2, 3], DIPS = 0.94, DIP_OWNER = 0.75;
/** A kick with no bass under it has the lows to itself and sounds bigger than it is: in LIGHTER of the songs its lows come down by LIGHTER_BY dB in such sections, in half as many in the choruses too. Where most of the song is like that they always do, by more or less. */
const LIGHTER = 0.7, LIGHTER_BY = [1.5, 3.5];
/** The basses with the most treble, and the brightest tune they may have beside a kick: taking lows out of them leaves more of it, and they were close to the never-shrill limit (web/tools/song_mixes.mjs --check). */
const BRIGHT = ["Acid Tide", "Deep Current", "Hollow Reed", "Pool Rubber"], BRIGHT_MOST = -0.3;
/** Ambient pieces are touched this much. */
const LIGHT = 0.6;
/** A kick tuned up is louder to the ear: dB taken off the drums per semitone up, so the balance stays. */
const PER_SEMITONE = 0.3;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), between = ([lo, hi], t) => lo + (hi - lo) * t;
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, semis = (a, b) => 12 * Math.log2(a / b);
const has = (song, p) => song.tracks[p].level > 0 && song.form.some((f) => f.layers?.[p] > 0);
const kicksOf = (pattern) => (pattern?.kick || []).flatMap((v, i) => (v >= 0.5 ? [i] : []));

/** Every eighth or 16th beside a kick a bass note may move to, nearest first. */
const BESIDE = [2, -2, 1, -1];

/** Moves some bass notes off the kick (songs and grooves; a journey's bass runs between the kicks already). */
export function offTheKick(r, song) {
  const roll = r(), pick = [r(), r(), r(), r()], bass = song.tracks.bass, enough = ENOUGH[song.family];
  if (!enough || !has(song, "bass") || !has(song, "drums") || roll >= MOVES_OFF) return;
  const sound = bass.sample ? [sampled(bass.sample), bass.kit?.preset || ""] : [bass.kit?.preset || ""];
  for (const [key, drums] of [["pattern", song.tracks.drums.pattern], ["patternB", song.tracks.drums.patternB || song.tracks.drums.pattern]]) {
    const was = bass[key], kicks = kicksOf(drums);
    if (!was || !kicks.length) continue;
    const now = was.map((bar) => bar.map((e) => (e ? { ...e } : null))), all = now.flatMap((bar, b) => bar.flatMap((e, s) => (e ? [[b, s]] : [])));
    let on = all.filter(([, s]) => kicks.includes(s)).length;
    if (on / all.length <= CROWDED) continue;
    // The riff goes round every two bars, so the same place moves each time; never a first beat, which is where they belong together.
    const places = [];
    for (let p = 0; p < 32; p++) if (p % 16 && kicks.includes(p % 16) && now.some((bar, b) => b % 2 === p >> 4 && bar[p % 16])) places.push(p);
    for (let n = 0; places.length && n < pick.length && on / all.length > enough; n++) {
      const [p] = places.splice(Math.floor(pick[n] * places.length), 1), s = p % 16;
      for (const by of BESIDE) {
        const to = s + by, mine = now.filter((bar, b) => b % 2 === p >> 4 && bar[s]);
        if (to < 1 || to > 14 || kicks.includes(to) || !mine.every((bar) => clear(bar, s, to))) continue;
        for (const bar of mine) shift(bar, s, to);
        on -= mine.length;
        break;
      }
    }
    bass[key] = now;
    // A note may have become shorter: every one still has to be heard as a pitch.
    const lines = partLines(song, "bass");
    if (!sound.every((x) => linesFit("bass", lines, x))) bass[key] = was;
  }
}
/** Whether a bar's note at `s` can start at `to` instead: nothing there or on the way, and room to sound. */
function clear(bar, s, to) {
  for (let i = Math.min(s, to); i <= Math.max(s, to); i++) if (i !== s && bar[i]) return false;
  const next = bar.findIndex((e, i) => i > Math.max(s, to) && e);
  return (next < 0 ? 16 : next) - to >= 2;
}
function shift(bar, s, to) {
  const e = bar[s], next = bar.findIndex((x, i) => i > Math.max(s, to) && x), before = bar.findLastIndex((x, i) => i < Math.min(s, to) && x);
  bar[s] = null;
  bar[to] = e;
  e.g = Math.min(e.g, (next < 0 ? 16 : next) - to);
  if (before >= 0) bar[before].g = Math.min(bar[before].g, to - before);
}

/** The usual lowest strong tone of a song's bass (Hz), by how long its notes last; null without one. A recorded bass is strongest an octave above it. */
export function bassTone(song) {
  if (!has(song, "bass")) return null;
  const t = song.tracks.bass, range = soundRange("bass", t.sample ? sampled(t.sample) : t.kit?.preset || ""), sec = 15 / song.bpm, notes = [];
  for (const [pattern, progression] of [[t.pattern, song.progression], ...(t.patternB ? [[t.patternB, song.sections?.chorus?.progression || song.progression]] : [])]) {
    const line = partLine("bass", t, pattern, progression, song.key, 2, sec), { up } = placeLine(line, range);
    for (const [m, s] of line) notes.push([noteInRange(range, m + 12 * up, s), s]);
  }
  notes.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let left = notes.reduce((n, x) => n + x[1], 0) / 2;
  for (const [m, s] of notes) if ((left -= s) <= 0) return LOW_HZ * 2 ** ((m - range.short) / 12) * (t.sample ? 2 : 1);
  return null;
}

/** The note the kick is tuned to (Hz): the home note or its fifth, whichever is nearest where the sound has it and clear of the bass's tone. */
export function kickPitch(root, own, tone = null, lowest = KICK_HZ[0]) {
  let best = own, least = Infinity;
  for (const [step, cost] of [[0, 0], [7, FIFTH]]) for (let m = 24 + ((root + step) % 12); m < 48; m += 12) {
    const hz = 440 * 2 ** ((m - 69) / 12), far = Math.abs(semis(hz, own)) + cost + (tone ? Math.max(0, APART - Math.abs(semis(hz, tone))) : 0);
    if (hz >= lowest && hz <= KICK_HZ[1] && far < least) { least = far; best = hz; }
  }
  return best;
}

/** Seconds from one kick to the next, usually. */
function kickGap(song) {
  const gaps = [];
  for (const p of [song.tracks.drums.pattern, song.tracks.drums.patternB]) { const k = kicksOf(p); k.forEach((s, i) => gaps.push(i + 1 < k.length ? k[i + 1] - s : k[0] + 16 - s)); }
  gaps.sort((a, b) => a - b);
  return ((gaps.length ? gaps[gaps.length >> 1] : 16) * 15) / song.bpm;
}

export function shareLows(r, song) {
  const rolls = Array.from({ length: 9 }, () => r());
  if (!has(song, "drums")) return;
  const fx = song.fx, light = song.family === "ambient" ? LIGHT : 1, drums = song.tracks.drums, bass = song.tracks.bass, kit = drums.kit, tone = bassTone(song), heavy = fx.bass === "heavy";
  const kicks = kicksOf(drums.pattern).length + kicksOf(drums.patternB).length > 0;
  if (!kicks) return;
  const recorded = drums.sample ? KICKS[sampled(drums.sample)] : null, [own, ring] = KICKS[kit?.preset] || KICKS[""];
  const beats = song.form.filter((f) => f.layers.drums > 0), bars = (list) => list.reduce((n, f) => n + f.bars, 0), alone = bars(beats.filter((f) => !(f.layers.bass > 0))) / bars(beats);

  // 1. The kick fits the key, and is short enough to be out of the way. A recorded one stays as it was played.
  let kick = own;
  if (kit?.tune) {
    if (rolls[0] < TUNED) kick = r2(kickPitch(song.key.root, own, tone, heavy ? HEAVY_FROM : own < KICK_HZ[0] ? DEEP_FROM : KICK_HZ[0]));
    const notes = [...bass.pattern, ...(bass.patternB || [])], busy = tone !== null && notes.reduce((n, b) => n + b.filter(Boolean).length, 0) / notes.length >= 5;
    const most = Math.max(RING_LEAST, Math.min(RING_MOST, RING * kickGap(song)) * (busy ? SHORT_BUSY : 1) * (alone > 0.5 ? LONELY : 1)), k = clamp(most / ring, HALF, 1);
    kit.tune.kick = r2(kick);
    if (k < 0.97) kit.tune.ring = r2(k);
    if (fx.parts.drums) fx.parts.drums.trim = r1(fx.parts.drums.trim - PER_SEMITONE * Math.max(0, semis(kick, own)));
  }
  if (recorded) kick = recorded[0];

  // 2. Who has the bottom, and the cuts that go with it.
  if (tone !== null) {
    const close = Math.abs(semis(tone, kick)) < CLOSE;
    let owner = heavy || tone < kick ? "bass" : "kick";
    if (close && !heavy && rolls[1] < SWAP) owner = owner === "kick" ? "bass" : "kick";
    fx.low = { owner };
    const other = owner === "kick" ? "bass" : "drums", mine = owner === "kick" ? "drums" : "bass", eq = { drums: {}, bass: {} };
    eq[other].lowFreq = Math.round(clamp((other === "bass" ? kick : Math.min(kick, tone)) * 1.5, 50, 100));
    eq[other].low = r1(-light * between(BOTTOM, rolls[2]) * (other === "bass" && close ? 0.7 : 1));
    // Where the other one is strongest; when that is where the owner is too, its next tone up.
    const slot = other === "bass" ? tone * (close ? 2 : 1) : kick * 2;
    eq[mine].freq = Math.round(clamp(slot, 50, 180));
    eq[mine].mid = r1(-light * between(SLOT, rolls[3]));
    eq[mine].q = SLOT_Q;
    // A bell that is free: a little less mud.
    const mud = {};
    for (const p of ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"]) {
      const t = p === "pad" ? song.pad || {} : song.tracks[p], loud = loudnessOf(song, p), of = SOUND_BANDS[p];
      if (loud !== null) mud[p] = loud + ((t.sample && of[sampled(t.sample)]) || of[t.kit?.preset] || of[""])[0];
    }
    const all = 10 * Math.log10(Object.values(mud).reduce((n, v) => n + 10 ** (v / 10), 1e-9));
    for (const p of Math.abs(semis(tone, kick)) >= FAR ? [other, mine] : [other]) {
      const dip = p in mud ? light * (p === "bass" && bass.sample ? 0.5 : 1) * clamp(TAKE * (mud[p] - (all - NEAR)), 0, MOST) : 0;
      if (dip < LEAST * light) continue;
      eq[p].freq = Math.round((MUD_AT[p] * (0.9 + 0.2 * rolls[4])) / 10) * 10;
      eq[p].mid = r1(-dip);
      delete eq[p].q;
    }
    for (const p of ["drums", "bass"]) if (fx.parts[p]) fx.parts[p].eq = eq[p];
    if (BRIGHT.includes(bass.kit?.preset) && bass.kit.tune) bass.kit.tune.bright = Math.min(bass.kit.tune.bright, BRIGHT_MOST);

    // 3. The bass's lows make way under each kick, and are back before the next.
    if (rolls[5] < DIPS) fx.dip = { amount: r1(light * between(DIP, rolls[6]) * (owner === "bass" ? DIP_OWNER : 1)), freq: Math.round(clamp(tone * 1.6, 100, 150)), release: Math.round(clamp(250 * kickGap(song), 60, 130)) };
  }

  // 4. A kick with no bass under it: lighter lows.
  const down = r1(-light * between(LIGHTER_BY, rolls[8]));
  for (const f of beats) if (!(f.layers.bass > 0) && (alone > 0.5 || rolls[7] < LIGHTER * (f.section === "chorus" ? 0.5 : 1))) (f.moves ||= []).push({ what: "low", part: "drums", points: [[0, down], [f.bars, down]] });
}

/** What's wrong with a song's `fx.low` and `fx.dip` (empty when they're fine). */
export function checkLows(fx) {
  const errs = [], num = (v, lo, hi) => typeof v === "number" && v >= lo && v <= hi;
  if (fx.low != null && !["kick", "bass"].includes(fx.low?.owner)) errs.push("fx.low.owner must be kick or bass");
  if (fx.dip != null && !(num(fx.dip.amount, 0, 12) && num(fx.dip.freq ?? 120, 60, 300) && num(fx.dip.release ?? 100, 20, 1000))) errs.push("fx.dip needs an amount of 0 to 12 dB, a freq of 60 to 300 Hz and a release of 20 to 1000 ms");
  return errs;
}
