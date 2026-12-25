/**
 * Merging what a pull or a sync brought into a device as it stands now (K-306, review): a load and
 * a save may run at the same time, so neither replaces the device it started from; the newer
 * version of every entry wins.
 */
import { type Device, newestOf } from "@kennwort/core";

/**
 * What a pull or a sync learned into the device as it is now. A change the server did not take is
 * not among it: whoever made it was told (write-now.ts)
 */
export const withPulled = (now: Device, pulled: Device): Device => ({
  known: newestOf(now.known, pulled.known),
  queue: now.queue,
});
