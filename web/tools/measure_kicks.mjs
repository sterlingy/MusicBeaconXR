// Measures every drum kit's kick, so a new song's can fit its key and stay out of the
// bass's way (src/lowend.js): the pitch it settles on and how long it rings. Writes
// web/src/kicks.js: {kit: [Hz, seconds until it's 20 dB down]}; "" is SynthKit's own kit.
//   node web/tools/measure_kicks.mjs        (seconds; needs the web sample pack)
// Run it after adding or changing drum kits, then export_songs.mjs.
import { writeFileSync } from "node:fs";
import { SynthKitCore, wasm, SR, presetFor, sampler } from "./render_song.mjs";
import { KIT_CATALOG } from "../src/kitcatalog.js";
import { BASE_PRESET, DRUM_NOTE } from "../src/kit/kitplayer.js";
import { SAMPLE_CHOICES } from "../src/song.js";

/** A kick alone, both sides together, 3 seconds. */
function play(s) {
  const x = new Float32Array(SR * 3);
  s.noteOn(DRUM_NOTE.kick, 0.95, s.framePosition);
  for (let f = 0; f < x.length; f += 256) { const [l, r] = s.render(Math.min(256, x.length - f)); for (let i = 0; i < l.length; i++) x[f + i] = (l[i] + r[i]) / 2; }
  s.destroy();
  return x;
}
/** Its level under 150 Hz, every 10 ms: seconds until it stays 20 dB under its loudest. */
function ring(x) {
  const k = 1 - Math.exp((-2 * Math.PI * 150) / SR), e = [];
  let a = 0, b = 0, top = 0;
  x.forEach((v, i) => { a += k * (v - a); b += k * (a - b); top = Math.max(top, Math.abs(b)); if (i % 480 === 479) { e.push(top); top = 0; } });
  const most = Math.max(...e);
  let j = e.length - 1;
  while (j > 0 && e[j] < most / 10) j--;
  return (j + 1) / 100;
}
/** The strongest tone of a recorded drum (Hz), after its attack. */
function pitch(x) {
  let best = 0, at = 0;
  for (let hz = 30; hz <= 160; hz += 0.5) {
    let a = 0, b = 0;
    for (let i = 0; i < SR / 2; i += 8) { const w = 0.5 - 0.5 * Math.cos((4 * Math.PI * i) / SR), v = w * x[i + 2400]; a += v * Math.cos((2 * Math.PI * hz * i) / SR); b += v * Math.sin((2 * Math.PI * hz * i) / SR); }
    if (Math.hypot(a, b) > best) { best = Math.hypot(a, b); at = hz; }
  }
  return at;
}

const out = {}, r = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
for (const name of [BASE_PRESET.drums, ...KIT_CATALOG.drums.map((e) => e[0])]) {
  const s = new SynthKitCore(wasm, SR, { log: () => {}, isolated: true });
  s.setInstrument("Pulsar");
  s.applyPreset(presetFor("Pulsar", name));
  const hz = 48 * 2 ** (s.getParam("kick.tune") / 12); // where Pulsar's kick settles after its sweep
  out[name] = [r(hz, 1), r(ring(play(s)), 2)];
  out[""] ??= out[name];
}
for (const id of SAMPLE_CHOICES.drums) { const x = play(sampler(id).s); out[`sample:${id}`] = [r(pitch(x), 1), r(ring(x), 2)]; }
writeFileSync(new URL("../src/kicks.js", import.meta.url), `// Written by web/tools/measure_kicks.mjs: each drum kit's kick, [the pitch it settles on (Hz), seconds until it's 20 dB down].\nexport const KICKS = {\n${Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v).replace(",", ", ")},\n`).join("")}};\n`);
console.log(`${Object.keys(out).length} kicks; recorded: ${JSON.stringify(Object.entries(out).filter(([k]) => k.startsWith("sample")))}`);
