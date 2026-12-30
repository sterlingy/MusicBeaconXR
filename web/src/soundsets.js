// Sound sets: sounds that go together. Each set is one idea (warm tape, a
// wooden room, a glassy night) and names what every part may play in it, chosen
// so the parts differ in attack, brightness and register. A new song takes one
// set that suits its style and energy, then its sounds from inside it
// (kitsounds.js chooseKits, song.js assignSamples), so its parts belong together
// and two songs on one set still differ. The set's name is stored in `song.set`.
//
// A part's list holds sound families (all of a family's sounds) and single
// sounds. `recorded` is the sampled instruments and how often (0..1) a part that
// has some plays one. `energy` is the songs the set suits. `pads: false` sets
// hold their chords on the keys, so no pad ever plays. `warmth` is how the set
// leans when a song is mixed (songmix.js): 1 warm and dark, with a longer room, a
// warmer bass and a softer top; -1 dry and tight, with a short room, denser drums
// and more pumping. A set whose keys or plucks
// can sound like a pad (holds) has only textures that don't.
//
// The app reads this table from songs/gen_tables.json (web/tools/export_songs.mjs);
// its twin of the code below is scripts/beacon/sound_sets.gd.

import { SOUND_TAILS } from "./kitcatalog.js";

export const SOUND_SETS = {
  song: [
    { name: "Warm tape", warmth: 0.8, energy: [0, 0.6], drums: ["Tape", "Brush", "Pocket", "Boom Bap"], bass: ["Warmth", "Felt", "Rubber", "Sub Floor"], keys: ["Tine", "Glass EP"], lead: ["Reed Lead", "Flute"], pluck: ["Nylon", "Nylon Pluck"], texture: ["Echo Bell", "Hum"], pad: ["Warm Pad"],
      recorded: { odds: 0.4, bass: ["contrabass_pizz"], keys: ["piano"], lead: ["clarinet"] } },
    { name: "Soft acoustic", warmth: 0.2, energy: [0, 0.65], drums: ["Brush", "Hand Toms"], bass: ["Breath", "Felt", "Pluck"], keys: ["Felt Keys"], lead: ["Flute", "Whistle Lead"], pluck: ["Steel", "Nylon", "Harp"], texture: ["Reed Wind", "Mist", "FM Bell"], pad: ["Warm Pad", "Strings"],
      recorded: { odds: 0.8, bass: ["contrabass_pizz", "contrabass"], keys: ["piano"], lead: ["flute", "clarinet", "oboe"], pluck: ["harp", "strings_pizz"], pad: ["strings"] } },
    { name: "Glassy night", warmth: 0, energy: [0, 0.75], drums: ["Tick", "Chime", "Brush"], bass: ["Sub", "Dub", "Octave"], keys: ["Glass Keys"], lead: ["Hollow Lead", "Dusk Lead"], pluck: ["Drops", "Glass Drops", "Bead", "Shimmer"], texture: ["Echo Bell", "FM Bell"], pad: ["Haze Pad", "Veil Pad", "Glass Choir"] },
    { name: "Wooden room", warmth: -0.6, energy: [0.2, 1], drums: ["Hands", "Shuffle", "Hand Toms"], bass: ["Pluck", "Reed", "Hollow Reed"], keys: ["Felt Keys"], lead: ["Reed Lead", "Whistle Lead"], pluck: ["Mallet", "Marimba", "Thumb"], texture: ["Echo Bell", "Grain"], pad: ["Warm Pad"],
      recorded: { odds: 0.7, bass: ["contrabass_pizz", "bassoon"], keys: ["piano"], lead: ["clarinet", "oboe"], pluck: ["marimba", "xylo", "glock"], pad: ["horn"] } },
    { name: "Slow brass", warmth: 0.7, energy: [0.15, 1], drums: ["Hall", "Boom Bap"], bass: ["Tar", "Swell", "Deep Current"], keys: ["Felt Keys"], lead: ["Dusk Lead", "Ribbon Lead"], pluck: ["Steel", "Steel Harp", "Muted Pluck"], texture: ["Hum", "Fifths"], pad: ["Warm Pad"],
      recorded: { odds: 0.75, drums: ["orch_kit"], bass: ["tuba", "bassoon"], keys: ["piano"], lead: ["horn", "trumpet"], pluck: ["strings_pizz"], pad: ["trombone", "horn"] } },
    { name: "Night drive", warmth: -0.3, energy: [0.4, 1], drums: ["Thump", "Pulse", "Classic Eight"], bass: ["Octave", "Engine", "Tar"], keys: ["Prism Keys", "Tine", "Glass Keys"], lead: ["Song Lead", "Ribbon Lead", "Talking Lead"], pluck: ["Palm", "Bead"], texture: ["Shimmer Pulse", "Tide"], pad: ["Warm Pad", "Haze Pad"] },
    { name: "Little organ", warmth: -0.5, energy: [0.15, 1], pads: false, drums: ["Pocket", "Hall", "Shuffle"], bass: ["Sub", "Rubber", "Warmth"], keys: ["Organ"], lead: ["Whistle Lead", "Reed Lead"], pluck: ["Nylon", "Steel"], texture: ["Echo Bell"], pad: ["Warm Pad"],
      recorded: { odds: 0.45, bass: ["contrabass_pizz", "tuba"], lead: ["oboe", "flute"], pluck: ["strings_pizz"] } },
    { name: "Plucked strings", warmth: -0.3, energy: [0.25, 1], drums: ["Hands", "Tick"], bass: ["Felt", "Pluck", "Swell"], keys: ["Felt Keys", "Tine"], lead: ["Flute", "Hollow Lead"], pluck: ["Koto", "Harp"], texture: ["Drone", "Reed Wind"], pad: ["Bloom", "Strings", "Warm Pad"],
      recorded: { odds: 0.5, bass: ["contrabass_pizz"], lead: ["flute"], pluck: ["harp"], pad: ["strings"] } },
  ],
  groove: [
    { name: "Deep pocket", warmth: 0.5, energy: [0, 1], drums: ["Pocket", "Thump", "Deep House"], bass: ["Sub", "Dub", "Rubber"], keys: ["Tine", "Felt Keys"], lead: ["Talking Lead", "Flute"], pluck: ["Muted Pluck", "Palm"], texture: ["Echo Bell", "Hum", "Fifths"], pad: ["Warm Pad"],
      recorded: { odds: 0.35, bass: ["contrabass_pizz"], keys: ["piano"], lead: ["trumpet", "flute"] } },
    { name: "Warm machines", warmth: -0.1, energy: [0.5, 1], drums: ["Pulse", "Classic Eight"], bass: ["Octave", "Engine", "Tar"], keys: ["Prism Keys", "Glass Keys"], lead: ["Ribbon Lead", "Song Lead"], pluck: ["Bead"], texture: ["Shimmer Pulse", "Tide"], pad: ["Warm Pad", "Haze Pad"] },
    { name: "Late organ", warmth: 0.4, energy: [0, 1], pads: false, drums: ["Shuffle", "Boom Bap", "Pocket"], bass: ["Rubber", "Reed", "Felt"], keys: ["Organ"], lead: ["Reed Lead", "Talking Lead"], pluck: ["Palm", "Nylon"], texture: ["Echo Bell"], pad: ["Warm Pad"],
      recorded: { odds: 0.4, bass: ["tuba"], lead: ["trumpet", "clarinet"] } },
    { name: "Wood and skin", warmth: -0.6, energy: [0, 1], drums: ["Hands"], bass: ["Pluck", "Swell", "Warmth"], keys: ["Felt Keys"], lead: ["Whistle Lead", "Flute"], pluck: ["Thumb", "Mallet"], texture: ["Reed Wind", "Grain"], pad: ["Warm Pad", "Strings"],
      recorded: { odds: 0.65, bass: ["contrabass_pizz", "tuba"], keys: ["piano"], lead: ["clarinet", "flute"], pluck: ["marimba", "xylo"], pad: ["strings"] } },
    { name: "Cool glass", warmth: -0.5, energy: [0, 1], drums: ["Tick", "Chime"], bass: ["Sub", "Octave", "Warmth"], keys: ["Glass Keys"], lead: ["Hollow Lead", "Dusk Lead"], pluck: ["Koto", "Barley Drops", "Opal Drops"], texture: ["Glow", "Basic Voice", "Echo Bell"], pad: ["Veil Pad", "Haze Pad", "Opal Choir"] },
    { name: "Rough edges", warmth: 0.3, energy: [0.45, 1], drums: ["Hall", "Thump", "Boom Bap"], bass: ["Engine", "Tar", "Acid Tide", "Wobble Deep"], keys: ["Felt Keys", "Prism Keys"], lead: ["Comet Tail", "Reed Lead"], pluck: ["Palm", "Steel"], texture: ["Grain", "Tide"], pad: ["Warm Pad", "Strings"],
      recorded: { odds: 0.4, drums: ["orch_kit"], bass: ["bassoon"], pad: ["trombone"] } },
  ],
  journey: [
    { name: "Long road", warmth: 0.3, energy: [0, 1], drums: ["Pulse", "Deep House"], bass: ["Engine", "Rubber", "Sub"], keys: ["Felt Keys", "Prism Keys"], lead: ["Ribbon Lead", "Song Lead"], pluck: ["Bead", "Palm"], texture: ["Shimmer Pulse", "Tide"], pad: ["Warm Pad", "Haze Pad"],
      recorded: { odds: 0.35, keys: ["piano"], pad: ["strings"] } },
    { name: "Open sky", warmth: 0.4, energy: [0, 1], drums: ["Thump", "Hall"], bass: ["Octave", "Warmth", "Swell"], keys: ["Glass Keys"], lead: ["Flute", "Dusk Lead"], pluck: ["Harp", "Steel"], texture: ["Glow", "Fifths"], pad: ["Strings", "Bloom", "Warm Pad"],
      recorded: { odds: 0.7, keys: ["piano"], lead: ["horn", "flute"], pluck: ["harp"], pad: ["strings", "horn"] } },
    { name: "Drum circle", warmth: -0.7, energy: [0, 1], drums: ["Hands", "Shuffle"], bass: ["Pluck", "Tar", "Reed"], keys: ["Felt Keys"], lead: ["Whistle Lead", "Reed Lead"], pluck: ["Thumb", "Mallet"], texture: ["Drone", "Reed Wind"], pad: ["Bloom", "Warm Pad"],
      recorded: { odds: 0.7, bass: ["contrabass_pizz", "bassoon"], keys: ["piano"], lead: ["clarinet", "oboe"], pluck: ["marimba", "xylo"], pad: ["strings"] } },
    { name: "Bright machines", warmth: -0.6, energy: [0, 1], drums: ["Tick", "Chime"], bass: ["Reed", "Octave", "Acid Tide", "Riptide Pluck"], keys: ["Glass Keys"], lead: ["Hollow Lead", "Comet Tail"], pluck: ["Koto", "Barley Drops", "Opal Drops"], texture: ["Grain", "Echo Bell"], pad: ["Veil Pad", "Haze Pad"] },
    { name: "Big organ", warmth: 0.1, energy: [0, 1], pads: false, drums: ["Pulse", "Hall"], bass: ["Engine", "Sub", "Dub"], keys: ["Organ"], lead: ["Song Lead", "Hollow Lead"], pluck: ["Palm", "Steel"], texture: ["Echo Bell"], pad: ["Warm Pad"],
      recorded: { odds: 0.45, drums: ["orch_kit"], lead: ["horn", "trumpet"], pluck: ["harp"] } },
    { name: "Brass sunrise", warmth: 0.5, energy: [0, 1], drums: ["Pulse", "Thump"], bass: ["Tar", "Engine", "Rubber"], keys: ["Felt Keys"], lead: ["Ribbon Lead", "Dusk Lead"], pluck: ["Steel", "Steel Harp"], texture: ["Hum", "Fifths", "Basic Voice"], pad: ["Warm Pad"],
      recorded: { odds: 0.75, drums: ["orch_kit"], bass: ["tuba", "bassoon"], keys: ["piano"], lead: ["horn", "trumpet"], pluck: ["strings_pizz"], pad: ["trombone", "horn"] } },
  ],
  ambient: [
    { name: "Still water", warmth: 0.4, energy: [0, 1], drums: ["Brush", "Tape"], bass: ["Breath", "Sub"], keys: ["Felt Keys", "Tine"], lead: ["Flute", "Whistle Lead"], pluck: ["Barley Drops", "Opal Drops", "Harp"], texture: ["Mist", "Hum", "Tide"], pad: ["Warm Pad", "Haze Pad"],
      recorded: { odds: 0.45, keys: ["piano"], lead: ["flute"], pluck: ["harp"] } },
    { name: "Bells at night", warmth: 0, energy: [0, 1], drums: ["Brush", "Chime"], bass: ["Dub", "Sub"], keys: ["Glass Keys"], lead: ["Hollow Lead", "Dusk Lead"], pluck: ["Bell", "Temple Bell", "Shimmer"], texture: ["Echo Bell", "FM Bell"], pad: ["Veil Pad", "Glass Choir", "Warm Pad"],
      recorded: { odds: 0.4, keys: ["piano"], pluck: ["glock"] } },
    { name: "Quiet strings", warmth: 0.2, energy: [0, 1], drums: ["Brush", "Hand Toms"], bass: ["Breath", "Felt"], keys: ["Felt Keys"], lead: ["Flute", "Whistle Lead"], pluck: ["Harp", "Nylon"], texture: ["Reed Wind", "Mist"], pad: ["Strings", "Warm Pad"],
      recorded: { odds: 0.8, bass: ["contrabass", "contrabass_pizz"], keys: ["piano"], lead: ["clarinet", "oboe", "flute"], pluck: ["harp", "strings_pizz"], pad: ["strings"] } },
    { name: "Far horns", warmth: 0.7, energy: [0, 1], drums: ["Hall", "Tape"], bass: ["Warmth", "Tar", "Swell"], keys: ["Felt Keys", "Tine"], lead: ["Dusk Lead", "Ribbon Lead"], pluck: ["Steel", "Marimba"], texture: ["Drone", "Fifths"], pad: ["Warm Pad"],
      recorded: { odds: 0.75, drums: ["orch_kit"], bass: ["tuba", "bassoon", "contrabass"], keys: ["piano"], lead: ["horn"], pluck: ["marimba"], pad: ["horn", "trombone"] } },
    { name: "Small organ", warmth: -0.5, energy: [0.15, 1], pads: false, drums: ["Brush", "Pocket"], bass: ["Felt", "Reed"], keys: ["Organ"], lead: ["Whistle Lead", "Reed Lead"], pluck: ["Nylon", "Thumb"], texture: ["Echo Bell", "FM Bell"], pad: ["Warm Pad"],
      recorded: { odds: 0.45, bass: ["contrabass"], lead: ["oboe", "flute"], pluck: ["harp"] } },
    { name: "Soft machines", warmth: 0.1, energy: [0, 1], drums: ["Tick", "Tape"], bass: ["Tar", "Felt", "Warmth"], keys: ["Tine", "Glass EP", "Prism Keys"], lead: ["Ribbon Lead", "Hollow Lead"], pluck: ["Bead"], texture: ["Shimmer Pulse", "Glow", "Basic Voice"], pad: ["Haze Pad", "Dust Halo", "Aurora Pad", "Warm Pad"] },
    { name: "Wooden garden", warmth: -0.8, energy: [0, 1], drums: ["Hands", "Hand Toms"], bass: ["Breath", "Pluck", "Hollow Reed"], keys: ["Felt Keys"], lead: ["Reed Lead", "Whistle Lead"], pluck: ["Thumb", "Marimba", "Nylon"], texture: ["Drone Garden", "Drone", "Reed Wind"], pad: ["Bloom", "Warm Pad"],
      recorded: { odds: 0.6, bass: ["contrabass_pizz"], lead: ["clarinet"], pluck: ["marimba"] } },
  ],
};

/** How often a style's songs have no pad, only one in the choruses or the build, or one most of the way through. */
export const PAD_PLANS = {
  song: { none: 0.15, lifts: 0.4, full: 0.45 },
  groove: { none: 0.15, lifts: 0.45, full: 0.4 },
  journey: { none: 0.12, lifts: 0.45, full: 0.43 },
  ambient: { none: 0.03, lifts: 0.27, full: 0.7 },
};

/** The set a new song plays and how much pad it has, from its own stream: {set, plan}. */
export function chooseSet(r, song) {
  const all = SOUND_SETS[song.family] || SOUND_SETS.song, e = song.energy;
  const offered = all.filter((s) => e >= s.energy[0] && e <= s.energy[1] && (s.pads !== false || song.tracks.keys.level > 0));
  const set = offered[Math.floor(r() * offered.length)], odds = PAD_PLANS[song.family] || PAD_PLANS.song, roll = r();
  return { set, plan: set.pads === false || roll < odds.none ? "none" : roll < odds.none + odds.lifts ? "lifts" : "full" };
}

/** Whether a set's part may play a sound, by its family or its own name. */
export const inSet = (set, role, family, name) => set[role].includes(family) || set[role].includes(name);

/**
 * Sounds that sound like a pad: still within 9 dB of their start at the end of a
 * two-second note (SOUND_TAILS), 6 dB for keys. Organs, drones and washes, and the
 * long-ringing bells. A recorded pluck or piano never does.
 */
export function holds(role, sound) {
  const t = SOUND_TAILS[role]?.[sound];
  return !!t && t[1] >= (role === "keys" ? -6 : -9);
}

const CHORDS = ["keys", "pluck", "texture"], LIFTS = ["pre", "chorus"], ASIDE = ["intro", "break", "bridge", "outro"];
/** Sections the bass can carry alone: the thin ones, and a bridge that is the song's drop. Anywhere else a part with chord notes plays too. */
const THIN = ["intro", "break", "outro"];

/**
 * One pad-like part at a time, and less pad. In every section at most one of the
 * pad, held keys, long-ringing plucks and a held texture plays: keys and plucks
 * have a part to play, so they win; a held texture and the pad take turns. A
 * section left without harmony gets the keys, a pluck, a texture or the bass.
 * Only `layers`, `enter` and `pad` in the form change, never a note. `loop: 0`
 * on the pad or the texture says the same to a player that only loops the verse
 * with every part (the app).
 */
export function placePads(song, plan) {
  const has = (role) => song.tracks[role].level > 0, held = Object.fromEntries(CHORDS.map((role) => [role, has(role) && holds(role, song.tracks[role].kit.preset)]));
  const form = song.form, lastVerse = form.findLastIndex((f) => f.section === "verse");
  const drop = form.some((f) => f.section === "break") ? -1 : form.findLastIndex((f) => f.section === "bridge");
  const lifts = (f, i) => (song.family === "ambient" ? i === lastVerse : LIFTS.includes(f.section));
  const front = (f) => ["keys", "pluck"].some((role) => held[role] && f.layers[role] > 0);
  const alone = (f) => held.texture && f.layers.texture > 0 && Object.values(f.layers).filter((x) => x > 0).length === 1; // it stays: a section is never only a pad
  const padIn = (f, i, by) => !front(f) && !alone(f) && (by === "full" ? !(held.texture && f.layers.texture > 0 && ASIDE.includes(f.section)) : by === "lifts" && lifts(f, i));
  // A held texture must still be heard somewhere: with less pad if it has to be.
  const heard = (by) => !held.texture || form.some((f, i) => f.layers.texture > 0 && !front(f) && !padIn(f, i, by));
  if (![...CHORDS, "bass"].some(has)) plan = "full";
  else plan = ["full", "lifts", "none"].slice(["full", "lifts", "none"].indexOf(plan)).find((by) => by === "none" || heard(by));
  const rest = (f, role) => {
    f.layers[role] = 0;
    if (!f.enter) return;
    delete f.enter[role];
    // If it was the one playing from the start, the next to enter does instead.
    const on = Object.keys(f.layers).filter((x) => f.layers[x] > 0), first = on.reduce((a, b) => ((f.enter[b] ?? 0) < (f.enter[a] ?? 0) ? b : a));
    delete f.enter[first];
  };
  form.forEach((f, i) => {
    const pad = padIn(f, i, plan);
    if (held.texture && (pad || front(f))) rest(f, "texture");
    if (pad) return;
    f.pad = 0;
    const thin = THIN.includes(f.section) || i === drop, on = (role) => f.layers[role] > 0;
    if (CHORDS.some(on) || (thin && on("bass"))) return;
    const add = [...CHORDS, "bass"].find((role) => has(role) && !on(role));
    if (!add) return;
    f.layers[add] = Math.max(...Object.values(f.layers));
    if (f.enter && thin) f.enter[add] = 0.5;
  });
  const fronts = held.keys || held.pluck, padLoops = !fronts && form.every((f) => f.section !== "verse" || f.pad > 0);
  if (!padLoops) song.pad.loop = 0;
  if (held.texture && (fronts || padLoops)) song.tracks.texture.loop = 0;
}
