/**
 * Merging what a pull or a sync brought into a device as it stands now (K-306, review): a load and
 * a save may run at the same time, so neither replaces the device it started from; the newer
 * version of every entry wins.
 */
import type { Device, Known } from "@kennwort/core";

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

/**
 * What a pull or a sync learned into the device as it is now. A change the server did not take is
 * not among it: whoever made it was told (write-now.ts)
 */
export const withPulled = (now: Device, pulled: Device): Device => ({
  known: newestOf(now.known, pulled.known),
  queue: now.queue,
});
