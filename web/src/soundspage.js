// Beacon Sounds page (sounds.html): every SynthKit sound the songs choose from
// (src/kitcatalog.js), by part and family, played on SynthKit's web engine
// exactly as the beacon player loads them (the preset, its level trim). Keep or
// Drop marks stay in this browser (localStorage "beacon.soundMarks") and can be
// copied out as a list.

import { KIT_CATALOG } from "./kitcatalog.js";
import { kitInstrument, KIT_INSTRUMENT, KIT_PARTS, RETIRED } from "./kitsounds.js";
import { DRUM_NOTE } from "./kit/kitplayer.js";

const $ = (id) => document.getElementById(id);
const SYNTHKIT = new URL("../synthkit/", import.meta.url);
const BEACON = new URL("../beacon_presets.json", import.meta.url);
const MARKS = "beacon.soundMarks";
const LABEL = { drums: "Drums", bass: "Bass", keys: "Keys", lead: "Lead", pluck: "Pluck", texture: "Texture", pad: "Pad" };
const BPM = 100;

let part = (location.hash.slice(1) in LABEL) ? location.hash.slice(1) : "drums";
let marks = {};
try { marks = JSON.parse(localStorage.getItem(MARKS)) || {}; } catch { /* fresh */ }
const saveMarks = () => { try { localStorage.setItem(MARKS, JSON.stringify(marks)); } catch { /* not kept */ } };

let ctx = null, kit = null, beacon = null, factoryIndex = null;
let playing = null; // {name, synth, timer, gain}
const descriptions = {}; // name -> description (beacon presets)

async function engine() {
  if (kit) return kit;
  ctx = new AudioContext();
  const { loadSynthKit } = await import(new URL("synthkit.js", SYNTHKIT).href);
  kit = await loadSynthKit(ctx);
  return kit;
}
async function presetJson(instrument, name, where) {
  if (where === "beacon") {
    beacon ||= await (await fetch(BEACON)).json();
    return beacon.presets[instrument].find((p) => p.name === name);
  }
  factoryIndex ||= await (await fetch(new URL("presets/factory/index.json", SYNTHKIT))).json();
  const e = factoryIndex[instrument].find((p) => p.name === name);
  return (await fetch(new URL(`presets/factory/${e.file}`, SYNTHKIT))).json();
}

/** Two bars that show the sound off: a beat, a bass line, chords, a tune or a held chord. */
function phrase(p) {
  const step = 60 / BPM / 4, ev = [];
  const chords = [[57, 60, 64], [53, 57, 60]];
  for (let bar = 0; bar < 2; bar++) {
    const t0 = bar * 16 * step;
    if (p === "drums") {
      for (let s = 0; s < 16; s++) {
        if (s % 8 === 0 || s === 10) ev.push([t0 + s * step, DRUM_NOTE.kick, 0.9, 0.1]);
        if (s === 4 || s === 12) ev.push([t0 + s * step, DRUM_NOTE.snare, 0.8, 0.1]);
        if (s % 2 === 0) ev.push([t0 + s * step, s === 14 ? DRUM_NOTE.open : DRUM_NOTE.hat, s % 4 ? 0.45 : 0.6, 0.1]);
      }
    } else if (p === "bass") {
      for (const [s, n, len] of [[0, 33, 3], [4, 33, 2], [6, 40, 2], [8, 29 + (bar ? 0 : 4), 3], [12, 36, 2], [14, 38, 2]]) ev.push([t0 + s * step, n, 0.85, len * step]);
    } else if (p === "keys") {
      for (const s of [0, 6, 10]) for (const n of chords[bar]) ev.push([t0 + s * step, n, 0.7, 3.5 * step]);
    } else if (p === "lead" || p === "pluck") {
      const tune = bar ? [72, 71, 69, 67, 69] : [64, 67, 69, 72, 71];
      const at = p === "pluck" ? [0, 3, 6, 8, 12] : [0, 4, 8, 10, 12];
      tune.forEach((n, i) => ev.push([t0 + at[i] * step, n, 0.8, (p === "pluck" ? 2 : 3.5) * step]));
    } else {
      for (const n of chords[bar]) ev.push([t0, n, 0.7, 15 * step]);
    }
  }
  return { ev, length: 32 * step };
}

async function play(entry, button) {
  const [name, , , trim, where] = entry;
  if (playing?.name === name) return stop();
  stop();
  const status = $("status");
  status.textContent = `Loading ${name}…`;
  try {
    const k = await engine();
    if (ctx.state !== "running") await ctx.resume();
    const instrument = kitInstrument(part, name);
    const synth = await k.createSynth(instrument);
    await synth.applyPreset(await presetJson(instrument, name, where));
    if (instrument === "Prism") { synth.setParam("voice.quality", /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) ? 0 : 2); synth.setParam("out.gain", 1); }
    const gain = ctx.createGain();
    gain.gain.value = Math.pow(10, (5 + (trim || 0)) / 20) * 0.6; // SynthKit's boost and the preset's trim, as the beacon player; a little lower for listening
    synth.connect(gain);
    gain.connect(ctx.destination);
    const { ev, length } = phrase(part);
    const loop = (start) => {
      for (const [t, n, v, len] of ev) { synth.noteOn(n, v, start + t); synth.noteOff(n, start + t + len); }
    };
    let next = ctx.currentTime + 0.1;
    loop(next);
    const timer = setInterval(() => {
      if (ctx.currentTime > next + length - 0.5) { next += length; loop(next); }
    }, 100);
    playing = { name, synth, timer, gain, button };
    button.setAttribute("aria-pressed", "true");
    button.textContent = "■";
    status.textContent = `Playing ${name}`;
  } catch (e) {
    status.textContent = `Couldn't play ${name}: ${e.message}`;
  }
}
function stop() {
  if (!playing) return;
  clearInterval(playing.timer);
  playing.synth.allNotesOff();
  const { synth, gain, button } = playing;
  setTimeout(() => { synth.dispose(); gain.disconnect(); }, 1500);
  button.setAttribute("aria-pressed", "false");
  button.textContent = "▶";
  playing = null;
  $("status").textContent = "Press play on any sound.";
}

function tabs() {
  $("tabs").innerHTML = KIT_PARTS.map((p) => {
    const synths = [KIT_INSTRUMENT[p], ...new Set(KIT_CATALOG[p].map((e) => kitInstrument(p, e[0])).filter((s) => s !== KIT_INSTRUMENT[p]))];
    const fresh = KIT_CATALOG[p].filter((e) => e[6]).length;
    return `<button role="tab" type="button" data-part="${p}" aria-selected="${p === part}">${LABEL[p]}<small>${synths.join(", ")} · ${KIT_CATALOG[p].length}${fresh ? ` · ${fresh} new` : ""}</small></button>`;
  }).join("");
  $("tabs").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => { stop(); part = b.dataset.part; history.replaceState(null, "", `#${part}`); tabs(); list(); }));
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

async function list() {
  const fams = [];
  for (const e of KIT_CATALOG[part]) {
    let f = fams.find((x) => x.family === e[1]);
    if (!f) fams.push((f = { family: e[1], entries: [] }));
    f.entries.push(e);
  }
  fams.sort((a, b) => !!b.entries[0][6] - !!a.entries[0][6]); // the new families first
  if (!beacon) {
    try { beacon = await (await fetch(BEACON)).json(); } catch { beacon = { presets: {} }; }
    for (const list of Object.values(beacon.presets)) for (const p of list) descriptions[p.name] = p.description;
  }
  $("list").innerHTML = fams.map((f) => {
    const blurb = f.family === "SynthKit" ? "SynthKit's own factory presets that the songs keep." : esc((descriptions[f.entries[0][0]] || "").replace(/ Inspired by .*$/, ""));
    return `<section class="family"><h2>${esc(f.family)}${f.entries[0][6] ? ` <span class="new">New</span>` : ""}</h2><p>${blurb}${f.entries[0][6] ? ` Played on ${kitInstrument(part, f.entries[0][0])}, added ${f.entries[0][6]}.` : ""}</p><div class="sounds">${f.entries.map((e, i) => {
      const [name, , energy] = e, m = marks[name];
      const from = (descriptions[name] || "").match(/Inspired by (.*)\.$/)?.[1];
      return `<div class="sound ${m || ""}" data-name="${esc(name)}"><button class="play" type="button" data-i="${i}" data-f="${esc(f.family)}" aria-pressed="false" aria-label="Play ${esc(name)}">▶</button>
        <span class="name">${esc(name)}</span><span class="vote"><button class="k" type="button" aria-pressed="${m === "keep"}">Keep</button><button class="d" type="button" aria-pressed="${m === "drop"}">Drop</button></span>
        <span class="meta">energy ${energy.toFixed(2)}${RETIRED[part]?.includes(name) ? " · retired: only in songs that already have it" : ""}${from ? ` · ${esc(from)}` : ""}</span></div>`;
    }).join("")}</div></section>`;
  }).join("");
  $("list").querySelectorAll(".play").forEach((b) => b.addEventListener("click", () => play(fams.find((f) => f.family === b.dataset.f).entries[+b.dataset.i], b)));
  $("list").querySelectorAll(".sound").forEach((el) => {
    const name = el.dataset.name;
    el.querySelector(".k").addEventListener("click", () => mark(name, "keep"));
    el.querySelector(".d").addEventListener("click", () => mark(name, "drop"));
  });
  tally();
}
function mark(name, how) {
  if (marks[name] === how) delete marks[name];
  else marks[name] = how;
  saveMarks();
  const el = [...$("list").querySelectorAll(".sound")].find((x) => x.dataset.name === name);
  if (el) {
    el.className = `sound ${marks[name] || ""}`;
    el.querySelector(".k").setAttribute("aria-pressed", String(marks[name] === "keep"));
    el.querySelector(".d").setAttribute("aria-pressed", String(marks[name] === "drop"));
  }
  tally();
}
function tally() {
  const keep = Object.values(marks).filter((m) => m === "keep").length, drop = Object.values(marks).filter((m) => m === "drop").length;
  $("tally").textContent = keep || drop ? `${keep} marked Keep, ${drop} marked Drop.` : "Nothing marked yet.";
}
function report() {
  const lines = [];
  for (const p of KIT_PARTS) {
    const keep = KIT_CATALOG[p].filter((e) => marks[e[0]] === "keep").map((e) => e[0]);
    const drop = KIT_CATALOG[p].filter((e) => marks[e[0]] === "drop").map((e) => e[0]);
    if (keep.length || drop.length) lines.push(`${LABEL[p]}: keep ${keep.join(", ") || "-"}; drop ${drop.join(", ") || "-"}`);
  }
  return lines.join("\n") || "No marks yet.";
}

$("stop").addEventListener("click", stop);
$("copy").addEventListener("click", async () => {
  const text = report(), box = $("marks");
  box.value = text;
  box.hidden = false;
  try { await navigator.clipboard.writeText(text); $("tally").textContent += " Copied."; } catch { box.select(); }
});
$("clear").addEventListener("click", () => { marks = {}; saveMarks(); list(); $("marks").hidden = true; });
tabs();
list();
