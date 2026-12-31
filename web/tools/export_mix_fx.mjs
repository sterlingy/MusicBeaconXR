// Writes tests/fixtures/mix_fx.json: the website's mix effect settings
// (web/src/mixfx.js) for a few blends, which the app's (scripts/beacon/mix_fx.gd)
// must reproduce. Checked by tests/mix_fx_check and web/tests/mixfx.test.mjs.
//   node web/tools/export_mix_fx.mjs
import { writeFileSync } from "node:fs";
import { generateSong } from "../src/song.js";
import { blend } from "../src/mixer.js";
import { mixFx } from "../src/mixfx.js";
import { movesAt } from "../src/moves.js";

/** What the mixer needs of a song (no notes), so the fixture stays small. */
const slim = (s) => ({ family: s.family, mood: s.mood, energy: s.energy, fx: s.fx, tracks: Object.fromEntries(Object.entries(s.tracks).map(([r, t]) => [r, { level: t.level, params: t.params }])) });
export function cases() {
  const [song, groove, journey, ambient] = ["song", "groove", "journey", "ambient"].map((family) => slim(generateSong(`mixfx:${family}`, { family })));
  const custom = { ...groove, fx: { duck: 6, reverb: { time: 4, amount: 1.5 }, echo: { time: 1, feedback: 0.5, amount: 0.5 } } };
  const bad = { ...song, fx: { duck: "lots", reverb: { time: -3, amount: null }, echo: { time: 99, feedback: 5 } } };
  const old = { ...song, family: undefined };
  const plain = (s) => ({ ...s, fx: undefined }); // a song from before songs had a mix
  const [oldSong, oldGroove] = [plain(song), plain(groove)], heavy = slim(generateSong("mixfx:heavy", { family: "groove" }));
  heavy.fx = { ...heavy.fx, out: -1.2, tone: { low: 1.4, high: -1.7 }, parts: { ...heavy.fx.parts, drums: { trim: 2, sampled: 3, peak: 6, sampledPeak: 4 }, bass: { trim: 3.5, sampled: -4, peak: -2, sampledPeak: 5 } } };
  // Songs with moves (src/moves.js), at a bar in the middle of them: alone, blended, and before and after them.
  const moving = { ...groove, bars: 4, fx: { ...groove.fx, moves: [{ what: "reverb", points: [[4, 1], [8, 5]], every: 16 }, { what: "low", points: [[4, 0], [6, -9], [8, 0]], every: 16 }, { what: "high", part: "keys", points: [[0, -10], [8, 0]] , every: 8 },
    { what: "cut", part: "bass", points: [[4, 20], [8, 300]], every: 16 }, { what: "echo", part: "lead", points: [[5, 3], [8, 6]], every: 16 }, { what: "echo", part: "lead", points: [[4, 2], [8, 2]], every: 16 }, { what: "mid", part: "pad", points: [[0, -3], [16, -3]], every: 16 }, { what: "filter", part: "pluck", points: [[4, -2], [8, 0]], every: 16 }] } };
  // Parts with an EQ of their own (src/clarity.js): alone, blended, with the lead resting, and with a move on top.
  const eq = (s, parts, predelay) => ({ ...s, fx: { ...s.fx, reverb: { ...s.fx.reverb, predelay }, parts: { ...s.fx.parts, ...Object.fromEntries(Object.entries(parts).map(([p, e]) => [p, { ...s.fx.parts?.[p], eq: e }])) } } });
  const cleared = eq(song, { keys: { cut: 110, freq: 1800, room: -2.4, low: -2, lowFreq: 320 }, pad: { cut: 80, freq: 270, mid: -1.5 } }, 34), other = eq(moving, { keys: { cut: 95, freq: 340, mid: -3 }, pluck: { cut: 5000, freq: "x", mid: 40 } }, 900);
  const noLead = { ...cleared, tracks: { ...cleared.tracks, lead: { ...cleared.tracks.lead, level: 0 } } };
  // Kick and bass sharing the low end (src/lowend.js): alone, blended, without drums, and with nonsense in it.
  const lows = (s, low, dip) => ({ ...s, fx: { ...s.fx, dip, parts: { ...s.fx.parts, drums: { ...s.fx.parts?.drums, eq: { freq: 104, mid: -2.4, q: 2.5 } }, bass: { ...s.fx.parts?.bass, eq: { ...low, freq: 260, mid: -1.1 } } } } });
  const shared = lows(groove, { low: -2.8, lowFreq: 62 }, { amount: 2.6, freq: 118, release: 85 }), odd = lows(journey, { low: -1, q: 99 }, { amount: 40, freq: "x", release: 1 });
  const list = [
    [[[1, song]]], [[[1, groove]]], [[[1, journey]]], [[[1, ambient]]],
    [[[0.6, groove], [0.3, ambient], [0.1, song]], { keys: true, pad: true }],
    [[[0.3, journey], [0.2, ambient]], { lead: true, drums: true }],
    [[[0.5, custom], [0.5, bad]]], [[[1, old]]], [[]],
    [[[1, { ...groove, tracks: { ...groove.tracks, drums: { ...groove.tracks.drums, level: 0.01 } } }]]],
    [[[1, groove]], { keys: true }, false], [[[1, groove]], {}, true, false, 2],
    [[[1, oldSong]]], [[[1, oldGroove]], { drums: true }], [[[0.6, oldGroove], [0.4, heavy]], { bass: true }], [[[1, heavy]], { drums: true, bass: true }],
    [[[0.7, heavy], [0.3, journey]]], [[[0.02, heavy], [0.98, ambient]], { drums: true }], [[[1, { ...heavy, fx: { ...heavy.fx, out: "loud", drums: { style: "nonsense", amount: 1 }, bassComp: { style: "firm", amount: 7 }, tone: 3 } }]]],
    [[[1, moving, 5.5]]], [[[0.6, moving, 21.25], [0.4, ambient, 21.25]], { lead: true }], [[[1, moving, 5.5]], {}, false], [[[1, moving, 9]]],
    [[[1, cleared]]], [[[1, noLead]]], [[[0.55, cleared, 5.5], [0.45, other, 5.5]]], [[[1, cleared]], {}, false],
    [[[1, shared]]], [[[0.7, shared], [0.3, ambient]], { bass: true }], [[[0.5, shared], [0.5, odd]]], [[[1, shared]], {}, false], [[[1, shared]], {}, true, false],
    [[[1, { ...shared, tracks: { ...shared.tracks, drums: { ...shared.tracks.drums, level: 0 } } }]]],
  ];
  return list.map(([songs, sampled = {}, effects = true, pumping = true, quality = 0]) => {
    const active = songs.map(([w, s, bar], i) => ({ id: `s${i}`, w, song: JSON.parse(JSON.stringify(s)), ...(bar === undefined ? {} : { bar, pos: { moves: movesAt(s, { bar }) } }) })), mix = blend(active);
    return { active, mix: Object.fromEntries(Object.entries(mix.roles).map(([r, m]) => [r, { gain: m.gain, params: m.params, sampledTrim: m.sampledTrim, sources: m.sources, bright: m.bright, ...(m.rest ? { rest: true } : {}) }])), sampled, effects, pumping, quality, out: mixFx(active, mix, { sampled, effects, pumping, quality }) };
  });
}
export const FIXTURE = new URL("../../tests/fixtures/mix_fx.json", import.meta.url);
if (process.argv[1]?.endsWith("export_mix_fx.mjs")) {
  writeFileSync(FIXTURE, JSON.stringify({ cases: cases() }, null, 1) + "\n");
  console.log("wrote tests/fixtures/mix_fx.json");
}
