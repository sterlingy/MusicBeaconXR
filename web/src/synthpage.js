// Synths page (synths.html): SynthKit's instruments, the ones the beacon songs
// play (Pulsar, Undertow, Prism, Lumen, Driftwood, Tangle), through SynthKit's web
// module: the same engine and preset files as the app and the beacon player.
// Every control comes from the synth itself; presets are the beacon presets
// (data/beacon_presets.json, by family), SynthKit's factory presets and your
// own (kept in this browser). Tangle's knobs are its patch's modules.

import { KIT_CATALOG } from "./kitcatalog.js";

const $ = (id) => document.getElementById(id);
const SYNTHKIT = new URL("../synthkit/", import.meta.url);
const BEACON = new URL("../beacon_presets.json", import.meta.url);

/** [instrument, tab label, the parts it plays in songs] */
const INSTRUMENTS = [
  ["Pulsar", "Drums", ["drums"]],
  ["Undertow", "Bass", ["bass"]],
  ["Prism", "Keys · Lead · Pad", ["keys", "lead", "pad"]],
  ["Lumen", "Lead · Pad · Bass · Pluck", ["lead", "pad", "bass", "pluck"]],
  ["Driftwood", "Pluck", ["pluck"]],
  ["Tangle", "Texture", ["texture"]],
];
/** Does this synth play several parts? Then its presets are shown a part at a time. */
const several = (instrument) => INSTRUMENTS.find(([n]) => n === instrument)[2].length > 1;
const BLURB = {
  Pulsar: "Analog-style drums from oscillators, noise and envelopes: kick, snare, clap, hats, toms and a cymbal.",
  Undertow: "A three-oscillator mono bass synth with a ladder filter and its own filter and loudness envelopes.",
  Prism: "A deep keys, lead and pad engine: two oscillators (analog, wavetable, FM, harmonic), two filters, three envelopes, three LFOs, a mod matrix and effects. Built to run several at once on phones and headsets.",
  Lumen: "A warm analog-style polyphonic synth: two drifting oscillators and noise a voice, a filter with its own envelope, an LFO, chorus and reverb.",
  Driftwood: "Physical models of struck and plucked things: strings, marimba, vibes, kalimba, bells and glass.",
  Tangle: "A small modular synth: a patch of oscillators, filters, envelopes and effects wired together. Its knobs here are its modules'.",
};
const PART_LABEL = { drums: "Drums", bass: "Bass", keys: "Keys", lead: "Lead", pad: "Pad", pluck: "Pluck", texture: "Texture" };
/** Settings that belong to the device, not the sound. */
const HIDDEN = new Set(["voice.quality", "voice.budget", "out.gain"]);
const PADS = [["Kick", 36, "A"], ["Snare", 38, "S"], ["Clap", 39, "D"], ["Hat", 42, "F"], ["Open hat", 46, "G"], ["Low tom", 41, "H"], ["High tom", 48, "J"], ["Cymbal", 49, "K"]];
const KEYS = "AWSEDFTGYHUJK"; // C to C on a computer keyboard
const NOTE_NAMES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const BASE_OCT = { bass: 2, keys: 4, lead: 5, pad: 4, pluck: 4, texture: 3 };
const NOTE_LEN = { bass: 0.3, keys: 1, lead: 0.4, pad: 2.5, pluck: 0.6, texture: 2.5 };

// ---------------------------------------------------------------- state

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
};
const fromHash = () => {
  const [h, p] = location.hash.slice(1).split("-");
  // Old links: the browser synth Comet (lead) is Prism now.
  if (h === "Comet") return ["Prism", "lead"];
  const i = INSTRUMENTS.find(([n]) => n === h);
  return i ? [h, i[2].includes(p) ? p : i[2][0]] : ["Prism", "keys"];
};
let [current, part] = fromHash();
let ctx = null, kit = null, master = null, analyser = null;
const synths = {}; // instrument -> SynthKit synth
let presets = {}; // instrument -> [{key, name, group, part, description, json}]
const chosen = store.get("beacon.kitSynth", {}); // instrument -> {key, edited, json}
let octave = 0;
let loopTimer = null, loopNext = 0, loopStep = 0;

// ---------------------------------------------------------------- audio

async function engine() {
  if (kit) return kit;
  ctx = new AudioContext();
  const { loadSynthKit } = await import(new URL("synthkit.js", SYNTHKIT).href);
  kit = await loadSynthKit(ctx);
  master = ctx.createGain();
  master.gain.value = +$("vol").value * Math.pow(10, 5 / 20) * 0.7; // SynthKit's boost, as the beacon player, a little under
  analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  master.connect(analyser).connect(ctx.destination);
  drawScope();
  return kit;
}
async function synthFor(instrument) {
  await engine();
  if (!synths[instrument]) {
    const s = await kit.createSynth(instrument);
    s.connect(master);
    synths[instrument] = s;
    prepare(s);
  }
  return synths[instrument];
}
/** A preset load resets everything: put this device's voices back. */
function prepare(s) {
  if (s.instrument !== "Prism") return;
  s.setParam("voice.quality", /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 0 : 2);
  s.setParam("voice.budget", 24);
  s.setParam("out.gain", 1);
}

// ---------------------------------------------------------------- presets

async function loadPresets() {
  const [index, beacon] = await Promise.all([
    fetch(new URL("presets/factory/index.json", SYNTHKIT)).then((r) => r.json()),
    fetch(BEACON).then((r) => r.json()).catch(() => ({ presets: {} })),
  ]);
  const listed = {}; // name -> [part, family]
  for (const [p, list] of Object.entries(KIT_CATALOG)) for (const [name, family] of list) listed[name] = [p, family];
  for (const [instrument] of INSTRUMENTS) {
    const out = [];
    // The beacon presets, by part and family (in the catalog's order).
    for (const p of INSTRUMENTS.find((i) => i[0] === instrument)[2]) {
      for (const [name, family, , , where] of KIT_CATALOG[p]) {
        if (where !== "beacon") continue;
        const json = (beacon.presets[instrument] || []).find((x) => x.name === name);
        if (json) out.push({ key: `b:${name}`, name, group: `${PART_LABEL[p]} · ${family}`, part: p, description: json.description, json });
      }
    }
    // SynthKit's factory presets: the ones songs use first.
    for (const e of index[instrument] || []) {
      const l = listed[e.name];
      out.push({ key: `f:${e.name}`, name: e.name, group: l ? `${PART_LABEL[l[0]]} · SynthKit` : "SynthKit (not used by songs)", part: l?.[0] || guessPart(instrument, e.name), file: e.file });
    }
    for (const u of store.get(`beacon.kitPresets.${instrument}`, [])) out.push({ key: `u:${u.name}`, name: u.name, group: "Yours", part: null, json: u, description: "Your preset (kept in this browser)." });
    presets[instrument] = out;
  }
}
function guessPart(instrument, name) {
  if (instrument === "Lumen") return /bass/i.test(name) ? "bass" : /pluck/i.test(name) ? "pluck" : /pad|choir|sweep|string/i.test(name) ? "pad" : "lead";
  if (instrument !== "Prism") return INSTRUMENTS.find((i) => i[0] === instrument)[2][0];
  return /pad|choir|halo/i.test(name) ? "pad" : /lead|tail/i.test(name) ? "lead" : "keys";
}
async function presetJson(instrument, entry) {
  if (entry.json) return entry.json;
  entry.json = await (await fetch(new URL(`presets/factory/${entry.file}`, SYNTHKIT))).json();
  entry.description = entry.json.description;
  return entry.json;
}
/** The presets shown: a synth that plays several parts has them filtered by the part chosen. */
function visible() {
  return (presets[current] || []).filter((p) => !several(current) || !p.part || p.part === part);
}

// ---------------------------------------------------------------- rendering

function renderTabs() {
  $("tabs").innerHTML = INSTRUMENTS.map(([n, label]) => `<a href="#${n}" role="tab" aria-selected="${n === current}">${n}<small>${label}</small></a>`).join("");
}
function renderParts() {
  const i = INSTRUMENTS.find(([n]) => n === current);
  $("parts").hidden = i[2].length < 2;
  $("parts").innerHTML = i[2].map((p) => `<button class="btn" type="button" data-part="${p}" aria-pressed="${p === part}">${PART_LABEL[p]}</button>`).join("");
  $("parts").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    part = b.dataset.part;
    history.replaceState(null, "", `#${current}-${part}`);
    renderParts();
    renderPresetSelect();
    renderKeyboard();
    const first = visible()[0];
    if (first) choose(first.key);
  }));
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
function renderPresetSelect() {
  const list = visible();
  const groups = [];
  for (const p of list) { let g = groups.find((x) => x.name === p.group); if (!g) groups.push((g = { name: p.group, items: [] })); g.items.push(p); }
  const ch = chosen[current];
  $("preset").innerHTML = (ch?.edited ? `<option value="" selected>${esc(ch.name || "Your sound")} (edited)</option>` : "") +
    groups.map((g) => `<optgroup label="${esc(g.name)}">${g.items.map((p) => `<option value="${esc(p.key)}"${!ch?.edited && ch?.key === p.key ? " selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>`).join("");
  const at = list.findIndex((p) => p.key === ch?.key);
  $("presetCount").textContent = `${at >= 0 ? at + 1 : "–"} / ${list.length}`;
  $("presetDelete").hidden = !ch?.key?.startsWith("u:");
  const entry = list.find((p) => p.key === ch?.key);
  $("about").textContent = entry?.description || "";
}

/** Slider position (0..1000) <-> a parameter's value (log parameters sweep evenly in octaves). */
const toSlider = (p, v) => p.log && p.min > 0 ? Math.round((Math.log(v / p.min) / Math.log(p.max / p.min)) * 1000) : Math.round(((v - p.min) / (p.max - p.min)) * 1000);
const fromSlider = (p, x) => {
  const t = x / 1000;
  let v = p.log && p.min > 0 ? p.min * Math.pow(p.max / p.min, t) : p.min + t * (p.max - p.min);
  if (p.type === "int") v = Math.round(v);
  return v;
};
function fmt(p, v) {
  if (p.options?.length) return p.options[Math.round(v)] ?? v;
  if (p.type === "bool") return v ? "on" : "off";
  const n = Math.abs(v) >= 100 ? Math.round(v) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
  return `${n}${p.unit ? ` ${p.unit}` : ""}`;
}
function control(p, id, onChange) {
  const name = esc(p.name || p.id);
  if (p.options?.length) {
    return { html: `<label class="ctl"><span>${name}</span><select data-id="${esc(id)}">${p.options.map((o, i) => `<option value="${i}"${Math.round(p.value) === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select><output></output></label>`, onChange };
  }
  if (p.type === "bool") return { html: `<label class="ctl"><span>${name}</span><input type="checkbox" data-id="${esc(id)}"${p.value ? " checked" : ""}><output>${fmt(p, p.value)}</output></label>`, onChange };
  return { html: `<label class="ctl"><span>${name}</span><input type="range" min="0" max="1000" step="1" value="${toSlider(p, p.value)}" data-id="${esc(id)}"><output>${esc(fmt(p, p.value))}</output></label>`, onChange };
}
async function renderControls() {
  const s = synths[current];
  if (!s) { $("groups").innerHTML = ""; return; }
  const groups = [];
  const handlers = {};
  const add = (group, p, id, set) => {
    let g = groups.find((x) => x.name === group);
    if (!g) groups.push((g = { name: group, rows: [] }));
    const c = control(p, id, set);
    g.rows.push(c.html);
    handlers[id] = { p, set };
  };
  for (const p of s.getParamList()) if (!HIDDEN.has(p.id)) add(p.group || "Sound", p, p.id, (v) => s.setParam(p.id, v));
  if (current === "Tangle") await tangleControls(s, add);
  $("groups").innerHTML = groups.map((g, i) => `<details${i < 4 || groups.length < 7 ? " open" : ""}><summary>${esc(g.name)}</summary>${g.rows.join("")}</details>`).join("");
  $("groups").querySelectorAll("[data-id]").forEach((el) => {
    const h = handlers[el.dataset.id];
    const out = el.parentElement.querySelector("output");
    el.addEventListener("input", () => {
      const v = el.type === "checkbox" ? (el.checked ? 1 : 0) : el.tagName === "SELECT" ? +el.value : fromSlider(h.p, +el.value);
      h.p.value = v;
      h.set(v);
      if (out) out.textContent = fmt(h.p, v);
      edited();
    });
  });
}
/** Tangle's knobs: each module in the patch, with its own parameters. */
async function tangleControls(s, add) {
  let patch, types;
  try { [patch, types] = await Promise.all([s.tangleGetPatch(), s.tangleModuleTypes()]); } catch { return; }
  const desc = Object.fromEntries((types || []).map((t) => [t.type || t.id, t]));
  const count = {};
  for (const m of patch?.modules || []) {
    const d = desc[m.type];
    if (!d?.params?.length) continue;
    count[m.type] = (count[m.type] || 0) + 1;
    const title = `${d.name || m.type}${(patch.modules.filter((x) => x.type === m.type).length > 1) ? ` ${count[m.type]}` : ""}`;
    for (const q of d.params) {
      if (/^(note|gate)\d+$/.test(q.id)) continue; // sequencer steps: too many for here
      const p = { ...q, value: m.params?.[q.id] ?? q.default };
      add(title, p, `${m.id}:${q.id}`, (v) => s.tangleSetParam(m.id, q.id, v));
    }
  }
}

function renderKeyboard() {
  const drums = current === "Pulsar";
  $("keyboard").hidden = drums;
  $("pads").hidden = !drums;
  if (drums) {
    $("pads").innerHTML = PADS.map(([n, note, k]) => `<button class="pad" type="button" data-note="${note}">${n}<kbd>${k}</kbd></button>`).join("");
    $("playHint").textContent = "Click the pads or press A S D F G H J K.";
    $("octave").textContent = "";
    return;
  }
  const base = 12 * ((BASE_OCT[part] ?? 4) + octave + 1);
  const whites = [], blacks = [];
  for (let i = 0; i <= 24; i++) {
    const midi = base + i, name = NOTE_NAMES[midi % 12], black = name.includes("♯");
    const k = i < KEYS.length ? KEYS[i] : "";
    if (black) blacks.push({ midi, k, at: whites.length }); else whites.push({ midi, k, name, oct: Math.floor(midi / 12) - 1 });
  }
  $("keyboard").style.setProperty("--whites", whites.length);
  $("keyboard").innerHTML = whites.map((w) => `<button class="key white" type="button" data-note="${w.midi}"><kbd>${w.k}</kbd>${w.name === "C" ? `<em>C${w.oct}</em>` : ""}</button>`).join("") +
    blacks.map((b) => `<button class="key black" type="button" data-note="${b.midi}" style="left:calc(var(--kw) * ${b.at} - var(--bw) / 2)"><kbd>${b.k}</kbd></button>`).join("");
  $("octave").textContent = `Octave ${(BASE_OCT[part] ?? 4) + octave} (Z / X)`;
  $("playHint").textContent = "Click the keys or play A W S E D F T G Y H U J K on your computer keyboard.";
}

// ---------------------------------------------------------------- choosing and editing

async function choose(key) {
  const entry = (presets[current] || []).find((p) => p.key === key);
  if (!entry) return;
  const s = await synthFor(current);
  const json = await presetJson(current, entry);
  await s.applyPreset({ ...json, instrument: current });
  prepare(s);
  chosen[current] = { key, name: entry.name, edited: false };
  store.set("beacon.kitSynth", chosen);
  renderPresetSelect();
  await renderControls();
  msg("");
}
let saveTimer = null;
function edited() {
  const ch = chosen[current] || {};
  if (!ch.edited) { ch.edited = true; chosen[current] = ch; renderPresetSelect(); }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const s = synths[current];
    if (!s) return;
    ch.json = await s.capturePreset(ch.name || "Your sound");
    store.set("beacon.kitSynth", chosen);
  }, 400);
}
async function select(instrument, p) {
  stopLoop();
  for (const s of Object.values(synths)) s.allNotesOff();
  current = instrument;
  part = p;
  history.replaceState(null, "", `#${current}${several(current) ? `-${part}` : ""}`);
  $("name").textContent = current;
  $("blurb").textContent = BLURB[current];
  renderTabs();
  renderParts();
  renderPresetSelect();
  renderKeyboard();
  $("groups").innerHTML = `<p class="hint">Loading ${current}…</p>`;
  const s = await synthFor(current);
  const ch = chosen[current];
  if (ch?.edited && ch.json) {
    await s.applyPreset({ ...ch.json, instrument: current });
    prepare(s);
    renderPresetSelect();
    await renderControls();
  } else {
    const byName = ch?.key?.startsWith("?") ? visible().find((x) => x.name === ch.key.slice(1))?.key : null;
    await choose(byName || (ch?.key && visible().some((x) => x.key === ch.key) ? ch.key : visible()[0]?.key));
  }
}
function msg(t) { $("msg").textContent = t; }

// ---------------------------------------------------------------- playing

async function noteOn(n, v = 0.8) {
  const s = await synthFor(current);
  if (ctx.state !== "running") await ctx.resume();
  s.noteOn(n, v, ctx.currentTime);
}
function noteOff(n) { synths[current]?.noteOff(n, ctx?.currentTime ?? 0); }
function hit(n, v = 0.9) { noteOn(n, v).then(() => noteOff.call(null, n)); }

function wirePlaying() {
  const press = (el) => {
    const n = +el.dataset.note;
    el.classList.add("on");
    if (current === "Pulsar") { hit(n); setTimeout(() => el.classList.remove("on"), 120); return; }
    noteOn(n);
    const up = () => { noteOff(n); el.classList.remove("on"); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointerup", up);
  };
  for (const id of ["keyboard", "pads"]) $(id).addEventListener("pointerdown", (e) => { const el = e.target.closest("[data-note]"); if (el) { e.preventDefault(); press(el); } });
  const down = new Set();
  window.addEventListener("keydown", (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
    const k = e.key.toUpperCase();
    if (current === "Pulsar") {
      const pad = PADS.find((p) => p[2] === k);
      if (pad) { hit(pad[1]); flash(pad[1]); }
      return;
    }
    if (k === "Z" || k === "X") { octave = Math.max(-2, Math.min(2, octave + (k === "X" ? 1 : -1))); renderKeyboard(); return; }
    const i = KEYS.indexOf(k);
    if (i < 0 || down.has(k)) return;
    const n = 12 * ((BASE_OCT[part] ?? 4) + octave + 1) + i;
    down.add(k);
    noteOn(n);
    flash(n, true);
    const up = (ev) => { if (ev.key.toUpperCase() !== k) return; down.delete(k); noteOff(n); flash(n, false); window.removeEventListener("keyup", up); };
    window.addEventListener("keyup", up);
  });
}
function flash(n, on) {
  const el = document.querySelector(`[data-note="${n}"]`);
  if (!el) return;
  if (on === undefined) { el.classList.add("on"); setTimeout(() => el.classList.remove("on"), 120); } else el.classList.toggle("on", on);
}

/** The demo loop's notes for a 16th step: [note, velocity, length in steps]. */
function loopNotes(bar, s) {
  const chords = [[57, 60, 64], [53, 57, 60], [55, 59, 62], [52, 55, 59]], roots = [33, 29, 31, 28];
  const ch = chords[bar % 4], root = roots[bar % 4];
  if (current === "Pulsar") {
    const out = [];
    if (s % 8 === 0 || (s === 10 && bar % 2)) out.push([36, 0.9, 1]);
    if (s === 4 || s === 12) out.push([38, 0.8, 1]);
    if (s % 2 === 0 && s !== 14) out.push([42, s % 4 ? 0.45 : 0.6, 1]);
    if (s === 14) out.push([46, 0.5, 1]);
    return out;
  }
  if (part === "bass") return { 0: [[root, 0.9, 3]], 4: [[root, 0.7, 2]], 6: [[root + 12, 0.7, 1]], 8: [[root, 0.85, 3]], 12: [[root + 7, 0.7, 2]], 14: [[root + 10, 0.7, 2]] }[s] || [];
  if (part === "keys") return s === 0 || s === 6 || s === 10 ? ch.map((n) => [n, 0.7, s === 0 ? 5 : 3]) : [];
  if (part === "pad" || part === "texture") return s === 0 ? ch.map((n) => [n - (part === "texture" ? 12 : 0), 0.7, 15]) : [];
  const tune = [[ch[2] + 12, 0], [ch[1] + 12, 4], [ch[0] + 12, 8], [ch[1] + 12, 10], [ch[2] + 12, 12]];
  const hitAt = tune.find((t) => t[1] === s);
  if (part === "pluck") return s % 2 === 0 ? [[ch[(s / 2) % 3] + 12 + (s >= 8 ? 12 : 0), 0.75, 2]] : [];
  return hitAt ? [[hitAt[0], 0.8, s === 12 ? 4 : 2]] : [];
}
async function startLoop() {
  const s = await synthFor(current);
  if (ctx.state !== "running") await ctx.resume();
  loopNext = ctx.currentTime + 0.1;
  loopStep = 0;
  $("loop").setAttribute("aria-pressed", "true");
  $("loop").textContent = "■ Stop loop";
  const steps = $("steps").children;
  loopTimer = setInterval(() => {
    const dur = 60 / +$("bpm").value / 4;
    while (loopNext < ctx.currentTime + 0.12) {
      const bar = Math.floor(loopStep / 16) % 4, st = loopStep % 16;
      for (const [n, v, len] of loopNotes(bar, st)) { s.noteOn(n, v, loopNext); s.noteOff(n, loopNext + len * dur * 0.95); }
      const at = st, when = (loopNext - ctx.currentTime) * 1000;
      setTimeout(() => { for (let i = 0; i < steps.length; i++) steps[i].classList.toggle("on", i === at); }, Math.max(0, when));
      loopNext += dur;
      loopStep++;
    }
  }, 25);
}
function stopLoop() {
  if (!loopTimer) return;
  clearInterval(loopTimer);
  loopTimer = null;
  synths[current]?.allNotesOff();
  $("loop").setAttribute("aria-pressed", "false");
  $("loop").textContent = "▶ Demo loop";
  for (const el of $("steps").children) el.classList.remove("on");
}

function drawScope() {
  const c = $("scope"), g = c.getContext("2d"), data = new Float32Array(analyser.fftSize);
  const draw = () => {
    const w = (c.width = c.clientWidth * devicePixelRatio), h = (c.height = c.clientHeight * devicePixelRatio);
    analyser.getFloatTimeDomainData(data);
    g.clearRect(0, 0, w, h);
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent");
    g.lineWidth = 1.5 * devicePixelRatio;
    g.beginPath();
    for (let i = 0; i < data.length; i++) { const x = (i / data.length) * w, y = h / 2 - data[i] * h * 0.45; i ? g.lineTo(x, y) : g.moveTo(x, y); }
    g.stroke();
    requestAnimationFrame(draw);
  };
  draw();
}

// ---------------------------------------------------------------- wiring

$("steps").innerHTML = Array.from({ length: 16 }, (_, i) => `<i class="${i % 4 ? "" : "beat"}"></i>`).join("");
$("loop").addEventListener("click", () => (loopTimer ? stopLoop() : startLoop()));
$("bpm").addEventListener("input", () => { $("bpmOut").textContent = $("bpm").value; });
$("vol").addEventListener("input", () => { if (master) master.gain.value = +$("vol").value * Math.pow(10, 5 / 20) * 0.7; });
$("preset").addEventListener("change", () => { if ($("preset").value) choose($("preset").value); });
const step = (d) => {
  const list = visible(), at = list.findIndex((p) => p.key === chosen[current]?.key);
  const next = list[(at + d + list.length) % list.length];
  if (next) choose(next.key);
};
$("presetPrev").addEventListener("click", () => step(-1));
$("presetNext").addEventListener("click", () => step(1));
$("presetSave").addEventListener("click", () => { $("saveRow").hidden = !$("saveRow").hidden; $("saveName").focus(); });
$("saveRow").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("saveName").value.trim();
  const s = synths[current];
  if (!name || !s) return;
  const json = await s.capturePreset(name, "Made on the Synths page");
  const mine = store.get(`beacon.kitPresets.${current}`, []).filter((p) => p.name !== name);
  mine.push(json);
  if (!store.set(`beacon.kitPresets.${current}`, mine)) return msg("Couldn't save in this browser.");
  presets[current] = presets[current].filter((p) => p.key !== `u:${name}`);
  presets[current].push({ key: `u:${name}`, name, group: "Yours", part: null, json, description: "Your preset (kept in this browser)." });
  chosen[current] = { key: `u:${name}`, name, edited: false };
  store.set("beacon.kitSynth", chosen);
  $("saveRow").hidden = true;
  $("saveName").value = "";
  renderPresetSelect();
  msg(`Saved ${name}.`);
});
$("presetDelete").addEventListener("click", () => {
  const key = chosen[current]?.key;
  if (!key?.startsWith("u:")) return;
  const name = key.slice(2);
  store.set(`beacon.kitPresets.${current}`, store.get(`beacon.kitPresets.${current}`, []).filter((p) => p.name !== name));
  presets[current] = presets[current].filter((p) => p.key !== key);
  msg(`Deleted ${name}.`);
  choose(visible()[0]?.key);
});
$("reset").addEventListener("click", () => {
  const key = chosen[current]?.key;
  if (key) choose(key);
});
$("copy").addEventListener("click", async () => {
  const s = synths[current];
  if (!s) return;
  const json = JSON.stringify(await s.capturePreset(chosen[current]?.name || current), null, 1);
  $("json").value = json;
  $("json").hidden = false;
  $("applyJson").hidden = true;
  try { await navigator.clipboard.writeText(json); msg("Copied as a SynthKit preset."); } catch { $("json").select(); msg("Select and copy the text below."); }
});
$("paste").addEventListener("click", () => { $("json").hidden = false; $("json").value = ""; $("applyJson").hidden = false; $("json").focus(); });
$("applyJson").addEventListener("click", async () => {
  let json;
  try { json = JSON.parse($("json").value); } catch { return msg("That isn't JSON."); }
  if (!json?.params) return msg("A SynthKit preset has a params object.");
  if (json.instrument && json.instrument !== current) {
    if (!INSTRUMENTS.some(([n]) => n === json.instrument)) return msg(`${json.instrument} isn't one of these synths.`);
    await select(json.instrument, guessPart(json.instrument, json.name || ""));
  }
  const s = await synthFor(current);
  await s.applyPreset({ ...json, instrument: current });
  prepare(s);
  chosen[current] = { key: null, name: json.name || "Pasted sound", edited: true, json };
  store.set("beacon.kitSynth", chosen);
  renderPresetSelect();
  await renderControls();
  msg("Applied.");
});
window.addEventListener("hashchange", () => { const [n, p] = fromHash(); if (n !== current || p !== part) select(n, p); });

// A sound handed over from Music Beacon XR (clicking an instrument there): what that part is playing.
function takeHandoff() {
  try {
    const h = JSON.parse(localStorage.getItem("beacon.synthHandoff"));
    localStorage.removeItem("beacon.synthHandoff");
    if (!h || Date.now() - (h.at || 0) > 60000 || !INSTRUMENTS.some(([n]) => n === h.instrument)) return null;
    current = h.instrument;
    part = INSTRUMENTS.find(([n]) => n === current)[2].includes(h.part) ? h.part : INSTRUMENTS.find(([n]) => n === current)[2][0];
    // Tangle's sound is its patch, which the hand-over can't carry: open its preset by name instead.
    if (h.preset && current !== "Tangle") chosen[current] = { key: null, name: h.preset.name || "Playing now", edited: true, json: h.preset };
    else if (h.name) chosen[current] = { key: `?${h.name}`, name: h.name, edited: false };
    else return null;
    store.set("beacon.kitSynth", chosen);
    return `Loaded the sound the ${PART_LABEL[part] || current} part was playing in Music Beacon XR${h.from ? ` (${h.from})` : ""}.`;
  } catch { return null; }
}

const note = takeHandoff();
renderTabs();
wirePlaying();
loadPresets().then(() => select(current, part)).then(() => { if (note) msg(note); }).catch((e) => msg(`Couldn't start SynthKit: ${e.message}`));
