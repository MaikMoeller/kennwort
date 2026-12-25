/**
 * Deleting an entry (docs/sicherheitsdesign.md, P-09). The trash is a mark in the entry's content,
 * written as its next version like any change: the entry keeps everything and comes back by taking
 * the mark off. Deleting for good writes a tombstone, after which the entry takes no version but
 * another tombstone.
 */
import { idKey } from "../membership/verify-log.ts";
import { type Device, edit, type Pending } from "./device.ts";

const sameEntry = (entryId: Uint8Array) => (op: Pending) => idKey(op.entryId) === idKey(entryId);

/** The entry as the next sync would write it: a waiting change, else what the device knows */
const contentOf = (device: Device, entryId: Uint8Array) =>
  device.queue.find(sameEntry(entryId))?.content ?? device.known.get(idKey(entryId))?.content;

/** Moves the entry to the trash, at this time (Unix seconds); one already there stays as it is */
export const trash = (device: Device, entryId: Uint8Array, now: number): Device => {
  const content = contentOf(device, entryId);
  return content && content.trashedAt === undefined
    ? edit(device, entryId, { ...content, trashedAt: now })
    : device;
};

/** Takes the entry out of the trash, with everything it had */
export const restore = (device: Device, entryId: Uint8Array): Device => {
  const content = contentOf(device, entryId);
  if (content?.trashedAt === undefined) return device;
  const { trashedAt: _, ...kept } = content;
  return edit(device, entryId, kept);
};

/**
 * Deletes the entry for good: a tombstone as its next version, in place of any change that waits.
 * The sync leaves it be if someone took the entry out of the trash meanwhile (isSettled).
 */
export const purge = (device: Device, entryId: Uint8Array): Device => {
  const known = device.known.get(idKey(entryId));
  if (!known || known.gone) return device;
  // What the person saw when deleting: a move to the trash that still waits counts as made
  const queued = device.queue.find(sameEntry(entryId));
  const op: Pending = {
    entryId,
    base: { version: known.version, content: (queued ?? known).content },
    content: known.content,
    gone: true,
  };
  return { ...device, queue: [...device.queue.filter((q) => !sameEntry(entryId)(q)), op] };
};

/**
 * Deletes the entry for good only while this is its newest version, here and on the server: what
 * someone wrote to it since is not deleted unseen. After the sync the device knows whether it went.
 */
export const purgeVersion = (device: Device, entryId: Uint8Array, version: number): Device =>
  device.known.get(idKey(entryId))?.version === version
    ? {
        ...device,
        queue: purge(device, entryId).queue.map((op) =>
          sameEntry(entryId)(op) ? { ...op, exact: true as const } : op,
        ),
      }
    : device;
