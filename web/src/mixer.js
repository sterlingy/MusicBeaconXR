// Song blending, with no audio: turns beacon weights and songs into the
// parameters and notes for one step. The audio engine plays what this
// returns, and the tests check it directly.

import { ROLES, chordTone, voicedChord, chordName, romanName, keyName, hash01 } from "./song.js";
import { sectionName } from "./form.js";
import { partGain, sampledTrim } from "./songmix.js";
import { bendFloor, changesAt, changedStep, foldIntoRange, homeStep, partOctave, partLine, chordLine, soundRange, settle, noteInRange, lineTrim, sampled, gcd, PAD_VOICING } from "./ranges.js";
import { bendReach } from "./bends.js";
import { soloNote, soloDrum } from "./longslide.js";
import { movedBy } from "./moves.js";
export { foldIntoRange, homeStep, partOctave };

const LOG_PARAM = /cutoff|tone|tune|rate|amount/;
/** A sound in stepEvents' `sounds`: whichever the mix asks for. */
export const FROM_MIX = "*";
/** The sound a part of the blend asks for, as in stepEvents' `sounds`. */
export const mixSound = (m) => (m.sample ? sampled(m.sample) : chooseKit(m.kits, "")?.preset ?? "");

const DRUM_VOICES = ["kick", "snare", "hat", "open", "clap"];
/** Params that follow a section's energy: brighter in a chorus, darker in a breakdown. */
const BRIGHT = { bass: "filter.cutoff", keys: "filter.cutoff", lead: "filter.cutoff", texture: "filter.cutoff" };

/** How much this song plays `role` in its current section; without a position in the form only the verse loops, so a part that rests in it is turned down (`loop`). */
const layer = (a, role) => a.pos?.shaped ? a.pos.layers[role] ?? 1 : a.song.tracks[role]?.loop ?? 1;
/** Filter brightness for a song's current energy, relative to its own average. */
const brightness = (a) => a.pos?.shaped ? Math.pow(2, Math.max(-1.2, Math.min(0.6, (a.pos.energy - (a.song.energy ?? 0.5)) * 1.6))) : 1;

/**
 * Blends the active songs' tracks.
 * `active` is [{id, w, song, pos?}], weights summing to 1; `pos` (from
 * form.js songPosition) is where each song is, and its section decides how
 * much of each part plays and how bright it is.
 * Returns {roles: {role: {gain, params, sources: [{id, share}]}}}; `rest`: the part
 * has stopped and only its last notes still sound (form.js `ring`).
 */
export function blend(active) {
  const roles = {};
  for (const role of ROLES) {
    let gain = 0;
    const sources = [], ringing = [];
    for (const a of active) {
      const t = a.song.tracks[role];
      const lvl = t ? t.level * layer(a, role) : 0, ring = t ? t.level * (a.pos?.rings?.[role] ?? 0) : 0;
      gain += a.w * (lvl + ring) * partGain(a.song, role);
      sources.push({ id: a.id, share: a.w * lvl });
      ringing.push(a.w * ring);
    }
    let total = sources.reduce((s, x) => s + x.share, 0);
    // Nobody plays it any more, but it still rings: keep its sound, with no new notes.
    const rest = !(total > 0) && ringing.some((x) => x > 0);
    if (rest) { sources.forEach((s, i) => { s.share = ringing[i]; }); total = ringing.reduce((a, b) => a + b, 0); }
    for (const s of sources) s.share = total > 0 ? s.share / total : 0;
    roles[role] = { gain, params: blendParams(active, role, sources), automation: leadAutomation(active, role, sources), sample: leadSample(active, role, sources), sampledTrim: sampledTrim(loudestSong(active, sources), role), kits: kitShares(active, role, sources), bright: sectionBright(active, sources) * Math.pow(2, moved(active, sources, role)), sources, ...(rest ? { rest } : {}) };
  }
  return { roles };
}

/** How many octaves the songs' moves open a part's filter right now (moves.js). */
const moved = (active, sources, role) => (active.some((a) => a.pos?.moves) ? movedBy(active.map((a) => a.pos?.moves), sources.map((s) => s.share), role, "filter") : 0);

/** The song with the biggest share of a part. */
const loudestSong = (active, sources) => active[sources.reduce((best, s, i) => (best < 0 || s.share > sources[best].share ? i : best), -1)]?.song;

/** The sections' brightness for a part, by each song's share (multiplies a kit's cutoff). */
function sectionBright(active, sources) {
  let acc = 0, w = 0;
  sources.forEach((s, i) => { acc += s.share * Math.log(brightness(active[i])); w += s.share; });
  return w > 0 ? Math.exp(acc / w) : 1;
}

/**
 * The SynthKit sounds a part's songs ask for, loudest first: [{preset, tune,
 * share, inTune?}], one entry per preset (its tune, and whether its strings are
 * in tune, from the loudest song using it).
 * preset "" = songs without a kit (the part's base preset and its params).
 * The players keep the sound they have until another is clearly louder.
 */
export function kitShares(active, role, sources) {
  const by = new Map();
  sources.forEach((s, i) => {
    const kit = active[i].song.tracks[role]?.kit;
    const name = kit?.preset || "";
    const e = by.get(name) || { preset: name, tune: null, share: 0, best: -1, inTune: false };
    e.share += s.share;
    if (s.share > e.best) { e.best = s.share; e.tune = kit?.tune || null; e.inTune = !!active[i].song.inTune; }
    by.set(name, e);
  });
  return [...by.values()].map(({ preset, tune, share, inTune }) => ({ preset, tune, share, ...(inTune ? { inTune } : {}) }))
    .sort((a, b) => b.share - a.share || (a.preset < b.preset ? -1 : a.preset > b.preset ? 1 : 0));
}

/** The sound a part keeps, given what it has now: switches only when another is louder by `margin`. */
export function chooseKit(kits, current, margin = 0.15) {
  if (!kits?.length) return null;
  const cur = kits.find((k) => k.preset === current);
  return cur && cur.share >= kits[0].share - margin ? cur : kits[0];
}

/** The sampled instrument a part plays: the loudest song's choice in that role (null = its synth). */
function leadSample(active, role, sources) {
  let best = -1, out = null;
  sources.forEach((s, i) => { if (s.share > best) { best = s.share; out = active[i].song.tracks[role]?.sample || null; } });
  return out;
}

/** Automation comes whole from the song that's loudest in the role (shapes don't average well). */
function leadAutomation(active, role, sources) {
  let best = -1, out = null;
  sources.forEach((s, i) => { if (s.share > best) { best = s.share; out = active[i].song.tracks[role]?.automation || null; } });
  return out;
}

function blendParams(active, role, sources) {
  const out = {};
  // Text parameters (waveform, model) come from whichever song is loudest in this role.
  let lead = null, best = -1;
  sources.forEach((s, i) => { if (s.share > best) { best = s.share; lead = active[i]; } });
  if (lead && lead.song.tracks[role]) Object.assign(out, lead.song.tracks[role].params);
  // Numbers are averaged by each song's share of the role (by its weight if no song plays the role).
  const useShare = sources.some((s) => s.share > 0);
  const keys = new Set();
  for (const a of active) for (const [k, v] of Object.entries(a.song.tracks[role]?.params || {})) if (typeof v === "number") keys.add(k);
  for (const k of keys) {
    const vals = active.map((a) => {
      const v = a.song.tracks[role]?.params?.[k];
      if (typeof v !== "number") return v;
      if (BRIGHT[role] === k) return v * brightness(a);
      if (role === "pluck" && k === "brightness") return Math.min(1, v * Math.sqrt(brightness(a)));
      return v;
    });
    // Frequencies and rates blend on a log scale, so halfway between 200 Hz and 3200 Hz is 800 Hz.
    const log = LOG_PARAM.test(k) && vals.every((v) => typeof v !== "number" || v > 0);
    let acc = 0, wsum = 0;
    vals.forEach((v, i) => {
      if (typeof v !== "number") return;
      const w = useShare ? sources[i].share : active[i].w;
      if (w <= 0) return;
      acc += w * (log ? Math.log(v) : v);
      wsum += w;
    });
    if (wsum <= 0) continue;
    let v = acc / wsum;
    if (log) v = Math.exp(v);
    const range = lead?.song.morph?.[role]?.[k];
    if (range) v = Math.max(range[0], Math.min(range[1], v));
    out[k] = v;
  }
  return out;
}

/**
 * Harmony state: which song sets key, chords and phrase position.
 * Switches only on a bar line, and only when another song is clearly stronger
 * (hysteresis), so standing on a border doesn't flip the key back and forth.
 */
export class Harmony {
  constructor({ hysteresis = 0.08, phraseBars = 1 } = {}) {
    this.hysteresis = hysteresis;
    this.phraseBars = phraseBars;
    this.id = null;
    this.song = null;
    this.changedAtBar = -1;
    this.lines = {}; // where each part's line sits, {part: {of, range, up, trim}}: decided again when anything in `of` changes (placed)
    this.last = {}; // the last note each part played, {part: {pitch, at, end}} in 16ths: where a slide starts (noteMoves)
    this.parts = {}; // which song each part is playing, {part: {id, phrase, from}}: kept until its phrase ends (partSource)
  }

  update(active, bar) {
    if (!active.length) return false;
    const top = active.reduce((a, b) => (b.w > a.w ? b : a));
    const cur = active.find((a) => a.id === this.id);
    if (this.id === null) { this._set(top, bar); return true; }
    if (bar % this.phraseBars !== 0) return false;
    if (!cur || (top.id !== this.id && top.w > cur.w + this.hysteresis)) { this._set(top, bar); return true; }
    if (cur) this.song = cur.song; // a song may have been edited or replaced
    return false;
  }

  _set(a, bar) { this.id = a.id; this.song = a.song; this.pos = a.pos || null; this.changedAtBar = bar; }

  /** The chord for this bar: from the leading song's current section when it has a form. */
  chordDegree(bar) {
    const p = this.pos?.progression || this.song.progression;
    const i = this.pos ? this.pos.barInSection : bar;
    return p[i % p.length];
  }

  /** This bar's chord as notes, led smoothly from the chord before it (song.js voicedChord). The keys and the pad play these. */
  chordVoices(bar, octave, size) {
    return voicedChord(this.song.key, this.pos?.progression || this.song.progression, this.pos ? this.pos.barInSection : bar, octave, size);
  }

  describe(bar) {
    const k = this.song.key, d = this.chordDegree(bar);
    return { key: keyName(k), chord: chordName(k, d), roman: romanName(k, d), id: this.id, title: this.song.title, section: this.pos ? sectionName(this.pos) : null };
  }
}

/** The shortest phrase, in bars: a part's next turn is drawn for each of these. */
const PHRASE_BARS = 4;
/** A part leaves a song early only when it has almost none of it left (you've walked away). */
const LET_GO = 0.1;
/**
 * Parts that belong together draw together, so they come from the same song
 * when its share allows: the bass with the kick it was written against, the
 * pluck with the lead it answers. The hats may come from another song.
 */
const PICK_SALT = { drums: 1, bass: 1, keys: 2, lead: 3, pluck: 3, texture: 5, hat: 6, open: 6 };

/** Picks the song that plays a part for this phrase, weighted by share: over many phrases each song gets its share of the turns. */
export function pickSource(sources, bar, salt) {
  const r = hash01(Math.floor(bar / PHRASE_BARS), 0, salt);
  let acc = 0;
  for (const s of sources) {
    acc += s.share;
    if (r < acc) return s.id;
  }
  return null;
}

/** The bars a part plays in a section: its verse or chorus notes, or its own for the last chorus. */
function patternOf(track, pos) {
  if (pos?.material !== "B" || !track.patternB || track.free) return track.pattern;
  return track.patternLast && pos.type === "chorus" && pos.isLast && pos.count > 1 ? track.patternLast : track.patternB;
}

/** How long a song's phrases are, in bars: eight when any part is written longer than four. */
export const phraseBars = (song) => (ROLES.some((role) => role !== "drums" && Math.max(song.tracks[role]?.pattern?.length || 0, song.tracks[role]?.patternB?.length || 0) > PHRASE_BARS) ? 2 * PHRASE_BARS : PHRASE_BARS);

/**
 * The song that plays a part now. A part stays with a song until that song's
 * phrase or section ends, however the shares move meanwhile, so no tune is cut
 * in half; then it draws again (pickSource). A free part's phrase is its own loop.
 */
export function partSource(harmony, part, sources, active, bar, salt) {
  const free = (a) => a.song.tracks[part]?.free, phraseLen = (a) => (free(a) ? a.song.tracks[part].pattern.length : phraseBars(a.song));
  const phraseOf = (a, n) => (free(a) ? Math.floor((a.pos ? a.pos.bar : bar) / n) : a.pos ? a.pos.index * 100 + Math.floor(a.pos.barInSection / n) : Math.floor(bar / n));
  const now = harmony.parts[part], i = now ? active.findIndex((a) => a.id === now.id) : -1;
  if (i >= 0 && sources[i].share >= LET_GO) {
    const n = phraseLen(active[i]);
    if (bar >= now.from && bar < now.from + n && phraseOf(active[i], n) === now.phrase) return now.id;
  }
  const id = pickSource(sources, bar, salt), a = active.find((x) => x.id === id);
  harmony.parts[part] = a ? { id, phrase: phraseOf(a, phraseLen(a)), from: bar } : null;
  return id;
}

/**
 * Where a part's line sits on `sound`: how many octaves it moves (up) and the
 * level change that needs (trim; only the bass's, whose sounds differ most).
 * `line()` gives its notes; it's asked again only when something in `of` changes.
 */
function placed(harmony, part, of, sound, line) {
  const was = harmony.lines[part];
  if (was && was.of.length === of.length && was.of.every((x, i) => x === of[i])) return was;
  const range = soundRange(part, sound), notes = range ? line() : [], up = range ? settle(part, notes, range).up : 0;
  return (harmony.lines[part] = { of, range, up, trim: part === "bass" ? lineTrim(notes, up, range) : 0 });
}

/** This bar's chord for the keys or the pad on `sound`: a progression's chords all move by the same octaves, so each keeps its voicing and they lead into each other. */
function placedChord(harmony, part, bar, octave, size, sound) {
  const progression = harmony.pos?.progression || harmony.song.progression, { key } = harmony.song;
  const { up } = placed(harmony, part, [progression, key, octave, size, sound, bar >> 2], sound, () => chordLine(key, progression, octave, size));
  return { notes: harmony.chordVoices(bar, octave, size).map((n) => n + 12 * up), up };
}
/** The chord the pad holds this bar, on the sound it's playing (as stepEvents' `sounds`; by default the one the harmony's song asks for). */
export function padChord(harmony, bar, sound = FROM_MIX) {
  return placedChord(harmony, "pad", bar, ...PAD_VOICING, padSound(harmony, sound)).notes;
}
const padSound = ({ song: { pad } }, sound) => (sound !== FROM_MIX ? sound : pad?.sample ? sampled(pad.sample) : pad?.kit?.preset || "");
/** What a note of the pad does this bar (the song's pad.moves), as an event's `bends`: `notes` is the chord it's holding (padChord). */
export function padBends(harmony, bar, notes, sound = FROM_MIX) {
  const { moves } = harmony.song.pad || {}, at = harmony.pos ? harmony.pos.barInSection : bar, move = moves?.[at % moves.length];
  return move && bendReach("pad", padSound(harmony, sound)) ? chordBends(harmony, bar, move, notes, PAD_VOICING[0], 0, 16) : [];
}

// ---------- slides and bends (bends.js plays them)

/** The longest rest a slide reaches back over, in 16ths: any longer and the note starts fresh. */
const SLIDE_OVER = 4;
/** The highest a bend may take a part whose sound has no measured range. */
const BEND_TOP = 86;

/**
 * What a note does besides sounding, as [[16ths after it starts, semitones from
 * it], ...], or null. `steps(x)` is how many semitones x scale steps from it
 * are, in the chord it's played over. A slide starts from the note this part
 * really played before it, wherever that came from (another beacon's song, an
 * octave away), and only if that was near enough. The whole
 * move stays between `low` (for the bass, ranges.js bendFloor) and `top`, or the
 * note plays plain. `out`: the song is about to
 * step up into a bigger section, so a note's `turn` replaces its `bend`.
 */
function noteMoves(harmony, role, ev, note, tick, reach, low, top, out, steps) {
  const  was = harmony.last[role], own = (out && ev.turn) || ev.bend;
  let pts = reach && own ? own.map(([at, d]) => [at, steps(d)]) : [];
  if (note < low || pts.some(([, x]) => Math.abs(x) > reach || note + x > top || note + x < low)) pts = [];
  if (reach && note >= low && ev.slide && was && was.pitch >= low && was.at < tick && tick - was.end <= SLIDE_OVER && (!pts.length || pts[0][0] >= ev.slide)) {
    const from = was.pitch - note;
    if (from && Math.abs(from) <= reach) pts = [[0, from], [ev.slide, 0], ...pts];
  }
  harmony.last[role] = { pitch: note + (pts.length ? pts.at(-1)[1] : 0), at: tick, end: tick + ev.g };
  return pts.length ? pts : null;
}

/**
 * What one note of a chord does while the others hold, as an event's `bends`.
 * `move` is {tone, bend}: the chord's root, third, fifth or seventh (tone 0 to
 * 3) moves by scale steps; or {to: 16ths}: one note glides into the next bar's
 * chord at the end of this one. The chord starts on `step` and lasts `gate`.
 */
function chordBends(harmony, bar, move, notes, octave, step, gate) {
  const { key } = harmony.song, pos = harmony.pos, progression = pos?.progression || harmony.song.progression, i = pos ? pos.barInSection : bar;
  if (move.to) {
    if (step + gate < 15 || (pos && i + 1 >= pos.bars)) return []; // it doesn't reach the next chord, or the next section has its own
    const now = harmony.chordVoices(bar, octave, notes.length), next = voicedChord(key, progression, i + 1, octave, notes.length);
    let best = -1, least = 3;
    next.forEach((n, k) => { const by = Math.abs(n - now[k]); if (by && by <= least && by < 3) { least = by; best = k; } }); // the smallest step, the higher note when two are as small
    return best < 0 ? [] : [{ note: notes[best], pts: [[Math.max(0, 16 - step - move.to), 0], [16 - step, next[best] - now[best]]] }];
  }
  if (!move.bend) return [];
  const chord = harmony.chordDegree(bar), d = 2 * (move.tone || 0), own = chordTone(key, chord, d, octave), k = notes.findIndex((n) => (n - own) % 12 === 0);
  if (k < 0) return [];
  const pts = move.bend.map(([at, x]) => [at, chordTone(key, chord, d + x, octave) - own]);
  // Never more than a whole step, and never to rub a half step against a note that holds.
  const clash = ([, x]) => Math.abs(x) > 2 || (x && notes.some((n, j) => j !== k && [1, 11].includes((((notes[k] + x - n) % 12) + 12) % 12)));
  return pts.some(clash) ? [] : [{ note: notes[k], pts }];
}

/**
 * The notes for one 16th step.
 * Returns [{role, id, voice?, notes: [midi], vel, gate, late?}]: gate in steps
 * from the step itself, late in steps after it (swing). Every part is late by
 * the same amount, so the parts stay together between a swung song and a
 * straight one. `sounds` is what the parts are playing right now, {part: a
 * preset name, or ranges.js sampled()}: a part's line moves whole, by octaves,
 * into that sound's range (lift), the bass with the level change that keeps it
 * as loud (trim, dB); `sounds.inTune`: whether the plucked strings are in tune
 * (the songs say, unless a player can't tune them). A note that moves has `bends`, [{note, pts: [[16ths
 * after it starts, semitones], ...]}], or `vib` (vibrato's depth in semitones).
 */
export function stepEvents(active, mix, harmony, bar, step, sounds = {}) {
  const byId = new Map(active.map((a) => [a.id, a.song]));
  const posOf = new Map(active.map((a) => [a.id, a.pos]));
  const key = harmony.song.key;
  const chordDeg = harmony.chordDegree(bar);
  const events = [];
  ROLES.forEach((role) => {
    const m = mix.roles[role];
    if (m.gain <= 0.001 || m.rest) return;
    if (role === "drums") {
      DRUM_VOICES.forEach((voice) => {
        const id = partSource(harmony, voice, m.sources, active, bar, PICK_SALT[voice] ?? PICK_SALT.drums);
        const v = id && drumHit(byId.get(id).tracks.drums, posOf.get(id), voice, step);
        if (v) events.push({ role, id, voice, notes: [], vel: v, gate: 1 });
      });
      return;
    }
    const id = partSource(harmony, role, m.sources, active, bar, PICK_SALT[role]);
    if (!id) return;
    const song = byId.get(id), pos = posOf.get(id);
    const t = song.tracks[role];
    const pat = patternOf(t, pos);
    const patBar = (!pos ? bar : t.free ? pos.bar : pos.barInSection) % pat.length, barPat = pat[patBar];
    const solo = pos?.solo, ev = solo ? soloNote(solo, role, step, barPat && barPat[step]) : barPat && barPat[step];
    if (!ev) return;
    const lift = role === "lead" && (t.lift ?? 1) && pos?.type === "chorus" && pos.isLast && pos.count > 1 ? 1 : 0; // last chorus: lead up an octave
    const asked = sounds[role] ?? FROM_MIX, sound = asked === FROM_MIX ? mixSound(m) : asked, reach = bendReach(role, sound, sounds.inTune ?? !!chooseKit(m.kits, "")?.inTune);
    if (role === "keys") {
      const { notes, up } = placedChord(harmony, role, bar, Math.round(m.params.octave ?? 4), Math.round(m.params.voicing ?? 3), sound), e = { role, id, notes, vel: ev.v, gate: ev.g };
      if (up) e.lift = up;
      const bends = (ev.bend || ev.to) && reach ? chordBends(harmony, bar, ev, notes, Math.round(m.params.octave ?? 4), step, ev.g) : [];
      if (bends.length) e.bends = bends;
      events.push(e);
    } else {
      const own = solo && step >= solo.at ? ev.d : changedStep(changesAt(t, pos ? pos.bar : bar), patBar, step, ev.d), d = t.free ? homeStep(own, chordDeg) : own;
      const tone = (x) => chordTone(key, chordDeg, d + x, partOctave(song, role) + (ev.o || 0) + lift), written = tone(0);
      const stepSec = 15 / targetTempo(active), progression = harmony.pos?.progression || harmony.song.progression, chordAt = harmony.pos ? harmony.pos.barInSection : bar;
      // Where a line sits depends on how its bars meet the chords'. The bass asks every bar, since its tempo may be moving; the others every fourth, in case the song is being edited.
      const turn = role === "bass" ? bar : (((patBar - chordAt) % gcd(pat.length, progression.length)) + pat.length * progression.length) % gcd(pat.length, progression.length);
      const at = placed(harmony, role, [t, pat, progression, key, partOctave(song, role) + lift, sound, turn, role === "bass" ? 0 : bar >> 2], sound, () => partLine(role, t, pat, progression, key, partOctave(song, role) + lift, stepSec, patBar, chordAt));
      const heard = (role === "bass" ? written : foldIntoRange(role, written)) + 12 * at.up;
      const e = { role, id, notes: [role === "bass" ? noteInRange(at.range, heard, ev.g * 0.95 * stepSec) : heard], vel: ev.v, gate: ev.g };
      if (at.up) e.lift = at.up;
      if (at.trim) e.trim = at.trim;
      const low = role === "bass" && at.range ? bendFloor(at.range) : 0, pts = noteMoves(harmony, role, ev, e.notes[0], bar * 16 + step, reach, low, at.range?.high ?? BEND_TOP, !!pos?.fill && !solo, (x) => tone(x) - written);
      if (pts) e.bends = [{ note: e.notes[0], pts }];
      if (ev.vib && reach && e.notes[0] >= low) e.vib = ev.vib;
      events.push(e);
    }
  });
  const late = step % 2 ? swingOf(active) : 0;
  if (late) for (const e of events) e.late = late;
  return events;
}

/**
 * One drum voice at one step, shaped by the song's section: fewer hats and no
 * kick when energy is low, a half-time feel in a bridge, a snare fill into a
 * bigger section, and a crash at the top of a chorus.
 */
export function drumHit(track, pos, voice, step) {
  if (!track) return 0;
  const pat = pos?.material === "B" && track.patternB ? track.patternB : track.pattern;
  let v = pat?.[voice]?.[step] || 0;
  if (!pos?.shaped) return v;
  if (pos.solo && step >= pos.solo.at) return soloDrum(pos.solo, voice, step);
  const e = pos.energy;
  const lastBar = pos.barInSection === pos.bars - 1;
  if (pos.fill && lastBar && !pos.solo && step >= 12) {
    // Fill: a rising snare run over the last beat, nothing else.
    return voice === "snare" ? 0.4 + 0.15 * (step - 12) : voice === "kick" && step === 12 ? 0.8 : 0;
  }
  if (pos.barInSection === 0 && step === 0 && pos.type === "chorus") {
    if (voice === "open") return 0.95; // crash
    if (voice === "kick") return 1;
  }
  if (pos.feel === "half") {
    if (voice === "kick") return step === 0 ? 0.9 : step === 10 && v ? 0.7 : 0;
    if (voice === "snare") return step === 8 ? 0.85 : 0;
    if (voice === "clap" || voice === "open") return 0;
  }
  if (voice === "kick" && e < 0.28) return 0;
  if (voice === "kick") return v * (pos.kick ?? 1); // softer where little else plays (sparse.js)
  if (voice === "hat" && v && step % 4 !== 0 && hash01(step, pos.barInSection % 4, 11) > (e - 0.15) * 1.8) return 0;
  if (voice === "open" && e < 0.45) return 0;
  if (voice === "clap" && e < 0.55) return 0;
  if (voice === "snare" && v < 0.5 && e < 0.5) return 0; // ghost notes only when busy
  return v;
}

/** How late the blend's off-beat 16ths come, in steps: the weighted average of the songs' swing. */
export function swingOf(active) {
  let s = 0, w = 0;
  for (const a of active) { s += a.w * (a.song.swing || 0); w += a.w; }
  return w > 0 ? s / w : 0;
}

/** Tempo the blend is heading for: the weighted average of the songs' tempos. */
export function targetTempo(active) {
  let s = 0, w = 0;
  for (const a of active) { s += a.w * a.song.bpm; w += a.w; }
  return w > 0 ? s / w : 110;
}
