// Writes tests/fixtures/mix_fx.json: the website's mix effect settings
// (web/src/mixfx.js) for a few blends, which the app's (scripts/beacon/mix_fx.gd)
// must reproduce. Checked by tests/mix_fx_check and web/tests/mixfx.test.mjs.
//   node web/tools/export_mix_fx.mjs
import { writeFileSync } from "node:fs";
import { generateSong } from "../src/song.js";
import { blend } from "../src/mixer.js";
import { mixFx } from "../src/mixfx.js";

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
  const list = [
    [[[1, song]]], [[[1, groove]]], [[[1, journey]]], [[[1, ambient]]],
    [[[0.6, groove], [0.3, ambient], [0.1, song]], { keys: true, pad: true }],
    [[[0.3, journey], [0.2, ambient]], { lead: true, drums: true }],
    [[[0.5, custom], [0.5, bad]]], [[[1, old]]], [[]],
    [[[1, { ...groove, tracks: { ...groove.tracks, drums: { ...groove.tracks.drums, level: 0.01 } } }]]],
    [[[1, groove]], { keys: true }, false], [[[1, groove]], {}, true, false, 2],
    [[[1, oldSong]]], [[[1, oldGroove]], { drums: true }], [[[0.6, oldGroove], [0.4, heavy]], { bass: true }], [[[1, heavy]], { drums: true, bass: true }],
    [[[0.7, heavy], [0.3, journey]]], [[[0.02, heavy], [0.98, ambient]], { drums: true }], [[[1, { ...heavy, fx: { ...heavy.fx, out: "loud", drums: { style: "nonsense", amount: 1 }, bassComp: { style: "firm", amount: 7 }, tone: 3 } }]]],
  ];
  return list.map(([songs, sampled = {}, effects = true, pumping = true, quality = 0]) => {
    const active = songs.map(([w, s], i) => ({ id: `s${i}`, w, song: JSON.parse(JSON.stringify(s)) })), mix = blend(active);
    return { active, mix: Object.fromEntries(Object.entries(mix.roles).map(([r, m]) => [r, { gain: m.gain, params: m.params, sampledTrim: m.sampledTrim }])), sampled, effects, pumping, quality, out: mixFx(active, mix, { sampled, effects, pumping, quality }) };
  });
}
export const FIXTURE = new URL("../../tests/fixtures/mix_fx.json", import.meta.url);
if (process.argv[1]?.endsWith("export_mix_fx.mjs")) {
  writeFileSync(FIXTURE, JSON.stringify({ cases: cases() }, null, 1) + "\n");
  console.log("wrote tests/fixtures/mix_fx.json");
}
