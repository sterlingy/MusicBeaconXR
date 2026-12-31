// Makes room between a new song's parts: a low cut where the bass plays, a small dip
// where parts pile up at 200 to 500 Hz, another where a part would cover the lead, how
// wide each sound is, and how long after a note its reverb starts. It cuts and never
// boosts. The kick and the bass share out the low end in lowend.js.
//
// Which part is cut, and by how much, comes from how loud the parts are (songmix.js) and
// where each sound is strong (soundbands.js, measured). Each part has one bell: it goes
// where that part is most in the way, and a part in the way at both places thins out its
// lows with a gentle shelf instead. What it writes:
//   song.fx.parts[<part>].eq = { cut?: Hz,             // takes away what lies under it
//                                freq?: Hz, mid?: dB,  // the bell, all the time...
//                                room?: dB,            // ...or only while the lead plays
//                                q?: 0.3..4,           // how narrow the bell is (0.7 without it)
//                                low?: dB, lowFreq?: Hz }  // the shelf
//   song.fx.reverb.predelay: ms                        // (songs without it: 18)
// and it turns the sounds' own width (kit.tune.width) down for the lead and up for the
// pad and the texture. mixfx.js plays it.
//
// It has a stream of its own (seed + "|clear"). General mixing practice, not taken from
// any song. The app's twin is scripts/beacon/song_clarity.gd.

import { loudnessOf } from "./songmix.js";
import { SOUND_BANDS } from "./soundbands.js";

// ---------- the rules to change by ear

/** The low cut on a part when the song has a bass (Hz). Warm pads keep more. */
const CUT = { keys: [90, 130], pluck: [80, 120], texture: [90, 140], pad: [70, 100] };
/**
 * Mud: a part within NEAR dB of everything together at 200 to 500 Hz comes down by TAKE
 * of what it's over that, from LEAST to MOST dB. The part that is strongest there comes down
 * half as much, to stay warm, and the main idea not at all. The dips sit at different
 * places, so they don't add up.
 */
const NEAR = 10, TAKE = 0.5, LEAST = 0.8, MOST = { keys: 3.5, pluck: 3, texture: 3.5, pad: 2.5 }, MUD_AT = { keys: 320, pluck: 420, texture: 380, pad: 270 };
/** The lead's room: a part less than UNDER dB below it at 1 to 4 kHz comes down there by ROOM_TAKE of the difference, ROOM_MOST dB at most. */
const UNDER = 7, ROOM_TAKE = 0.4, ROOM_MOST = 3, ROOM_AT = [1500, 2100];
/** Ambient pieces are touched this much of it. */
const LIGHT = 0.5;
/** When the reverb starts after a note (ms), and how much later under a busy, wet lead. */
const PREDELAY = { song: [20, 36], groove: [15, 27], journey: [22, 38], ambient: [24, 44] }, LATER = 8;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), between = ([lo, hi], t) => lo + (hi - lo) * t;
const r1 = (x) => Math.round(x * 10) / 10, r2 = (x) => Math.round(x * 100) / 100, tens = (x) => Math.round(x / 10) * 10;
const PARTS = ["bass", "keys", "lead", "pluck", "texture", "pad"], BEHIND = ["keys", "pluck", "texture", "pad"];

export function clearMix(r, song) {
  const rolls = Array.from({ length: 6 }, () => r()), light = song.family === "ambient" ? LIGHT : 1, fx = song.fx;
  const trackOf = (p) => (p === "pad" ? song.pad || {} : song.tracks[p]);
  const bandsOf = (p) => { const t = trackOf(p), of = SOUND_BANDS[p]; return (t.sample && of[`sample:${t.sample}`]) || of[t.kit?.preset] || of[""]; };
  const mud = {}, bite = {};
  for (const p of PARTS) {
    const loud = loudnessOf(song, p);
    if (loud === null) continue;
    mud[p] = loud + bandsOf(p)[0];
    bite[p] = loud + bandsOf(p)[1];
  }
  const all = 10 * Math.log10(Object.values(mud).reduce((n, v) => n + 10 ** (v / 10), 1e-9)), top = PARTS.filter((p) => p in mud).reduce((a, p) => (a === null || mud[p] > mud[a] ? p : a), null);
  BEHIND.forEach((p, i) => {
    if (!(p in mud) || !fx.parts[p]) return;
    const eq = {}, roll = rolls[i];
    if ("bass" in mud) eq.cut = Math.round(between(CUT[p], roll));
    let dip = p === fx.front ? 0 : light * (p === top ? 0.5 : 1) * clamp(TAKE * (mud[p] - (all - NEAR)), 0, MOST[p]);
    let room = "lead" in bite && p !== fx.front ? light * clamp(ROOM_TAKE * (bite[p] - (bite.lead - UNDER)), 0, ROOM_MOST) : 0;
    if (dip < LEAST * light) dip = 0;
    if (room < LEAST * light) room = 0;
    if (dip > 0 && room > 0) { eq.lowFreq = Math.min(400, tens(MUD_AT[p] * (0.9 + 0.2 * roll))); eq.low = r1(-dip); dip = 0; }
    if (dip > 0) { eq.freq = tens(MUD_AT[p] * (0.9 + 0.2 * roll)); eq.mid = r1(-dip); }
    else if (room > 0) { eq.freq = tens(between(ROOM_AT, roll)); eq.room = r1(-room); }
    if (Object.keys(eq).length) fx.parts[p].eq = eq;
  });

  // Width: what the sounds have themselves. The lead near the middle, the held sounds to the sides.
  const width = (p, side) => { const tune = trackOf(p).kit?.tune; if (tune) tune.width = r2(side * Math.abs(tune.width)); };
  width("lead", -1);
  width("texture", 1);
  width("pad", 1);

  const lead = song.tracks.lead, bars = [...lead.pattern, ...(lead.patternB || [])], busy = lead.level > 0 && bars.reduce((n, b) => n + b.filter(Boolean).length, 0) / bars.length >= 4;
  fx.reverb.predelay = Math.round(between(PREDELAY[song.family] || PREDELAY.song, rolls[4]) + (busy && lead.params["reverb.send"] >= 0.3 ? LATER : 0));
}

/** What's wrong with a part's `eq` (empty when it's fine). */
export function checkEq(eq, name) {
  if (eq == null) return [];
  if (typeof eq !== "object" || Array.isArray(eq)) return [`${name} must be an object`];
  const ranges = { cut: [20, 1000], freq: [40, 8000], mid: [-12, 3], q: [0.3, 4], room: [-12, 0], low: [-12, 3], lowFreq: [40, 400] };
  return Object.entries(eq).filter(([k, v]) => !Object.hasOwn(ranges, k) || !(typeof v === "number" && v >= ranges[k][0] && v <= ranges[k][1])).map(([k]) => `${name}.${k} must be ${ranges[k] ? ranges[k].join(" to ") : "one of cut, freq, mid, q, room, low, lowFreq"}`);
}
