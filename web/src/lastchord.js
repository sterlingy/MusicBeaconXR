// A form entry's own last chord (`last`): the chords a section really plays.

const lasts = new WeakMap(); // form entry -> {progression, last, bars, out}: the same list every time, so a line stays where it's placed
/** A section's chords, bar by bar, ending on its own `last` chord if it has one. */
export function chordsFor(f, progression) {
  if (f.last == null) return progression;
  const was = lasts.get(f);
  if (was && was.progression === progression && was.last === f.last && was.bars === f.bars) return was.out;
  const out = Array.from({ length: f.bars }, (_, i) => (i === f.bars - 1 ? f.last : progression[i % progression.length]));
  lasts.set(f, { progression, last: f.last, bars: f.bars, out });
  return out;
}
