/** Two views of a vault's entries brought together: the newer version of every entry wins */
import type { Known } from "./device.ts";

/**
 * Whether theirs replaces mine: a newer version in no older epoch, and only a tombstone above a
 * tombstone. A pull that started from the device before a rotation wrote the entry anew may bring a
 * newer version of the old epoch, which only a writer kept from the rotation makes; the entry's
 * epoch never goes back (P-11). One that started before the device held the tombstone may bring a
 * version above it, which only a writer kept from the tombstone makes; what is gone stays gone
 * (P-09)
 */
const replaces = (mine: Known | undefined, theirs: Known) =>
  !mine ||
  (mine.version < theirs.version &&
    (mine.key?.epoch ?? 0) <= (theirs.key?.epoch ?? 0) &&
    (!mine.gone || theirs.gone === true));

/** Every entry in its newest version from both sides */
export const newestOf = (
  mine: ReadonlyMap<string, Known>,
  theirs: ReadonlyMap<string, Known>,
): Map<string, Known> => {
  const merged = new Map(mine);
  for (const [key, known] of theirs) if (replaces(merged.get(key), known)) merged.set(key, known);
  return merged;
};
