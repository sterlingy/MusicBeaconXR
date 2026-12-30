// Runs web/tools/match_presets.mjs, as it is, on a target of our own, to compare
// it with the new matcher. That file searches its built-in targets when loaded
// and can write web/src/presets_matched.js, so a copy is changed in memory: the
// target list is swapped and nothing is written.
//   node tools/soundmatch/old_matcher.mjs '{"role": "bass", "notes": [36], "rate": 1, "bright": 215, "bands": {...}, "attack": 80, "decay": 545}'
// Prints {instrument, params, cost} as the last line.

import { readFileSync } from "node:fs";

const root = new URL("../../", import.meta.url);
const target = { name: "clip", energy: 0.5, from: "clip", ...JSON.parse(process.argv[2]) };
let src = readFileSync(new URL("web/tools/match_presets.mjs", root), "utf-8");
const swap = (from, to) => {
  if (!(from instanceof RegExp ? from.test(src) : src.includes(from))) throw new Error(`match_presets.mjs has changed; old_matcher.mjs needs updating (${from})`);
  src = src.replace(from, () => to);
};
swap(/export const TARGETS = \[[\s\S]*?\n\];/, `export const TARGETS = [${JSON.stringify(target)}];`);
swap('const root = new URL("../../", import.meta.url);', `const root = new URL(${JSON.stringify(root.href)});`);
swap("const only = process.argv[2];", 'const only = "clip";');
swap("results.push({ instrument: n,", "globalThis.oldBest = { best, role: t.role }; results.push({ instrument: n,");
swap(/\nif \(!only\) \{[\s\S]*$/, "\n");
src = src.replaceAll('from "../src/', `from "${new URL("web/src/", root).href}`);
src += `
const { best, role } = globalThis.oldBest;
const params = { ...basePreset[role].params, ...toSynth(role, best.params), "send.space": 0, "send.echo": 0, "reverb.mix": 0 };
console.log(JSON.stringify({ instrument: INSTRUMENT[role], params, cost: best.cost }));
`;
await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
