// Mix effects: what the blend tells SynthKit's mix effects (jam::MixFx) to do.
// The whole mix goes through one chain: parts duck after each kick, one reverb
// and one tempo-synced echo are shared by every part, then a gentle bus
// compressor and a limiter. The app has the same rules (scripts/beacon/mix_fx.gd,
// checked by tests/mix_fx_check against tests/fixtures/mix_fx.json).
//
// It's all song data. How much of a part goes to the reverb and the echo is its
// own "reverb.send" and "delay.send" (track.params, so Remix's Space moves it
// too). The rest comes from the song's family, unless the song says otherwise:
//   song.fx = { duck: dB, reverb: {time: seconds, amount, predelay: ms}, echo: {time: beats, feedback, amount},
//     tone: {low, high},              // dB, shelves on the whole mix
//     drums: {style, amount},         // the drums' and the bass's own compressor and warmth
//     bassComp: {style, amount},      //   (songmix.js STYLES), amount 0..1
//     out: dB,                        // the whole song up or down, so songs come out alike
//     parts: { <part>: {trim, sampled, peak, sampledPeak, eq: {cut, freq, mid, q, room, low, lowFreq}} },  // eq: clarity.js
//     dip: {amount: dB, freq, release: ms},   // the bass's lows make way under each kick (lowend.js)
//     bass: "normal" | "heavy", front: "<part>" }   // in words, for people; the numbers above do it
// (every field optional; amount 1 = as usual, 0 = none). In `parts`, trim is dB on the
// part, sampled is dB more while its recorded instrument plays, and the peaks are how
// loud the part's sound usually peaks at level 1 (dB), which its compressor works
// from. Songs made since 2026-12-30 have all of it (songmix.js chooseMix); older
// songs have none, and play as they did.
//
// All of that stays put. What changes over bars (a reverb that swells, lows that
// thin out, an echo thrown on the last notes) is written as moves, in song.fx.moves
// and form[i].moves: src/moves.js. They work on the sends, the mix's low and high
// shelf, and each part's own EQ (flat otherwise: SynthKit's part_eq).

import { ROLES } from "./song.js";
import { STYLES, REVERB_SEND, ECHO_SEND, partGain } from "./songmix.js";
import { MOVES, movedBy } from "./moves.js";

/** The mix effects' inputs, in order. */
export const FX_PARTS = [...ROLES, "pad"];
/** Input 7: instruments played live over the beacon music (the app only). */
export const LIVE_INPUT = 7;

/** Always on: lands the grid songs near -14 LUFS (median) and holds true peaks at or under -1 dB (bright, dense drums reach about 0.5 dB past the ceiling between samples). */
export const MASTER = {
  "mix.bypass": 0, "out.gain": 8, "limit.on": 1, "limit.ceiling": -1.7, "limit.release": 120,
};
/** Glue, about 2 dB at the loudest moments; off with the Effects switch. A song's own tone never adds treble: parts are already near the never-shrill limit. */
export const GLUE = { "comp.on": 1, "comp.threshold": -18, "comp.ratio": 2, "comp.attack": 30, "comp.release": 250, "comp.makeup": 0 };

/** Each family's room, echo and pumping: reverb seconds, echo beats and feedback, duck dB. */
export const FAMILY_FX = {
  song: { reverb: 2, echo: 0.75, feedback: 0.3, duck: 0 },
  groove: { reverb: 1, echo: 0.75, feedback: 0.3, duck: 3 },
  journey: { reverb: 2.5, echo: 0.75, feedback: 0.35, duck: 2.5 },
  ambient: { reverb: 5, echo: 1.5, feedback: 0.35, duck: 0 },
};
export { REVERB_SEND, ECHO_SEND };
/** The pad has no track of its own in a song, so its sends are here. */
export const PAD_SEND = { "reverb.send": 0.4, "delay.send": 0 };
/** Parts that dip after the kick: the synths, not the bass or the drums. */
export const DUCKED = ["keys", "lead", "pluck", "texture", "pad"];
/** Drums quieter than this in the mix duck less, down to nothing when they're silent. */
const DUCK_DRUMS = 0.04;

/** The echo times SynthKit offers, in beats (echo.time is the index). */
export const ECHO_BEATS = [0.25, 0.5, 0.75, 1, 1.5, 2];
export const QUALITY = { full: 0, web: 1, phone: 2 };

const num = (v, d, lo, hi) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);

/** One song's effects: its family's, with the song's own settings over them. */
export function songFx(song) {
  const f = FAMILY_FX[song?.family] || FAMILY_FX.song, x = song?.fx || {}, r = x.reverb || {}, e = x.echo || {};
  const beats = num(e.time, f.echo, 0.25, 2);
  let time = 0;
  ECHO_BEATS.forEach((b, i) => { if (Math.abs(b - beats) < Math.abs(ECHO_BEATS[time] - beats)) time = i; });
  return {
    duck: num(x.duck, f.duck, 0, 12),
    reverbTime: num(r.time, f.reverb, 0.3, 10), reverbAmount: num(r.amount, 1, 0, 2), predelay: num(r.predelay, 18, 0, 100),
    echoTime: time, feedback: num(e.feedback, f.feedback, 0, 0.7), echoAmount: num(e.amount, 1, 0, 2),
    low: num(x.tone?.low, 0, -6, 3), high: num(x.tone?.high, 0, -6, 3), out: num(x.out, 0, -12, 6),
  };
}

/**
 * A part's own EQ for a blend, each song's by its share of the part: {cut, freq,
 * lowFreq: Hz, q, mid, low: dB}. `room` counts by how much of its lead is playing (`lead`, 0 to 1), so a
 * part steps back at the lead's pitch only while there is one.
 */
function partEq(active, by, role, lead) {
  const sum = { cut: 0, mid: 0, low: 0, at: 0, atW: 0, q: 0, lowAt: 0, lowW: 0 };
  let w = 0;
  active.forEach((a, i) => {
    const eq = a.song.fx?.parts?.[role]?.eq || {}, k = by[i], mid = num(eq.mid, 0, -12, 3), room = num(eq.room, 0, -12, 0), low = num(eq.low, 0, -12, 3);
    w += k;
    sum.cut += k * Math.log(num(eq.cut, 20, 20, 1000));
    sum.mid += k * (mid + lead * room);
    sum.low += k * low;
    // A frequency counts by how much is asked for there.
    sum.at += k * (Math.abs(mid) + Math.abs(room)) * Math.log(num(eq.freq, 1000, 40, 8000));
    sum.atW += k * (Math.abs(mid) + Math.abs(room));
    sum.q += k * (Math.abs(mid) + Math.abs(room)) * Math.log(num(eq.q, 0.7, 0.3, 4));
    sum.lowAt += k * Math.abs(low) * Math.log(num(eq.lowFreq, 110, 40, 400));
    sum.lowW += k * Math.abs(low);
  });
  if (!(w > 0)) return { cut: 20, mid: 0, low: 0, freq: 1000, q: 0.7, lowFreq: 110 };
  return { cut: Math.exp(sum.cut / w), mid: sum.mid / w, low: sum.low / w, freq: sum.atW > 0 ? Math.exp(sum.at / sum.atW) : 1000, q: sum.atW > 0 ? Math.exp(sum.q / sum.atW) : 0.7, lowFreq: sum.lowW > 0 ? Math.exp(sum.lowAt / sum.lowW) : 110 };
}

/**
 * The bass's lows making way under each kick, each song's by its share of the bass:
 * {amount: dB, freq: Hz, release: ms}. None while the drums are silent.
 */
function lowDip(active, mix) {
  const shares = mix.roles.bass?.sources?.map((s) => s.share), by = shares?.some((s) => s > 0) ? shares : active.map((a) => a.w);
  let w = 0, amount = 0, freq = 0, release = 0;
  active.forEach((a, i) => {
    const d = a.song.fx?.dip, k = by[i] * num(d?.amount, 0, 0, 12);
    w += by[i];
    amount += k;
    freq += k * Math.log(num(d?.freq, 120, 60, 300));
    release += k * Math.log(num(d?.release, 100, 20, 1000));
  });
  if (!(amount > 0)) return { amount: 0, freq: 120, release: 100 };
  return { amount: (amount / w) * Math.min(1, (mix.roles.drums?.gain || 0) / DUCK_DRUMS), freq: Math.exp(freq / amount), release: Math.exp(release / amount) };
}

/** How much of the songs' leads plays now, against what they'd have in full (1 by about half). */
function leadPlaying(active, mix) {
  const full = active.reduce((n, a) => n + a.w * num(a.song.tracks?.lead?.level, 0, 0, 1) * partGain(a.song, "lead"), 0), m = mix.roles.lead;
  return full > 0 && m && !m.rest ? Math.min(1, (2 * (m.gain || 0)) / full) : 0;
}

/** The parts with a compressor and warmth of their own, and the song.fx field that sets them. */
const PART_COMP = { drums: "drums", bass: "bassComp" };

/**
 * A part's own compressor and warmth for a blend: each song's style by how much of
 * the part it plays. The threshold follows the part's level in the mix, so walking
 * away from a beacon turns its drums down without changing how they're compressed.
 */
function partComp(active, mix, role, sampled) {
  const m = mix.roles[role] || {}, sum = { under: 0, ratio: 0, attack: 0, release: 0, makeup: 0 };
  let all = 0, styled = 0, wet = 0, drive = 0, peaks = 0;
  for (const a of active) {
    const level = a.w * num(a.song.tracks?.[role]?.level, 0, 0, 1), c = a.song.fx?.[PART_COMP[role]], style = STYLES[role][c?.style], p = a.song.fx?.parts?.[role] || {};
    all += level;
    if (!style) continue;
    const amount = level * num(c.amount, 1, 0, 1), k = amount * style.mix;
    // What it would peak at with the synth or the recorded instrument that's playing.
    const peak = sampled ? num(p.sampledPeak, num(p.peak, 0, -40, 40), -40, 40) + num(m.sampledTrim, 0, -24, 24) : num(p.peak, 0, -40, 40);
    wet += k;
    drive += amount * style.drive;
    peaks += amount * peak;
    for (const id of Object.keys(sum)) sum[id] += k * style[id];
    styled += amount;
  }
  const on = wet > 0.001 * all;
  if (!(styled > 0)) return { on: 0, threshold: -24, ratio: 3, attack: 20, release: 120, makeup: 0, mix: 1, drive: 0 };
  const now = peaks / styled + 20 * Math.log10(Math.max(m.gain || 0, 1e-4)), of = (id) => (wet > 0 ? sum[id] / wet : 0);
  return {
    on: on ? 1 : 0, threshold: on ? Math.max(-60, Math.min(0, now - of("under"))) : -24, ratio: on ? of("ratio") : 3, attack: on ? of("attack") : 20,
    release: on ? of("release") : 120, makeup: on ? of("makeup") : 0, mix: on ? wet / all : 1,
    drive: Math.min(1, drive / all / 8 / 10 ** (now / 20)),
  };
}

/**
 * SynthKit's mix settings for a blend. `active` and `mix` are the mixer's
 * ([{w, song}], blend()); `sampled` says which parts play a recorded instrument
 * now ({role: true}). Settings move by each song's weight, times on a log
 * scale, so walking between beacons turns one room into the other. The echo's
 * note value comes whole from the loudest song.
 */
export function mixFx(active, mix, { sampled = {}, effects = true, pumping = true, quality = QUALITY.full } = {}) {
  const out = { ...MASTER, ...GLUE, "mix.quality": quality };
  if (!effects) out["comp.on"] = 0;
  let w = 0, duck = 0, time = 0, room = 0, echo = 0, fb = 0, low = 0, high = 0, level = 0, top = null, best = -1;
  const moves = active.map((a) => a.pos?.moves), anyMoves = moves.some(Boolean), whole = (i, what) => (moves[i]?.all?.[what] ?? (what === "reverb" || what === "echo" ? 1 : 0));
  active.forEach((a, i) => {
    const f = songFx(a.song);
    w += a.w;
    duck += a.w * f.duck;
    time += a.w * Math.log(f.reverbTime);
    room += a.w * f.reverbAmount * whole(i, "reverb");
    echo += a.w * f.echoAmount * whole(i, "echo");
    fb += a.w * f.feedback;
    low += a.w * (f.low + whole(i, "low"));
    high += a.w * (f.high + whole(i, "high"));
    level += a.w * f.out;
    if (a.w > best) { best = a.w; top = f; }
  });
  if (!(w > 0)) { w = 1; time = Math.log(FAMILY_FX.song.reverb); top = songFx(null); }
  out["duck.depth"] = effects && pumping ? (duck / w) * Math.min(1, (mix.roles.drums?.gain || 0) / DUCK_DRUMS) : 0;
  out["reverb.time"] = Math.exp(time / w);
  out["reverb.predelay"] = top.predelay; // whole, from the loudest song: it can't glide
  out["echo.time"] = top.echoTime;
  out["echo.feedback"] = fb / w;
  out["out.gain"] += level / w; // the balance and the level stay when the effects are off
  out["eq.low"] = effects ? Math.max(-12, Math.min(3, low / w)) : 0;
  out["eq.high"] = effects ? Math.max(-12, Math.min(3, high / w)) : 0;
  const lead = effects ? leadPlaying(active, mix) : 0;
  FX_PARTS.forEach((role, i) => {
    const p = role === "pad" ? PAD_SEND : mix.roles[role]?.params || {};
    const kind = role === "drums" || role === "bass" ? role : sampled[role] ? "sampled" : "synth";
    // The part's own moves, each song's by how much of the part it plays.
    const shares = mix.roles[role]?.sources?.map((s) => s.share), by = shares?.some((s) => s > 0) ? shares : active.map((a) => a.w);
    const move = (what) => (anyMoves && effects ? movedBy(moves, by, role, what) : MOVES[what][2]);
    out[`part${i}.reverb`] = effects ? Math.min(1, num(p["reverb.send"], 0, 0, 1) * REVERB_SEND[kind] * (room / w) * move("reverb")) : 0;
    out[`part${i}.echo`] = effects ? Math.min(1, num(p["delay.send"], 0, 0, 1) * ECHO_SEND[kind] * (echo / w) * move("echo")) : 0;
    const eq = partEq(effects ? active : [], by, role, lead);
    out[`part${i}.eq_low_cut`] = Math.max(eq.cut, move("cut"));
    out[`part${i}.eq_mid_freq`] = eq.freq;
    out[`part${i}.eq_mid_q`] = eq.q;
    out[`part${i}.eq_mid`] = Math.max(-12, Math.min(3, eq.mid + move("mid")));
    out[`part${i}.eq_low_freq`] = eq.lowFreq;
    out[`part${i}.eq_low`] = Math.max(-12, Math.min(3, eq.low + move("low")));
    out[`part${i}.eq_high`] = move("high");
    if (role === "bass") {
      const dip = lowDip(effects ? active : [], mix);
      out[`part${i}.low_duck`] = dip.amount;
      out[`part${i}.low_duck_freq`] = dip.freq;
      out[`part${i}.low_duck_release`] = dip.release;
    }
    out[`part${i}.duck`] = DUCKED.includes(role) ? 1 : 0;
    if (!PART_COMP[role]) return;
    const c = partComp(effects ? active : [], mix, role, !!sampled[role]);
    out[`part${i}.comp`] = c.on;
    for (const id of ["threshold", "ratio", "attack", "release", "makeup", "mix"]) out[`part${i}.comp_${id}`] = c[id];
    out[`part${i}.drive`] = c.drive;
  });
  return out;
}
