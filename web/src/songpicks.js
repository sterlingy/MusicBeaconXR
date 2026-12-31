// Which song each built-in beacon plays.
//
// Every beacon on the globe and the test grid had 16 songs of one style written for it, from the seeds
// `globe:<id>`, `globe:<id>#1`, `globe:<id>#2` and so on, and PICKS says which one was chosen
// (web/tools/pick_songs.mjs chooses them and writes web/src/songpicks_table.js). Beacons
// that aren't in the table play their first. The twelve songs of the second pilot, which the
// user listened to and kept, have spots of their own (PILOT).
import { generateSong } from "./song.js";
import { PICKS } from "./songpicks_table.js";

/** The pilot songs' spots on the globe: cities people look for, none beside another. */
export const PILOT = {
  l50_0: "pilot:90", // London: Dusk Orchard
  "l40_-70": "pilot:546", // New York: Salt Ridge
  "l40_-120": "pilot:77", // San Francisco: Salt Field
  "l-20_-40": "pilot:311", // Rio de Janeiro: Silver Garden
  l40_140: "pilot:439", // Tokyo: Dusk Station
  "l-30_150": "pilot:227", // Sydney: Dusk Garden
  "l-30_20": "pilot:105", // Cape Town: Glass Field
  l30_30: "pilot:160", // Cairo: Ember Meadow
  l20_70: "pilot:262", // Mumbai: Amber Current
  "l60_-20": "pilot:334", // Reykjavik: Silver Station
  "l20_-160": "pilot:499", // Honolulu: Velvet Hollow
  l0_100: "pilot:643", // Singapore: Iron Shore
};
/** Three pilot songs are kept as they were heard, a little different from what the rules write. */
export const AS_HEARD = {
  "pilot:90": { offTheKick: false }, // its bass keeps landing with the kick
  "pilot:77": { leadReverb: 0.311 },
  "pilot:334": { leadReverb: 0.47 },
};

/** The seed a built-in beacon's song is written from. */
export function builtInSeed(kind, id) {
  if (kind === "globe" && PILOT[id]) return PILOT[id];
  const k = PICKS[kind]?.[id];
  return k ? `${kind}:${id}#${k}` : `${kind}:${id}`;
}
/** A built-in beacon's song. */
export function builtInSong(kind, id) {
  const seed = builtInSeed(kind, id), own = AS_HEARD[seed], song = generateSong(seed, own?.offTheKick === false ? { offTheKick: false } : {});
  if (own?.leadReverb) song.tracks.lead.params["reverb.send"] = own.leadReverb;
  return song;
}
