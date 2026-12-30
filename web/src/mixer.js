// Song blending, with no audio: turns beacon weights and songs into the
// parameters and notes for one step. The audio engine plays what this
// returns, and the tests check it directly.

import { ROLES, chordTone, voicedChord, chordName, romanName, keyName, hash01 } from "./song.js";
import { sectionName } from "./form.js";
import { bassDepth } from "./kitsounds.js";

const LOG_PARAM = /cutoff|tone|tune|rate|amount/;
/** The octave each part's notes count from. */
const ROLE_OCTAVE = { bass: 2, lead: 4, pluck: 4, texture: 3 };
/** A song's octave for a part: older songs (no realOctaves) wrote lead and pluck notes one octave high. */
export const partOctave = (song, role) => ROLE_OCTAVE[role] - (!song.realOctaves && (role === "lead" || role === "pluck") ? 1 : 0);
// Lowest and highest MIDI note a part may play; notes outside fold in by
// octaves. A bass above G3 stops sounding like a bass, and a lead above D6
// turns piercing.
const ROLE_RANGE = { bass: [28, 55], lead: [52, 86], pluck: [48, 91] };
export function foldIntoRange(role, midi) {
  const r = ROLE_RANGE[role];
  if (!r) return midi;
  while (midi > r[1]) midi -= 12;
  while (midi < r[0]) midi += 12;
  return midi;
}
/**
 * How low a bass may sound. Many bass sounds play one or two octaves under the
 * written note, and there a short note is over after two or three waves: it's
 * heard as a pop, and a riff as a stutter. A note whose lowest strong tone is
 * under LOW_HZ must last LOW_WAVES waves, and none may go under FLOOR_HZ.
 */
export const LOW_HZ = 41, FLOOR_HZ = 27, LOW_WAVES = 3.5;
/** stepEvents' `bass`: the sound the mix asks for, or a recorded one (those play the written note). */
export const BASS_FROM_MIX = "*", BASS_SAMPLED = "sample";

/** How many octaves up a note has to go, on a sound `down` octaves under what's written. */
export function noteLift(midi, down, seconds) {
  let up = 0;
  while (up < down) {
    const hz = 440 * Math.pow(2, (midi - 69) / 12 + up - down);
    if (hz >= LOW_HZ || (hz >= FLOOR_HZ && hz * seconds >= LOW_WAVES)) break;
    up++;
  }
  return up;
}

/**
 * How many octaves up a whole bass line has to go so that none of its notes is
 * too low: the line moves together, so its shape stays. `pattern` and
 * `progression` start at bars `at` and `chordAt`; `stepSec` is a 16th's length.
 */
export function lineLift(pattern, progression, key, octave, down, stepSec, at = 0, chordAt = 0) {
  let up = 0;
  for (let b = 0; b < pattern.length * progression.length && up < down; b++) {
    const bar = pattern[(at + b) % pattern.length], chord = progression[(chordAt + b) % progression.length];
    (bar || []).forEach((ev) => {
      if (ev) up = Math.max(up, noteLift(foldIntoRange("bass", chordTone(key, chord, ev.d, octave + (ev.o || 0))), down, ev.g * 0.95 * stepSec));
    });
  }
  return up;
}

/** The sound the blend's bass asks for, as stepEvents' `bass`. */
export const mixBass = (m) => (m.sample ? BASS_SAMPLED : chooseKit(m.kits, "")?.preset ?? "");

const DRUM_VOICES = ["kick", "snare", "hat", "open", "clap"];
/** Params that follow a section's energy: brighter in a chorus, darker in a breakdown. */
const BRIGHT = { bass: "filter.cutoff", keys: "filter.cutoff", lead: "filter.cutoff", texture: "filter.cutoff" };

/** How much this song plays `role` in its current section (1 without a form). */
const layer = (a, role) => a.pos?.shaped ? a.pos.layers[role] ?? 1 : 1;
/** Filter brightness for a song's current energy, relative to its own average. */
const brightness = (a) => a.pos?.shaped ? Math.pow(2, Math.max(-1.2, Math.min(0.6, (a.pos.energy - (a.song.energy ?? 0.5)) * 1.6))) : 1;

/**
 * Blends the active songs' tracks.
 * `active` is [{id, w, song, pos?}], weights summing to 1; `pos` (from
 * form.js songPosition) is where each song is, and its section decides how
 * much of each part plays and how bright it is.
 * Returns {roles: {role: {gain, params, sources: [{id, share}]}}}.
 */
export function blend(active) {
  const roles = {};
  for (const role of ROLES) {
    let gain = 0;
    const sources = [];
    for (const a of active) {
      const t = a.song.tracks[role];
      const lvl = t ? t.level * layer(a, role) : 0;
      gain += a.w * lvl;
      sources.push({ id: a.id, share: a.w * lvl });
    }
    const total = sources.reduce((s, x) => s + x.share, 0);
    for (const s of sources) s.share = total > 0 ? s.share / total : 0;
    roles[role] = { gain, params: blendParams(active, role, sources), automation: leadAutomation(active, role, sources), sample: leadSample(active, role, sources), kits: kitShares(active, role, sources), bright: sectionBright(active, sources), sources };
  }
  return { roles };
}

/** The sections' brightness for a part, by each song's share (multiplies a kit's cutoff). */
function sectionBright(active, sources) {
  let acc = 0, w = 0;
  sources.forEach((s, i) => { acc += s.share * Math.log(brightness(active[i])); w += s.share; });
  return w > 0 ? Math.exp(acc / w) : 1;
}

/**
 * The SynthKit sounds a part's songs ask for, loudest first: [{preset, tune,
 * share}], one entry per preset (its tune from the loudest song using it).
 * preset "" = songs without a kit (the part's base preset and its params).
 * The players keep the sound they have until another is clearly louder.
 */
export function kitShares(active, role, sources) {
  const by = new Map();
  sources.forEach((s, i) => {
    const kit = active[i].song.tracks[role]?.kit;
    const name = kit?.preset || "";
    const e = by.get(name) || { preset: name, tune: null, share: 0, best: -1 };
    e.share += s.share;
    if (s.share > e.best) { e.best = s.share; e.tune = kit?.tune || null; }
    by.set(name, e);
  });
  return [...by.values()].map(({ preset, tune, share }) => ({ preset, tune, share }))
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
    this.bassLift = null; // {song, bar, sound, up}: decided once a bar (stepEvents)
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

/** How long a part stays with one song before another may take it over, in bars: a whole phrase, so tunes arrive in one piece. */
const PHRASE_BARS = 4;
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

/**
 * The notes for one 16th step.
 * Returns [{role, id, voice?, notes: [midi], vel, gate, late?}]: gate in steps
 * from the step itself, late in steps after it (swing). Every part is late by
 * the same amount, so the parts stay together between a swung song and a
 * straight one. `bass` is the sound the bass is playing right now (a preset
 * name, or BASS_SAMPLED): when it would sound too low, the line comes up by
 * octaves (lift), with the level change that keeps it as loud (trim, dB).
 */
export function stepEvents(active, mix, harmony, bar, step, bass = BASS_FROM_MIX) {
  const byId = new Map(active.map((a) => [a.id, a.song]));
  const posOf = new Map(active.map((a) => [a.id, a.pos]));
  const key = harmony.song.key;
  const chordDeg = harmony.chordDegree(bar);
  const events = [];
  ROLES.forEach((role) => {
    const m = mix.roles[role];
    if (m.gain <= 0.001) return;
    if (role === "drums") {
      DRUM_VOICES.forEach((voice) => {
        const id = pickSource(m.sources, bar, PICK_SALT[voice] ?? PICK_SALT.drums);
        const v = id && drumHit(byId.get(id).tracks.drums, posOf.get(id), voice, step);
        if (v) events.push({ role, id, voice, notes: [], vel: v, gate: 1 });
      });
      return;
    }
    const id = pickSource(m.sources, bar, PICK_SALT[role]);
    if (!id) return;
    const song = byId.get(id), pos = posOf.get(id);
    const t = song.tracks[role];
    const pat = pos?.material === "B" && t.patternB ? t.patternB : t.pattern;
    const barPat = pat[(pos ? pos.barInSection : bar) % pat.length];
    const ev = barPat && barPat[step];
    if (!ev) return;
    const lift = role === "lead" && (t.lift ?? 1) && pos?.type === "chorus" && pos.isLast && pos.count > 1 ? 1 : 0; // last chorus: lead up an octave
    if (role === "keys") {
      const oct = Math.round(m.params.octave ?? 4);
      events.push({ role, id, notes: harmony.chordVoices(bar, oct, Math.round(m.params.voicing ?? 3)), vel: ev.v, gate: ev.g });
    } else {
      const midi = foldIntoRange(role, chordTone(key, chordDeg, ev.d, partOctave(song, role) + (ev.o || 0) + lift));
      const e = { role, id, notes: [midi], vel: ev.v, gate: ev.g };
      events.push(e);
      if (role !== "bass") return;
      const sound = bass === BASS_FROM_MIX ? mixBass(m) : bass, depth = sound === BASS_SAMPLED ? [0, 0, 0] : bassDepth(sound), was = harmony.bassLift;
      if (was?.song !== song || was.bar !== bar || was.sound !== sound) {
        const up = lineLift(pat, harmony.pos?.progression || harmony.song.progression, key, partOctave(song, role), depth[0], 15 / targetTempo(active), pos ? pos.barInSection : bar, harmony.pos ? harmony.pos.barInSection : bar);
        harmony.bassLift = { song, bar, sound, up };
      }
      const up = harmony.bassLift.up;
      if (up) { e.notes[0] += 12 * up; e.lift = up; e.trim = depth[up]; }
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
  const e = pos.energy;
  const lastBar = pos.barInSection === pos.bars - 1;
  if (pos.fill && lastBar && step >= 12) {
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
