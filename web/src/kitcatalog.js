// What songs choose their SynthKit sounds from, per part: [preset name, family,
// energy it suits, level trim dB, where it lives ("factory": SynthKit's own
// presets; "beacon": data/beacon_presets.json), and for sounds added later the
// synth that plays it and the date it was added]. Written by
// web/tools/design_presets.mjs and design_new_sounds.mjs, with the app's copy
// in data/kit_catalog.json.
export const KIT_CATALOG = {
 "drums": [
  [
   "Classic Eight",
   "SynthKit",
   0.5,
   0,
   "factory"
  ],
  [
   "Boom Bap",
   "SynthKit",
   0.5,
   -4.3,
   "factory"
  ],
  [
   "Deep House",
   "SynthKit",
   0.65,
   -2.2,
   "factory"
  ],
  [
   "Hand Toms",
   "SynthKit",
   0.35,
   4,
   "factory"
  ],
  [
   "Harbor Pocket",
   "Pocket",
   0.35,
   2.7,
   "beacon"
  ],
  [
   "Aquarium Pocket",
   "Pocket",
   0.7,
   2.7,
   "beacon"
  ],
  [
   "Velvet Pocket",
   "Pocket",
   0.55,
   5.2,
   "beacon"
  ],
  [
   "Fog Thump",
   "Thump",
   0.45,
   -2.3,
   "beacon"
  ],
  [
   "Bubble Thump",
   "Thump",
   0.8,
   -0.5,
   "beacon"
  ],
  [
   "Ripple Thump",
   "Thump",
   0.85,
   -2.7,
   "beacon"
  ],
  [
   "Candle Thump",
   "Thump",
   0.5,
   -1.7,
   "beacon"
  ],
  [
   "Lantern Brush",
   "Brush",
   0.2,
   6.1,
   "beacon"
  ],
  [
   "Neon Brush",
   "Brush",
   0.55,
   8.6,
   "beacon"
  ],
  [
   "Reef Brush",
   "Brush",
   0.6,
   3.8,
   "beacon"
  ],
  [
   "Ember Brush",
   "Brush",
   0.4,
   9.2,
   "beacon"
  ],
  [
   "Ashen Brush",
   "Brush",
   0.25,
   1.9,
   "beacon"
  ],
  [
   "Tidewater Tick",
   "Tick",
   0.45,
   3.6,
   "beacon"
  ],
  [
   "Gill Tick",
   "Tick",
   0.8,
   4.6,
   "beacon"
  ],
  [
   "Orchard Tick",
   "Tick",
   0.6,
   1.3,
   "beacon"
  ],
  [
   "Smoke Tick",
   "Tick",
   0.65,
   0.9,
   "beacon"
  ],
  [
   "Lament Tick",
   "Tick",
   0.5,
   0.4,
   "beacon"
  ],
  [
   "Mooring Tape",
   "Tape",
   0.3,
   -3.9,
   "beacon"
  ],
  [
   "Slate Pulse",
   "Pulse",
   0.55,
   -1.9,
   "beacon"
  ],
  [
   "Fizz Pulse",
   "Pulse",
   0.9,
   -2.6,
   "beacon"
  ],
  [
   "Pearl Pulse",
   "Pulse",
   0.9,
   -3.1,
   "beacon"
  ],
  [
   "Amber Pulse",
   "Pulse",
   0.75,
   -0.6,
   "beacon"
  ],
  [
   "Ebb Hands",
   "Hands",
   0.35,
   -0.3,
   "beacon"
  ],
  [
   "Kelp Hands",
   "Hands",
   0.7,
   0.2,
   "beacon"
  ],
  [
   "Lotus Hands",
   "Hands",
   0.75,
   -0.7,
   "beacon"
  ],
  [
   "Hayfield Hands",
   "Hands",
   0.5,
   -0.3,
   "beacon"
  ],
  [
   "Dusk Hands",
   "Hands",
   0.55,
   0.5,
   "beacon"
  ],
  [
   "Longing Hands",
   "Hands",
   0.4,
   -0.5,
   "beacon"
  ],
  [
   "Gull Hall",
   "Hall",
   0.4,
   -1.6,
   "beacon"
  ],
  [
   "Mirror Hall",
   "Hall",
   0.75,
   -0.3,
   "beacon"
  ],
  [
   "Mangrove Hall",
   "Hall",
   0.8,
   -0.6,
   "beacon"
  ],
  [
   "Clover Hall",
   "Hall",
   0.55,
   -1.9,
   "beacon"
  ],
  [
   "Hammock Hall",
   "Hall",
   0.6,
   -0.1,
   "beacon"
  ],
  [
   "Glimmer Shuffle",
   "Shuffle",
   0.6,
   4.6,
   "beacon"
  ],
  [
   "Pool Shuffle",
   "Shuffle",
   0.65,
   3.3,
   "beacon"
  ],
  [
   "Brine Chime",
   "Chime",
   0.5,
   1.5,
   "beacon"
  ],
  [
   "Scale Chime",
   "Chime",
   0.85,
   3,
   "beacon"
  ],
  [
   "Dew Chime",
   "Chime",
   0.9,
   1,
   "beacon"
  ],
  [
   "Hush Chime",
   "Chime",
   0.55,
   2.1,
   "beacon"
  ]
 ],
 "bass": [
  [
   "Deep Current",
   "SynthKit",
   0.5,
   0,
   "factory"
  ],
  [
   "Riptide Pluck",
   "SynthKit",
   0.6,
   8.5,
   "factory"
  ],
  [
   "Sub Floor",
   "SynthKit",
   0.35,
   0.6,
   "factory"
  ],
  [
   "Acid Tide",
   "SynthKit",
   0.8,
   4.3,
   "factory"
  ],
  [
   "Hollow Reed",
   "SynthKit",
   0.4,
   -2.4,
   "factory"
  ],
  [
   "Wobble Deep",
   "SynthKit",
   0.7,
   1.9,
   "factory"
  ],
  [
   "Harbor Sub",
   "Sub",
   0.25,
   -0.8,
   "beacon"
  ],
  [
   "Aquarium Sub",
   "Sub",
   0.6,
   0.3,
   "beacon"
  ],
  [
   "Lagoon Sub",
   "Sub",
   0.65,
   -1.7,
   "beacon"
  ],
  [
   "Meadow Sub",
   "Sub",
   0.4,
   -1.1,
   "beacon"
  ],
  [
   "Velvet Sub",
   "Sub",
   0.45,
   -0.8,
   "beacon"
  ],
  [
   "Fog Warmth",
   "Warmth",
   0.35,
   1.4,
   "beacon"
  ],
  [
   "Bubble Warmth",
   "Warmth",
   0.7,
   1.5,
   "beacon"
  ],
  [
   "Ripple Warmth",
   "Warmth",
   0.75,
   0.8,
   "beacon"
  ],
  [
   "Sunlit Warmth",
   "Warmth",
   0.5,
   0.8,
   "beacon"
  ],
  [
   "Haze Warmth",
   "Warmth",
   0.55,
   2.2,
   "beacon"
  ],
  [
   "Candle Warmth",
   "Warmth",
   0.4,
   0.5,
   "beacon"
  ],
  [
   "Lantern Pluck",
   "Pluck",
   0.5,
   5.2,
   "beacon"
  ],
  [
   "Neon Pluck",
   "Pluck",
   0.85,
   6.3,
   "beacon"
  ],
  [
   "Reef Pluck",
   "Pluck",
   0.9,
   6.6,
   "beacon"
  ],
  [
   "Harvest Pluck",
   "Pluck",
   0.65,
   5.7,
   "beacon"
  ],
  [
   "Ember Pluck",
   "Pluck",
   0.7,
   9.3,
   "beacon"
  ],
  [
   "Ashen Pluck",
   "Pluck",
   0.55,
   10.2,
   "beacon"
  ],
  [
   "Tidewater Reed",
   "Reed",
   0.4,
   -1.5,
   "beacon"
  ],
  [
   "Gill Reed",
   "Reed",
   0.75,
   -0.8,
   "beacon"
  ],
  [
   "Spiral Reed",
   "Reed",
   0.8,
   -2.9,
   "beacon"
  ],
  [
   "Orchard Reed",
   "Reed",
   0.55,
   -2.8,
   "beacon"
  ],
  [
   "Smoke Reed",
   "Reed",
   0.6,
   -0.1,
   "beacon"
  ],
  [
   "Lament Reed",
   "Reed",
   0.45,
   -2.1,
   "beacon"
  ],
  [
   "Mooring Octave",
   "Octave",
   0.45,
   1.8,
   "beacon"
  ],
  [
   "Coral Octave",
   "Octave",
   0.8,
   2.3,
   "beacon"
  ],
  [
   "Fern Octave",
   "Octave",
   0.85,
   0.7,
   "beacon"
  ],
  [
   "Seedling Octave",
   "Octave",
   0.6,
   1.5,
   "beacon"
  ],
  [
   "Lazy Octave",
   "Octave",
   0.65,
   2.9,
   "beacon"
  ],
  [
   "Vesper Octave",
   "Octave",
   0.5,
   2.8,
   "beacon"
  ],
  [
   "Slate Felt",
   "Felt",
   0.2,
   -3.8,
   "beacon"
  ],
  [
   "Fizz Felt",
   "Felt",
   0.55,
   -2.6,
   "beacon"
  ],
  [
   "Pearl Felt",
   "Felt",
   0.6,
   -2.8,
   "beacon"
  ],
  [
   "Golden Felt",
   "Felt",
   0.35,
   -2.7,
   "beacon"
  ],
  [
   "Amber Felt",
   "Felt",
   0.4,
   -3.5,
   "beacon"
  ],
  [
   "Iron Felt",
   "Felt",
   0.25,
   -3.2,
   "beacon"
  ],
  [
   "Ebb Swell",
   "Swell",
   0.55,
   1.1,
   "beacon"
  ],
  [
   "Kelp Swell",
   "Swell",
   0.9,
   0.8,
   "beacon"
  ],
  [
   "Lotus Swell",
   "Swell",
   0.9,
   0.1,
   "beacon"
  ],
  [
   "Hayfield Swell",
   "Swell",
   0.7,
   1.3,
   "beacon"
  ],
  [
   "Dusk Swell",
   "Swell",
   0.75,
   2.2,
   "beacon"
  ],
  [
   "Longing Swell",
   "Swell",
   0.6,
   0.5,
   "beacon"
  ],
  [
   "Gull Dub",
   "Dub",
   0.35,
   6.3,
   "beacon"
  ],
  [
   "Mirror Dub",
   "Dub",
   0.7,
   6.9,
   "beacon"
  ],
  [
   "Mangrove Dub",
   "Dub",
   0.75,
   4.6,
   "beacon"
  ],
  [
   "Clover Dub",
   "Dub",
   0.5,
   7.3,
   "beacon"
  ],
  [
   "Hammock Dub",
   "Dub",
   0.55,
   7,
   "beacon"
  ],
  [
   "Rain Dub",
   "Dub",
   0.4,
   5.3,
   "beacon"
  ],
  [
   "Quay Rubber",
   "Rubber",
   0.5,
   2.2,
   "beacon"
  ],
  [
   "Glimmer Rubber",
   "Rubber",
   0.85,
   2.3,
   "beacon"
  ],
  [
   "Pool Rubber",
   "Rubber",
   0.9,
   1.4,
   "beacon"
  ],
  [
   "Barley Rubber",
   "Rubber",
   0.65,
   1.6,
   "beacon"
  ],
  [
   "Opal Rubber",
   "Rubber",
   0.7,
   2.6,
   "beacon"
  ],
  [
   "Linen Rubber",
   "Rubber",
   0.55,
   1.5,
   "beacon"
  ],
  [
   "Brine Breath",
   "Breath",
   0.15,
   2.6,
   "beacon"
  ],
  [
   "Scale Breath",
   "Breath",
   0.5,
   2.9,
   "beacon"
  ],
  [
   "Dew Breath",
   "Breath",
   0.55,
   1.7,
   "beacon"
  ],
  [
   "Furrow Breath",
   "Breath",
   0.3,
   1.5,
   "beacon"
  ],
  [
   "Sway Breath",
   "Breath",
   0.35,
   3.3,
   "beacon"
  ],
  [
   "Hush Breath",
   "Breath",
   0.2,
   1.3,
   "beacon"
  ],
  [
   "Harbour Engine",
   "Engine",
   0.4,
   0.1,
   "beacon",
   "Undertow",
   "2026-12-30"
  ],
  [
   "Night Engine",
   "Engine",
   0.52,
   0.2,
   "beacon",
   "Undertow",
   "2026-12-30"
  ],
  [
   "Tram Engine",
   "Engine",
   0.62,
   -1.1,
   "beacon",
   "Undertow",
   "2026-12-30"
  ],
  [
   "Diesel Engine",
   "Engine",
   0.72,
   -0.2,
   "beacon",
   "Undertow",
   "2026-12-30"
  ],
  [
   "Turbine Engine",
   "Engine",
   0.82,
   0.8,
   "beacon",
   "Undertow",
   "2026-12-30"
  ],
  [
   "Rail Engine",
   "Engine",
   0.9,
   -0.4,
   "beacon",
   "Undertow",
   "2026-12-30"
  ],
  [
   "Black Tar",
   "Tar",
   0.3,
   2.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "River Tar",
   "Tar",
   0.42,
   4.7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Warm Tar",
   "Tar",
   0.54,
   5.1,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Heavy Tar",
   "Tar",
   0.66,
   -0.2,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Street Tar",
   "Tar",
   0.78,
   -0.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Molten Tar",
   "Tar",
   0.9,
   5.9,
   "beacon",
   "Lumen",
   "2026-12-30"
  ]
 ],
 "keys": [
  [
   "Prism Keys",
   "SynthKit",
   0.5,
   0,
   "factory"
  ],
  [
   "Glass EP",
   "SynthKit",
   0.4,
   1.5,
   "factory"
  ],
  [
   "Harbor Felt Keys",
   "Felt Keys",
   0.25,
   5.8,
   "beacon"
  ],
  [
   "Aquarium Felt Keys",
   "Felt Keys",
   0.6,
   5.6,
   "beacon"
  ],
  [
   "Lagoon Felt Keys",
   "Felt Keys",
   0.65,
   6.9,
   "beacon"
  ],
  [
   "Meadow Felt Keys",
   "Felt Keys",
   0.4,
   8,
   "beacon"
  ],
  [
   "Velvet Felt Keys",
   "Felt Keys",
   0.45,
   6.8,
   "beacon"
  ],
  [
   "Ballad Felt Keys",
   "Felt Keys",
   0.3,
   4.7,
   "beacon"
  ],
  [
   "Fog Tine",
   "Tine",
   0.35,
   -0.1,
   "beacon"
  ],
  [
   "Haze Tine",
   "Tine",
   0.55,
   1.8,
   "beacon"
  ],
  [
   "Candle Tine",
   "Tine",
   0.4,
   -0.1,
   "beacon"
  ],
  [
   "Lantern Organ",
   "Organ",
   0.4,
   -8.3,
   "beacon"
  ],
  [
   "Neon Organ",
   "Organ",
   0.75,
   -7.7,
   "beacon"
  ],
  [
   "Reef Organ",
   "Organ",
   0.8,
   -8.3,
   "beacon"
  ],
  [
   "Harvest Organ",
   "Organ",
   0.55,
   -5.8,
   "beacon"
  ],
  [
   "Ember Organ",
   "Organ",
   0.6,
   -7.5,
   "beacon"
  ],
  [
   "Ashen Organ",
   "Organ",
   0.45,
   -6.2,
   "beacon"
  ],
  [
   "Tidewater Glass Keys",
   "Glass Keys",
   0.3,
   5.2,
   "beacon"
  ],
  [
   "Gill Glass Keys",
   "Glass Keys",
   0.65,
   5,
   "beacon"
  ],
  [
   "Spiral Glass Keys",
   "Glass Keys",
   0.7,
   8.2,
   "beacon"
  ],
  [
   "Orchard Glass Keys",
   "Glass Keys",
   0.45,
   6.3,
   "beacon"
  ],
  [
   "Smoke Glass Keys",
   "Glass Keys",
   0.5,
   8.1,
   "beacon"
  ],
  [
   "Lament Glass Keys",
   "Glass Keys",
   0.35,
   6.7,
   "beacon"
  ]
 ],
 "lead": [
  [
   "Comet Tail",
   "SynthKit",
   0.6,
   0,
   "factory"
  ],
  [
   "Talking Lead",
   "SynthKit",
   0.5,
   -3.1,
   "factory"
  ],
  [
   "Mooring Song Lead",
   "Song Lead",
   0.4,
   1.1,
   "beacon"
  ],
  [
   "Coral Song Lead",
   "Song Lead",
   0.75,
   0.2,
   "beacon"
  ],
  [
   "Fern Song Lead",
   "Song Lead",
   0.8,
   1.4,
   "beacon"
  ],
  [
   "Seedling Song Lead",
   "Song Lead",
   0.55,
   -0.7,
   "beacon"
  ],
  [
   "Lazy Song Lead",
   "Song Lead",
   0.6,
   1.2,
   "beacon"
  ],
  [
   "Vesper Song Lead",
   "Song Lead",
   0.45,
   0.3,
   "beacon"
  ],
  [
   "Slate Flute",
   "Flute",
   0.25,
   -4.6,
   "beacon"
  ],
  [
   "Fizz Flute",
   "Flute",
   0.6,
   -4.2,
   "beacon"
  ],
  [
   "Pearl Flute",
   "Flute",
   0.65,
   -4.5,
   "beacon"
  ],
  [
   "Golden Flute",
   "Flute",
   0.4,
   -4.6,
   "beacon"
  ],
  [
   "Iron Flute",
   "Flute",
   0.3,
   -4.4,
   "beacon"
  ],
  [
   "Silk Ribbon",
   "Ribbon Lead",
   0.3,
   -2.5,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Dune Ribbon",
   "Ribbon Lead",
   0.42,
   -2.5,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Copper Ribbon",
   "Ribbon Lead",
   0.54,
   -3.8,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Harbour Ribbon",
   "Ribbon Lead",
   0.66,
   -3.4,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Signal Ribbon",
   "Ribbon Lead",
   0.78,
   -3.3,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Meteor Ribbon",
   "Ribbon Lead",
   0.88,
   -2.6,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Willow Reed Lead",
   "Reed Lead",
   0.25,
   -4.9,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Marsh Reed Lead",
   "Reed Lead",
   0.37,
   -5.5,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Cane Reed Lead",
   "Reed Lead",
   0.49,
   -6.4,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "River Reed Lead",
   "Reed Lead",
   0.6,
   -6.3,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Lantern Reed Lead",
   "Reed Lead",
   0.72,
   -5.2,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Street Reed Lead",
   "Reed Lead",
   0.84,
   -7.1,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Violet Dusk",
   "Dusk Lead",
   0.18,
   -4.2,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Rainlit Dusk",
   "Dusk Lead",
   0.3,
   -4.6,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Copper Dusk",
   "Dusk Lead",
   0.42,
   -6.4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Skyline Dusk",
   "Dusk Lead",
   0.54,
   -6.6,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Beacon Dusk",
   "Dusk Lead",
   0.66,
   -5.7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Cavern Hollow",
   "Hollow Lead",
   0.28,
   -7.9,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Birch Hollow",
   "Hollow Lead",
   0.4,
   -7.4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Tidal Hollow",
   "Hollow Lead",
   0.52,
   -7.4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Neon Hollow",
   "Hollow Lead",
   0.64,
   -7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Voltage Hollow",
   "Hollow Lead",
   0.88,
   -5.1,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Meadow Whistle",
   "Whistle Lead",
   0.15,
   -8,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Night Whistle",
   "Whistle Lead",
   0.27,
   -7.6,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Hillside Whistle",
   "Whistle Lead",
   0.39,
   -8.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Ferry Whistle",
   "Whistle Lead",
   0.51,
   -10,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Rooftop Whistle",
   "Whistle Lead",
   0.63,
   -7.8,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Station Whistle",
   "Whistle Lead",
   0.75,
   -9.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ]
 ],
 "pluck": [
  [
   "Nylon Pluck",
   "SynthKit",
   0.5,
   0,
   "factory"
  ],
  [
   "Steel Harp",
   "SynthKit",
   0.6,
   -6.4,
   "factory"
  ],
  [
   "Muted Pluck",
   "SynthKit",
   0.55,
   8.2,
   "factory"
  ],
  [
   "Marimba",
   "SynthKit",
   0.45,
   -17.5,
   "factory"
  ],
  [
   "Temple Bell",
   "SynthKit",
   0.2,
   -20.7,
   "factory"
  ],
  [
   "Glass Drops",
   "SynthKit",
   0.3,
   -26.8,
   "factory"
  ],
  [
   "Harbor Nylon",
   "Nylon",
   0.3,
   -0.4,
   "beacon"
  ],
  [
   "Aquarium Nylon",
   "Nylon",
   0.65,
   1.9,
   "beacon"
  ],
  [
   "Lagoon Nylon",
   "Nylon",
   0.7,
   2.5,
   "beacon"
  ],
  [
   "Meadow Nylon",
   "Nylon",
   0.45,
   0.5,
   "beacon"
  ],
  [
   "Velvet Nylon",
   "Nylon",
   0.5,
   -1.8,
   "beacon"
  ],
  [
   "Fog Steel",
   "Steel",
   0.45,
   -3.3,
   "beacon"
  ],
  [
   "Bubble Steel",
   "Steel",
   0.8,
   -3.7,
   "beacon"
  ],
  [
   "Sunlit Steel",
   "Steel",
   0.6,
   -3.9,
   "beacon"
  ],
  [
   "Haze Steel",
   "Steel",
   0.65,
   -4.1,
   "beacon"
  ],
  [
   "Candle Steel",
   "Steel",
   0.5,
   -5.3,
   "beacon"
  ],
  [
   "Lantern Palm",
   "Palm",
   0.45,
   9.2,
   "beacon"
  ],
  [
   "Neon Palm",
   "Palm",
   0.8,
   11,
   "beacon"
  ],
  [
   "Reef Palm",
   "Palm",
   0.85,
   6.9,
   "beacon"
  ],
  [
   "Harvest Palm",
   "Palm",
   0.6,
   6.8,
   "beacon"
  ],
  [
   "Ember Palm",
   "Palm",
   0.65,
   8.5,
   "beacon"
  ],
  [
   "Tidewater Harp",
   "Harp",
   0.2,
   -5.2,
   "beacon"
  ],
  [
   "Gill Harp",
   "Harp",
   0.55,
   -5.7,
   "beacon"
  ],
  [
   "Spiral Harp",
   "Harp",
   0.6,
   -4.8,
   "beacon"
  ],
  [
   "Orchard Harp",
   "Harp",
   0.35,
   -6.7,
   "beacon"
  ],
  [
   "Smoke Harp",
   "Harp",
   0.4,
   -5.5,
   "beacon"
  ],
  [
   "Lament Harp",
   "Harp",
   0.25,
   -7,
   "beacon"
  ],
  [
   "Fern Mallet",
   "Mallet",
   0.75,
   -15.7,
   "beacon"
  ],
  [
   "Seedling Mallet",
   "Mallet",
   0.5,
   -13.4,
   "beacon"
  ],
  [
   "Slate Shimmer",
   "Shimmer",
   0.25,
   -16.2,
   "beacon"
  ],
  [
   "Iron Shimmer",
   "Shimmer",
   0.3,
   -15.6,
   "beacon"
  ],
  [
   "Ebb Thumb",
   "Thumb",
   0.35,
   -8.4,
   "beacon"
  ],
  [
   "Kelp Thumb",
   "Thumb",
   0.7,
   -10.3,
   "beacon"
  ],
  [
   "Hayfield Thumb",
   "Thumb",
   0.5,
   -11,
   "beacon"
  ],
  [
   "Dusk Thumb",
   "Thumb",
   0.55,
   -8.8,
   "beacon"
  ],
  [
   "Gull Bell",
   "Bell",
   0.15,
   -15.7,
   "beacon"
  ],
  [
   "Clover Bell",
   "Bell",
   0.3,
   -16.4,
   "beacon"
  ],
  [
   "Quay Drops",
   "Drops",
   0.4,
   -16.8,
   "beacon"
  ],
  [
   "Barley Drops",
   "Drops",
   0.55,
   -16.2,
   "beacon"
  ],
  [
   "Opal Drops",
   "Drops",
   0.6,
   -13,
   "beacon"
  ],
  [
   "Brine Koto",
   "Koto",
   0.5,
   7.1,
   "beacon"
  ],
  [
   "Scale Koto",
   "Koto",
   0.85,
   4.5,
   "beacon"
  ],
  [
   "Dew Koto",
   "Koto",
   0.9,
   2.3,
   "beacon"
  ],
  [
   "Furrow Koto",
   "Koto",
   0.65,
   0.9,
   "beacon"
  ],
  [
   "Sway Koto",
   "Koto",
   0.7,
   1.4,
   "beacon"
  ],
  [
   "Hush Koto",
   "Koto",
   0.55,
   2,
   "beacon"
  ],
  [
   "Moss Bead",
   "Bead",
   0.2,
   -9,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Clay Bead",
   "Bead",
   0.33,
   -2.9,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Tin Bead",
   "Bead",
   0.46,
   -3.5,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Marble Bead",
   "Bead",
   0.59,
   -4.7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Amber Bead",
   "Bead",
   0.72,
   -0.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Spark Bead",
   "Bead",
   0.85,
   -3.8,
   "beacon",
   "Lumen",
   "2026-12-30"
  ]
 ],
 "texture": [
  [
   "Drone Garden",
   "SynthKit",
   0.25,
   0,
   "factory"
  ],
  [
   "Basic Voice",
   "SynthKit",
   0.5,
   -3.6,
   "factory"
  ],
  [
   "FM Bell",
   "SynthKit",
   0.4,
   -5.2,
   "factory"
  ],
  [
   "Harbor Drone",
   "Drone",
   0.15,
   0.9,
   "beacon"
  ],
  [
   "Aquarium Drone",
   "Drone",
   0.5,
   -0.1,
   "beacon"
  ],
  [
   "Lagoon Drone",
   "Drone",
   0.55,
   0,
   "beacon"
  ],
  [
   "Meadow Drone",
   "Drone",
   0.3,
   0.6,
   "beacon"
  ],
  [
   "Velvet Drone",
   "Drone",
   0.35,
   2.9,
   "beacon"
  ],
  [
   "Ballad Drone",
   "Drone",
   0.2,
   1.9,
   "beacon"
  ],
  [
   "Fog Mist",
   "Mist",
   0.1,
   -0.2,
   "beacon"
  ],
  [
   "Lantern Glow",
   "Glow",
   0.35,
   -10.4,
   "beacon"
  ],
  [
   "Neon Glow",
   "Glow",
   0.7,
   -10.7,
   "beacon"
  ],
  [
   "Reef Glow",
   "Glow",
   0.75,
   -10.8,
   "beacon"
  ],
  [
   "Harvest Glow",
   "Glow",
   0.5,
   -11.1,
   "beacon"
  ],
  [
   "Ember Glow",
   "Glow",
   0.55,
   -9.3,
   "beacon"
  ],
  [
   "Ashen Glow",
   "Glow",
   0.4,
   -11.8,
   "beacon"
  ],
  [
   "Tidewater Shimmer Pulse",
   "Shimmer Pulse",
   0.45,
   -8.7,
   "beacon"
  ],
  [
   "Gill Shimmer Pulse",
   "Shimmer Pulse",
   0.8,
   -8.9,
   "beacon"
  ],
  [
   "Spiral Shimmer Pulse",
   "Shimmer Pulse",
   0.85,
   -9.3,
   "beacon"
  ],
  [
   "Orchard Shimmer Pulse",
   "Shimmer Pulse",
   0.6,
   -9.5,
   "beacon"
  ],
  [
   "Smoke Shimmer Pulse",
   "Shimmer Pulse",
   0.65,
   -7.9,
   "beacon"
  ],
  [
   "Mooring Echo Bell",
   "Echo Bell",
   0.45,
   -3.8,
   "beacon"
  ],
  [
   "Coral Echo Bell",
   "Echo Bell",
   0.8,
   -4.6,
   "beacon"
  ],
  [
   "Fern Echo Bell",
   "Echo Bell",
   0.85,
   -5.5,
   "beacon"
  ],
  [
   "Seedling Echo Bell",
   "Echo Bell",
   0.6,
   -4.4,
   "beacon"
  ],
  [
   "Lazy Echo Bell",
   "Echo Bell",
   0.65,
   -1.9,
   "beacon"
  ],
  [
   "Vesper Echo Bell",
   "Echo Bell",
   0.5,
   -5.8,
   "beacon"
  ],
  [
   "Slate Hum",
   "Hum",
   0.2,
   -0.9,
   "beacon"
  ],
  [
   "Fizz Hum",
   "Hum",
   0.55,
   0.9,
   "beacon"
  ],
  [
   "Amber Hum",
   "Hum",
   0.4,
   2.9,
   "beacon"
  ],
  [
   "Ebb Tide",
   "Tide",
   0.35,
   -2.1,
   "beacon"
  ],
  [
   "Kelp Tide",
   "Tide",
   0.7,
   -3.4,
   "beacon"
  ],
  [
   "Lotus Tide",
   "Tide",
   0.75,
   -3.5,
   "beacon"
  ],
  [
   "Hayfield Tide",
   "Tide",
   0.5,
   -1.7,
   "beacon"
  ],
  [
   "Dusk Tide",
   "Tide",
   0.55,
   -0.9,
   "beacon"
  ],
  [
   "Gull Fifths",
   "Fifths",
   0.3,
   -2.9,
   "beacon"
  ],
  [
   "Mangrove Fifths",
   "Fifths",
   0.7,
   -2.2,
   "beacon"
  ],
  [
   "Hammock Fifths",
   "Fifths",
   0.5,
   -1.7,
   "beacon"
  ],
  [
   "Rain Fifths",
   "Fifths",
   0.35,
   -3.9,
   "beacon"
  ],
  [
   "Quay Grain",
   "Grain",
   0.5,
   -3,
   "beacon"
  ],
  [
   "Glimmer Grain",
   "Grain",
   0.85,
   -3,
   "beacon"
  ],
  [
   "Pool Grain",
   "Grain",
   0.9,
   -2.6,
   "beacon"
  ],
  [
   "Barley Grain",
   "Grain",
   0.65,
   -3.2,
   "beacon"
  ],
  [
   "Opal Grain",
   "Grain",
   0.7,
   -2.6,
   "beacon"
  ],
  [
   "Linen Grain",
   "Grain",
   0.55,
   -3.5,
   "beacon"
  ],
  [
   "Brine Reed Wind",
   "Reed Wind",
   0.25,
   -4.6,
   "beacon"
  ],
  [
   "Scale Reed Wind",
   "Reed Wind",
   0.6,
   -4.8,
   "beacon"
  ],
  [
   "Dew Reed Wind",
   "Reed Wind",
   0.65,
   -5.7,
   "beacon"
  ],
  [
   "Furrow Reed Wind",
   "Reed Wind",
   0.4,
   -4.4,
   "beacon"
  ],
  [
   "Sway Reed Wind",
   "Reed Wind",
   0.45,
   -4.6,
   "beacon"
  ],
  [
   "Hush Reed Wind",
   "Reed Wind",
   0.3,
   -2.9,
   "beacon"
  ]
 ],
 "pad": [
  [
   "Aurora Pad",
   "SynthKit",
   0.4,
   0,
   "factory"
  ],
  [
   "Glass Choir",
   "SynthKit",
   0.3,
   -7.6,
   "factory"
  ],
  [
   "Dust Halo",
   "SynthKit",
   0.3,
   -6.7,
   "factory"
  ],
  [
   "Gull Strings",
   "Strings",
   0.35,
   -2.4,
   "beacon"
  ],
  [
   "Mirror Strings",
   "Strings",
   0.7,
   -3.5,
   "beacon"
  ],
  [
   "Mangrove Strings",
   "Strings",
   0.75,
   -2.7,
   "beacon"
  ],
  [
   "Clover Strings",
   "Strings",
   0.5,
   -3.3,
   "beacon"
  ],
  [
   "Hammock Strings",
   "Strings",
   0.55,
   -3.5,
   "beacon"
  ],
  [
   "Rain Strings",
   "Strings",
   0.4,
   -3,
   "beacon"
  ],
  [
   "Quay Choir",
   "Choir",
   0.25,
   -8.9,
   "beacon"
  ],
  [
   "Glimmer Choir",
   "Choir",
   0.6,
   -8.7,
   "beacon"
  ],
  [
   "Opal Choir",
   "Choir",
   0.45,
   -8.1,
   "beacon"
  ],
  [
   "Brine Bloom",
   "Bloom",
   0.2,
   -6,
   "beacon"
  ],
  [
   "Scale Bloom",
   "Bloom",
   0.55,
   -0.1,
   "beacon"
  ],
  [
   "Dew Bloom",
   "Bloom",
   0.6,
   -2.4,
   "beacon"
  ],
  [
   "Furrow Bloom",
   "Bloom",
   0.35,
   -3.8,
   "beacon"
  ],
  [
   "Sway Bloom",
   "Bloom",
   0.4,
   -0.8,
   "beacon"
  ],
  [
   "Hush Bloom",
   "Bloom",
   0.25,
   -5.8,
   "beacon"
  ],
  [
   "Morning Haze",
   "Haze Pad",
   0.2,
   -5.3,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Valley Haze",
   "Haze Pad",
   0.33,
   -5.2,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Coast Haze",
   "Haze Pad",
   0.46,
   -6.4,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Amber Haze",
   "Haze Pad",
   0.58,
   -6,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "City Haze",
   "Haze Pad",
   0.7,
   -5.4,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Summer Haze",
   "Haze Pad",
   0.82,
   -6,
   "beacon",
   "Prism",
   "2026-12-30"
  ],
  [
   "Frost Veil",
   "Veil Pad",
   0.18,
   -5.4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "River Veil",
   "Veil Pad",
   0.31,
   -3.1,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Lilac Veil",
   "Veil Pad",
   0.44,
   -4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Paper Veil",
   "Veil Pad",
   0.57,
   -5.7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Silver Veil",
   "Veil Pad",
   0.7,
   -5,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Sunrise Veil",
   "Veil Pad",
   0.83,
   -6.5,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Cellar Hearth",
   "Warm Pad",
   0.15,
   -7.4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Ember Hearth",
   "Warm Pad",
   0.22,
   -6.7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Woollen Hearth",
   "Warm Pad",
   0.3,
   -9.7,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Harvest Hearth",
   "Warm Pad",
   0.38,
   -6.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Cedar Hearth",
   "Warm Pad",
   0.46,
   -10.1,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Tidal Hearth",
   "Warm Pad",
   0.52,
   -10.9,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Amber Hearth",
   "Warm Pad",
   0.6,
   -6.3,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Copper Hearth",
   "Warm Pad",
   0.68,
   -7.4,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Velvet Hearth",
   "Warm Pad",
   0.75,
   -9.1,
   "beacon",
   "Lumen",
   "2026-12-30"
  ],
  [
   "Daybreak Hearth",
   "Warm Pad",
   0.84,
   -7.9,
   "beacon",
   "Lumen",
   "2026-12-30"
  ]
 ]
};

/**
 * The written notes (MIDI) each sound can play, per part ("" = the part's base
 * sound, "sample:<id>" = a recorded one): {short, held, high, up}, explained in
 * src/ranges.js. Only the bass is measured so far. Measured by preset_lab.mjs
 * measureRange() each time the lists are written.
 */
export const SOUND_RANGES = {
 bass: {
  "Deep Current": {"short":52,"held":45,"high":79,"up":[-2.1,-4]},
  "Riptide Pluck": {"short":52,"held":45,"high":65,"up":[-3.6,-4.3]},
  "Sub Floor": {"short":52,"held":45,"high":79,"up":[-7.9,-12.1]},
  "Acid Tide": {"short":40,"held":33,"high":67,"up":[-2.2,-3.6]},
  "Hollow Reed": {"short":28,"held":21,"high":48,"up":[-1.3,-2.2]},
  "Wobble Deep": {"short":40,"held":33,"high":67,"up":[-1.8,-3.5]},
  "Harbor Sub": {"short":40,"held":33,"high":67,"up":[-4.3,-5.7]},
  "Aquarium Sub": {"short":40,"held":33,"high":67,"up":[-4.3,-5.9]},
  "Lagoon Sub": {"short":40,"held":33,"high":67,"up":[-3.9,-4.3]},
  "Meadow Sub": {"short":40,"held":33,"high":67,"up":[-3.9,-4.3]},
  "Velvet Sub": {"short":40,"held":33,"high":67,"up":[-3.6,-3.4]},
  "Fog Warmth": {"short":52,"held":45,"high":79,"up":[-2.3,-4.4]},
  "Bubble Warmth": {"short":52,"held":45,"high":79,"up":[-2.8,-4.3]},
  "Ripple Warmth": {"short":40,"held":33,"high":67,"up":[-2.7,-3.4]},
  "Sunlit Warmth": {"short":40,"held":33,"high":67,"up":[-1.7,-2.7]},
  "Haze Warmth": {"short":52,"held":45,"high":79,"up":[-2.3,-3.9]},
  "Candle Warmth": {"short":40,"held":33,"high":67,"up":[-1.6,-3.2]},
  "Lantern Pluck": {"short":52,"held":45,"high":79,"up":[-3.4,-6.2]},
  "Neon Pluck": {"short":52,"held":45,"high":79,"up":[-3.2,-5.7]},
  "Reef Pluck": {"short":40,"held":33,"high":67,"up":[-2,-3.5]},
  "Harvest Pluck": {"short":40,"held":33,"high":67,"up":[-3.3,-4.4]},
  "Ember Pluck": {"short":52,"held":45,"high":79,"up":[-2.4,-4.8]},
  "Ashen Pluck": {"short":40,"held":33,"high":67,"up":[-1.9,-3.4]},
  "Tidewater Reed": {"short":52,"held":45,"high":79,"up":[-3.4,-5.7]},
  "Gill Reed": {"short":52,"held":45,"high":79,"up":[-3.4,-5.9]},
  "Spiral Reed": {"short":40,"held":33,"high":67,"up":[-1.8,-3.5]},
  "Orchard Reed": {"short":40,"held":33,"high":67,"up":[-2.2,-3.4]},
  "Smoke Reed": {"short":52,"held":45,"high":79,"up":[-3.2,-5.6]},
  "Lament Reed": {"short":40,"held":33,"high":67,"up":[-2.6,-2.8]},
  "Mooring Octave": {"short":52,"held":45,"high":79,"up":[-1.8,-3.5]},
  "Coral Octave": {"short":52,"held":45,"high":79,"up":[-2.1,-3.9]},
  "Fern Octave": {"short":40,"held":33,"high":67,"up":[-2,-2.1]},
  "Seedling Octave": {"short":40,"held":33,"high":67,"up":[-1.2,-2.3]},
  "Lazy Octave": {"short":52,"held":45,"high":79,"up":[-2.7,-4.7]},
  "Vesper Octave": {"short":40,"held":33,"high":67,"up":[-1.8,-3.4]},
  "Slate Felt": {"short":40,"held":33,"high":67,"up":[-3,-4.2]},
  "Fizz Felt": {"short":40,"held":33,"high":67,"up":[-3.1,-4.4]},
  "Pearl Felt": {"short":40,"held":33,"high":67,"up":[-3.1,-4.4]},
  "Golden Felt": {"short":40,"held":33,"high":67,"up":[-3,-4.3]},
  "Amber Felt": {"short":40,"held":33,"high":67,"up":[-3,-4]},
  "Iron Felt": {"short":40,"held":33,"high":67,"up":[-3,-4.2]},
  "Ebb Swell": {"short":52,"held":45,"high":78,"up":[-3.8,-5.2]},
  "Kelp Swell": {"short":52,"held":45,"high":79,"up":[-3.6,-4.8]},
  "Lotus Swell": {"short":40,"held":33,"high":67,"up":[-3.7,-4.1]},
  "Hayfield Swell": {"short":40,"held":33,"high":67,"up":[-3.6,-4.1]},
  "Dusk Swell": {"short":52,"held":45,"high":79,"up":[-3.5,-4.9]},
  "Longing Swell": {"short":40,"held":33,"high":67,"up":[-3.7,-4.1]},
  "Gull Dub": {"short":52,"held":45,"high":79,"up":[-3.7,-6.4]},
  "Mirror Dub": {"short":52,"held":45,"high":79,"up":[-3.7,-6.3]},
  "Mangrove Dub": {"short":52,"held":45,"high":79,"up":[-3.7,-6.5]},
  "Clover Dub": {"short":52,"held":45,"high":79,"up":[-3.7,-6.4]},
  "Hammock Dub": {"short":52,"held":45,"high":79,"up":[-3.6,-6.3]},
  "Rain Dub": {"short":52,"held":45,"high":79,"up":[-3.7,-6.4]},
  "Quay Rubber": {"short":52,"held":45,"high":79,"up":[-2.3,-3.4]},
  "Glimmer Rubber": {"short":52,"held":45,"high":79,"up":[-2.3,-3.3]},
  "Pool Rubber": {"short":40,"held":33,"high":67,"up":[-1.5,-1.9]},
  "Barley Rubber": {"short":40,"held":33,"high":67,"up":[-1.5,-1.9]},
  "Opal Rubber": {"short":52,"held":45,"high":79,"up":[-2.3,-3.4]},
  "Linen Rubber": {"short":40,"held":33,"high":67,"up":[-1.2,-1.4]},
  "Brine Breath": {"short":52,"held":45,"high":79,"up":[-5,-8.4]},
  "Scale Breath": {"short":52,"held":45,"high":79,"up":[-5,-8.4]},
  "Dew Breath": {"short":40,"held":33,"high":67,"up":[-5.6,-7.1]},
  "Furrow Breath": {"short":40,"held":33,"high":67,"up":[-5,-6.4]},
  "Sway Breath": {"short":52,"held":45,"high":79,"up":[-5.2,-8.8]},
  "Hush Breath": {"short":40,"held":33,"high":67,"up":[-4.6,-6.2]},
  "Harbour Engine": {"short":52,"held":33,"high":79,"up":[-2.6,-3.7]},
  "Night Engine": {"short":52,"held":45,"high":79,"up":[-2.2,-4.1]},
  "Tram Engine": {"short":52,"held":33,"high":79,"up":[-2.3,-3.7]},
  "Diesel Engine": {"short":52,"held":45,"high":79,"up":[-2.8,-4.1]},
  "Turbine Engine": {"short":40,"held":33,"high":79,"up":[-2,-3.8]},
  "Rail Engine": {"short":52,"held":45,"high":79,"up":[-2.2,-3.9]},
  "Black Tar": {"short":28,"held":21,"high":55,"up":[-0.3,2.5]},
  "River Tar": {"short":28,"held":22,"high":55,"up":[-2.4,-2.5]},
  "Warm Tar": {"short":28,"held":21,"high":55,"up":[0.3,1.3]},
  "Heavy Tar": {"short":28,"held":21,"high":55,"up":[-2.3,-1.6]},
  "Street Tar": {"short":28,"held":21,"high":55,"up":[-2.3,-3.3]},
  "Molten Tar": {"short":28,"held":21,"high":55,"up":[-2.7,-1.1]},
  "": {"short":52,"held":45,"high":71,"up":[-2.9,-4.4]},
  "sample:contrabass_pizz": {"short":28,"held":26,"high":55,"up":[0,0]},
  "sample:contrabass": {"short":28,"held":28,"high":55,"up":[0,0]},
  "sample:tuba": {"short":32,"held":32,"high":55,"up":[0,0]},
  "sample:bassoon": {"short":32,"held":32,"high":55,"up":[0,0]},
 },
};
