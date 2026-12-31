// The beacon blend on SynthKit's own instruments, through its web module
// (the same C++ engine as the Godot app, compiled to WebAssembly). A browser
// twin of scripts/beacon/beacon_player.gd: same instrument per part, each
// part loading the SynthKit preset its songs chose (src/kitsounds.js; songs
// without one play the base preset through parammap.js), and a pad holding
// the harmony's chords. Song automation isn't played here yet, as in the app.
//
// makeKitInstruments() returns the same shape as synths.js makeInstruments(),
// so BeaconEngine drives either one.

import { Channel } from "../synths.js";
import { toSynth } from "./parammap.js";
import { SampleLibrary, PartSampler } from "./samples.js";
import { kitParams, kitTrim, kitInstrument, KIT_READS, BEACON_PRESETS } from "../kitsounds.js";
import { chooseKit } from "../mixer.js";
import { sampled } from "../ranges.js";
import { FX_PARTS, QUALITY } from "../mixfx.js";
import { padLevel, partGain } from "../songmix.js";

export { padLevel, PAD_MIX } from "../songmix.js";

export const INSTRUMENT = { drums: "Pulsar", bass: "Undertow", keys: "Prism", lead: "Prism", pluck: "Driftwood", texture: "Tangle", pad: "Prism" };
export const BASE_PRESET = { drums: "Classic Eight", bass: "Deep Current", keys: "Prism Keys", lead: "Comet Tail", pluck: "Nylon Pluck", texture: "Drone Garden", pad: "Aurora Pad" };
export const PARTS = ["drums", "bass", "keys", "lead", "pluck", "texture", "pad"];
export const DRUM_NOTE = { kick: 36, snare: 38, clap: 39, hat: 42, open: 46 };
/**
 * SynthKit's output boost (the pad's share is PAD_MIX, src/songmix.js). The songs' part levels are
 * mixed for SynthKit (song.js MIX); the mix effects set the final loudness and
 * stop peaks (src/mixfx.js). Same values in beacon_player.gd.
 */
export const KIT_GAIN_DB = 7.5;
const AWAKE = 0.0005;
/** A part fades out for this long before its synth changes (a swap cuts ringing notes, which would click). */
const SWAP_FADE_MS = 80;

/** The pad's share of a blend: each active song's pad level by its weight, and by how much pad its section wants (or its verse, `pad.loop`, when only that loops). */
export function padGain(active) {
  return active.reduce((s, a) => s + a.w * padLevel(a.song) * partGain(a.song, "pad") * (a.pos?.shaped ? (a.pos.pad ?? 1) + (a.pos.rings?.pad ?? 0) : a.song.pad?.loop ?? 1), 0);
}

/** Phones get Prism's light voices and a smaller voice budget, like the app on Android. */
export function isPhone(nav = globalThis.navigator) {
  return /Android|iPhone|iPad|Mobile/i.test(nav?.userAgent || "");
}

/** Applies only the values that moved, as BeaconPlayer._apply_params does. */
export function changedParams(done, target) {
  const out = {};
  for (const [id, v] of Object.entries(target)) {
    if (!(id in done) || Math.abs(done[id] - v) > 0.002 * Math.max(1, Math.abs(v))) {
      out[id] = v;
      done[id] = v;
    }
  }
  return out;
}

export class KitPart {
  constructor(role, synth, channel, sampler = null, { instrument = INSTRUMENT[role], presetFor = null, prepare = () => {}, gain = 1, bends = false, tunes = false } = {}) {
    this.role = role;
    this.synth = synth;
    this.channel = channel;
    this.instrument = instrument;
    this.presetFor = presetFor; // (instrument, name) => preset JSON
    this.prepare = prepare; // re-applies the device's voice settings after a preset load
    this.bends = bends; // whether this SynthKit can bend one note
    this.tunes = tunes; // whether it can put Driftwood's strings in tune
    this.kitInTune = false; // whether the song wants them so
    this.gain = gain; // the channel's input gain before the preset's trim
    this.kitName = ""; // the SynthKit preset loaded ("" = the base preset, played through parammap)
    this.kitBase = {}; // the loaded preset's values kitParams moves
    this.kitTune = null;
    this.trim = 0; // dB for a line moved up an octave (note())
    this.kitBright = 1;
    this.loading = null;
    this.loads = Promise.resolve(); // preset loads run one at a time: a load can change the synth's instrument
    this.sampler = sampler; // PartSampler: a recorded instrument the blend can switch to
    this.useSampler = false;
    this.applied = {};
    this.held = []; // the pad's chord
  }
  /** Where notes go: the Sampler once the program the blend wants is loaded, else the synth. */
  get target() { return this.useSampler ? this.sampler.synth : this.synth; }
  setParams(params) {
    if (this.loading !== null) return;
    const target = this.kitName ? kitParams(this.instrument, (id) => this.kitBase[id] ?? 0, this.kitTune || {}, this.kitBright) : toSynth(this.role, params || {});
    if (this.kitName && this.tunes && this.instrument === "Driftwood") target["model.in_tune"] = this.kitInTune ? 1 : 0; // (a preset load turns it off)
    for (const [id, v] of Object.entries(changedParams(this.applied, target))) this.synth.setParam(id, v);
  }
  /** Whether this part's strings are in tune right now (stepEvents' `sounds.inTune`). */
  get inTune() { return this.tunes && this.kitInTune; }
  /** The SynthKit sounds the blend asks for (mixer.js kitShares): keeps the loaded one until another is clearly louder. */
  setKit(kits, bright = 1) {
    if (!this.presetFor) return;
    const want = chooseKit(kits, this.loading ?? this.kitName);
    if (!want) return;
    this.kitBright = bright;
    if (want.preset === this.kitName && this.loading === null) {
      this.kitTune = want.tune;
      this.kitInTune = !!want.inTune;
      return;
    }
    if (this.loading === want.preset) return;
    this.loading = want.preset;
    this.loads = this.loads.then(() => this._load(want)).catch((e) => {
      console.warn(`SynthKit ${this.instrument} / ${want.preset}:`, e);
      if (this.loading === want.preset) this.loading = null;
    });
  }
  async _load(want) {
    const instrument = kitInstrument(this.role, want.preset);
    const json = await this.presetFor(instrument, want.preset || BASE_PRESET[this.role]);
    if (this.loading !== want.preset) return; // something else was asked for meanwhile
    const level = this.channel.input.gain, now = () => this.synth.context.currentTime;
    if (instrument !== this.synth.instrument) {
      level.setTargetAtTime(0, now(), SWAP_FADE_MS / 6000);
      await new Promise((r) => setTimeout(r, SWAP_FADE_MS));
      if (this.loading !== want.preset) return; // the next load, already waiting, sets the level again
    }
    this.kitName = ""; // nothing moves the old preset's settings while the new one loads
    await this.synth.applyPreset(json); // switches the synth to the preset's instrument when it's another one
    if (this.instrument !== this.synth.instrument) {
      this.instrument = this.synth.instrument;
      if (!this.useSampler) for (const n of this.held) this.synth.noteOn(n, 0.7); // the pad's chord carries on in the new synth
    }
    if (this.loading !== want.preset) return;
    this.prepare(this.synth);
    this.kitBase = {};
    for (const id of KIT_READS[this.instrument] || []) this.kitBase[id] = this.synth.getParam(id);
    this.kitName = want.preset;
    this.kitTune = want.tune;
    this.kitInTune = !!want.inTune;
    this.applied = {};
    this.trim = 0; // the next note brings the new sound's own
    level.cancelScheduledValues(now());
    level.setTargetAtTime(this._gain(), now(), 0.005);
    this.loading = null;
  }
  /** The synth's level: the part's, its preset's trim, and the trim of a line moved up an octave. */
  _gain() { return this.gain * Math.pow(10, ((this.kitName ? kitTrim(this.kitName) : 0) + this.trim) / 20); }
  /** The sound notes play on right now, as stepEvents' `sounds` takes it. */
  get sound() { return this.useSampler ? sampled(this.sampler.live) : this.kitName; }
  /** The sampled instrument the blend wants for this part (null = the synth), and the dB its song adds to it. */
  setSample(id, trim = 0) {
    if (!this.sampler) return;
    if (id) this.sampler.setTrim(trim);
    if (!id) {
      this._switch(false);
      this.sampler.wanted = null;
      return;
    }
    if (this.sampler.ready && this.sampler.live === id) return this._switch(true);
    this._switch(false);
    this.sampler.want(id).then((ok) => { if (ok && this.sampler.wanted === id) this._switch(true); });
  }
  _switch(on) {
    if (on === this.useSampler) return;
    const now = this.synth.context.currentTime;
    const held = this.held;
    if (held.length) for (const n of held) this.target.noteOff(n, now);
    this.useSampler = on;
    if (held.length) for (const n of held) this.target.noteOn(n, 0.7, now);
  }
  setAutomation() {} // not yet: the app doesn't play automation either
  applyChannel() {} // the synth's own space and echo sends carry the sound
  hit(voice, t, vel) {
    const n = DRUM_NOTE[voice];
    if (n === undefined) return;
    const s = this.target;
    s.noteOn(n, vel, t);
    s.noteOff(n, t + 0.1);
  }
  chord(notes, t, dur, vel) { for (const n of notes) this.note(n, t, dur, vel); }
  note(n, t, dur, vel, trim = 0) {
    if (!this.useSampler && trim !== this.trim && this.loading === null) { // (recorded sounds have none)
      this.trim = trim;
      this.channel.input.gain.setTargetAtTime(this._gain(), t, 0.003);
    }
    const s = this.target;
    s.noteOn(n, vel, t);
    s.noteOff(n, t + dur);
  }
  /** Bends one sounding note, in semitones (src/bends.js). A SynthKit without it plays the notes plain. */
  bend(n, semis, t) { if (this.bends) this.target.noteBend(n, semis, t); }
  /** The pad holds a chord, tied across bars while it stays the same so it swells instead of retriggering. */
  hold(notes, t) {
    if (notes.length === this.held.length && notes.every((n, i) => n === this.held[i])) return false;
    const s = this.target;
    for (const n of this.held) s.noteOff(n, t);
    for (const n of notes) s.noteOn(n, 0.7, t);
    this.held = notes.slice();
    return true;
  }
  release() {
    this.synth.allNotesOff();
    this.sampler?.synth?.allNotesOff();
    this.held = [];
  }
}

/**
 * Loads SynthKit's web module and one synth per part, each into its own
 * Channel (level and meter; no browser sends, since the synths have their own).
 * `base` is where the site serves SynthKit (web/serve.py and build_site.py: synthkit/).
 */
export async function makeKitInstruments(bus, { base = new URL("../../synthkit/", import.meta.url), beacon = new URL("../../beacon_presets.json", import.meta.url), phone = isPhone(), samples = true } = {}) {
  const { loadSynthKit } = await import(new URL("synthkit.js", base).href);
  const kit = await loadSynthKit(bus.ctx);
  const index = await (await fetch(new URL("presets/factory/index.json", base))).json();
  const cache = new Map();
  let beaconFile = null; // data/beacon_presets.json, fetched the first time a song asks for one of its presets
  const presetFor = (instrument, name) => {
    const key = `${instrument}/${name}`;
    if (!cache.has(key) && BEACON_PRESETS.has(name)) {
      beaconFile ||= fetch(beacon).then((r) => r.json());
      cache.set(key, beaconFile.then((f) => {
        const p = (f.presets[instrument] || []).find((x) => x.name === name);
        if (!p) throw new Error(`beacon preset ${instrument} / ${name} not found`);
        return p;
      }));
    }
    if (!cache.has(key)) {
      const entry = (index[instrument] || []).find((p) => p.name === name);
      if (!entry) return Promise.reject(new Error(`SynthKit preset ${instrument} / ${name} not found`));
      cache.set(key, fetch(new URL(`presets/factory/${entry.file}`, base)).then((r) => r.json()));
    }
    return cache.get(key);
  };
  const out = { kind: "kit", kit, channels: {}, parts: PARTS };
  const synths = [];
  // Recorded instruments, when the site has the web sample pack (and the build has the Sampler).
  const library = samples && kit.capabilities?.sampler ? new SampleLibrary(kit) : null;
  const samplers = [];
  await Promise.all(PARTS.map(async (role) => {
    const synth = await kit.createSynth(INSTRUMENT[role]);
    await synth.applyPreset(await presetFor(INSTRUMENT[role], BASE_PRESET[role]));
    const prism = () => synth.instrument === "Prism"; // a part's preset can be another synth's
    const ch = new Channel(bus);
    // A preset load resets every setting: put the device's voices (and sleep) back.
    const prepare = (s) => {
      if (!prism()) return;
      s.setParam("voice.quality", phone ? 0 : 2);
      s.setParam("voice.budget", phone ? 12 : 24);
      s.setParam("out.gain", ch.awake ? 1 : 0); // asleep until the blend brings the part in
    };
    prepare(synth);
    const gain = Math.pow(10, KIT_GAIN_DB / 20);
    ch.input.gain.value = gain;
    synth.connect(ch.input);
    out.channels[role] = wakeOnLevel(ch, synth, prism);
    // Samples skip the channel's input, whose gain carries the synth preset's trim: their own level already matches them to the synth.
    const sampleIn = bus.ctx.createGain();
    sampleIn.gain.value = gain;
    sampleIn.connect(ch.level);
    const sampler = library && role !== "texture" ? new PartSampler(kit, library, sampleIn, { phone }) : null;
    if (sampler) samplers.push(sampler);
    out[role] = new KitPart(role, synth, ch, sampler, { presetFor, prepare, gain, bends: !!kit.capabilities?.note_bend, tunes: !!kit.capabilities?.string_tune });
    synths.push(synth);
  }));
  // The whole mix through SynthKit's mix effects (src/mixfx.js), instead of the browser's compressor.
  const fx = kit.capabilities?.mix_fx ? await kit.createMixFx() : null;
  if (fx) {
    FX_PARTS.forEach((role, i) => {
      out.channels[role].level.disconnect(bus.master);
      out.channels[role].level.connect(fx.node, 0, i);
    });
    bus.useMixFx(fx);
    out.fx = fx;
    out.lowDuck = !!kit.capabilities?.low_duck; // the bass's lows making way under the kick
    out.partEq = !!kit.capabilities?.part_eq; // each part's own EQ, for what moves (src/moves.js)
    out.fxQuality = phone ? QUALITY.phone : QUALITY.web;
  }
  out.setTempo = (bpm) => { for (const s of synths) s.setTempo(bpm); fx?.setTempo(bpm); };
  out.stop = () => { for (const r of PARTS) out[r].release(); };
  out.dispose = () => {
    for (const s of synths) s.dispose();
    for (const s of samplers) s.dispose();
    for (const r of PARTS) out.channels[r].level.disconnect();
    if (fx) {
      bus.useMixFx(null);
      fx.dispose();
    }
  };
  return out;
}

/**
 * A Prism part faded out of the blend sleeps (out.gain 0: no voices, no CPU)
 * and wakes the moment it's wanted again, as in the app.
 */
function wakeOnLevel(ch, synth, prism) {
  const set = ch.set.bind(ch);
  let timer = null;
  ch.awake = false;
  ch.set = (param, value, tc = 0.15, at = 0) => {
    if (param === "level") {
      clearTimeout(timer);
      if (value > AWAKE && !ch.awake) { ch.awake = true; if (prism()) synth.setParam("out.gain", 1); }
      else if (value <= AWAKE && ch.awake) timer = setTimeout(() => { ch.awake = false; if (prism()) synth.setParam("out.gain", 0); }, Math.max(500, tc * 8000));
    }
    set(param, value, tc, at);
  };
  return ch;
}
