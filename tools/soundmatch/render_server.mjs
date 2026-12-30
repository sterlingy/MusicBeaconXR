// Plays notes on SynthKit's WebAssembly engine for tools/soundmatch/engine.py.
// One JSON request per line on stdin; the answer on stdout is a uint32 frame
// count, then that many float32 left samples and as many right samples.
// {"info": instrument} answers a uint32 byte count and the parameter list as JSON.
//
// Request: {instrument, params: {id: value}, notes: [[on, note, vel, off]],
//   frames, rate, bend, tempo}; on and off are frames, bend is -1..1.
// Each render gets its own engine, so the same request always gives the same samples.

import { readFileSync, writeSync } from "node:fs";
import { createInterface } from "node:readline";

const KIT = new URL("../../addons/synthkit/", import.meta.url);
const { SynthKitCore } = await import(new URL("web/synthkit-worklet.js", KIT).href);
const wasm = await WebAssembly.compile(readFileSync(new URL("web/synthkit.wasm", KIT)));

function send(...arrays) {
  for (const a of arrays) {
    const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
    for (let at = 0; at < b.length;) {
      try { at += writeSync(1, b, at); } catch (e) { if (e.code !== "EAGAIN") throw e; }
    }
  }
}

function play(q) {
  const s = new SynthKitCore(wasm, q.rate || 48000, { log: () => {}, isolated: true });
  try {
    if (!s.setInstrument(q.instrument)) throw new Error(`no instrument ${q.instrument}`);
    s.applyPreset({ instrument: q.instrument, params: q.params });
    if (q.tempo) s.setTempo(q.tempo);
    if (q.bend) s.pitchBend(q.bend, 0);
    const L = new Float32Array(q.frames), R = new Float32Array(q.frames);
    // Event frames are absolute (counted from the engine's start), so every note can be booked up front.
    for (const [on, note, vel, off] of q.notes) { s.noteOn(note, vel, on); s.noteOff(note, off); }
    // Blocks of 512, as the players use (Prism's shared space runs one block behind).
    for (let f = 0; f < q.frames; f += 512) {
      const n = Math.min(512, q.frames - f);
      const [l, r] = s.render(n);
      L.set(l, f);
      R.set(r, f);
    }
    return [L, R];
  } finally { s.destroy(); }
}

for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const q = JSON.parse(line);
  if (q.info) {
    const s = new SynthKitCore(wasm, 48000, { log: () => {}, isolated: true });
    const ok = s.setInstrument(q.info);
    const b = Buffer.from(JSON.stringify(ok ? s.params() : null));
    s.destroy();
    send(Uint32Array.of(b.length), b);
  } else {
    const [L, R] = play(q);
    send(Uint32Array.of(L.length), L, R);
  }
}
