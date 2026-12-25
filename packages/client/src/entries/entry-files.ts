/**
 * The files attached to an entry (#195, docs/sicherheitsdesign.md P-29) as the app shows them, and
 * naming or dropping one in the entry. The bytes travel apart from the entry (attachment-transfer.ts
 * in the core): a file is uploaded whole before addFile names it, so an entry never points to a file
 * that is not there; the core tells the server the files of every version (attachment-claims.ts).
 */
import {
  type Attachment,
  bytes,
  type Device,
  type EntryContent,
  edit,
  type Field,
  idKey,
  isAttachment,
  MAX_ATTACHMENT_SIZE,
  marksOf,
  REMOVED_ATTACHMENT_SECONDS,
  readAttachment,
  removeAttachment,
  removedAttachments,
  tickOff,
} from "@kennwort/core";
import { m } from "@kennwort/ui/messages";
import { queuedAsBefore } from "./entry-import.ts";
import type { SaveError, SyncChange, VaultState } from "./entry-store.ts";
import { safeFileName } from "./file-name.ts";

/** A file as list and detail show it: never the reference itself, which holds the file's key */
export type ShownFile = {
  fieldId: string;
  /** The cleaned name (file-name.ts) */
  name: string;
  /** The media type its author named, never to be trusted; undefined when it cannot be read */
  type?: string;
  /** In bytes, without padding; undefined when the reference cannot be read */
  size?: number;
  /** Why the reference opens nothing: written by a later version of the app, or damaged */
  unreadable?: "newer" | "damaged";
  /** Someone who left could read it (P-11), and nobody replaced it or ticked it off since */
  toChange?: true;
};
/** A file taken out of the entry, and until when (Unix seconds) the server still has it */
export type RemovedFile = ShownFile & { removedAt: number; until: number };

export const fileLabel = (field: Pick<Field, "name">) => safeFileName(field.name, m.file_unnamed());

/**
 * What the entry says of the file, or why it says nothing this app can use. The apps attach at most
 * MAX_ATTACHMENT_SIZE: a larger size is made up, and would have a device load without end
 */
export const referenceOf = (
  field: Field,
): { ok: true; value: Attachment } | { ok: false; error: "newer" | "damaged" } => {
  const read = readAttachment(field);
  if (read?.ok && read.value.size <= MAX_ATTACHMENT_SIZE) return read;
  const newer = read && !read.ok && read.error === "unknown-version";
  return { ok: false, error: newer ? "newer" : "damaged" };
};

const shownFile = (field: Field): ShownFile => {
  const read = referenceOf(field);
  const named = { fieldId: field.id, name: fileLabel(field) };
  return read.ok
    ? { ...named, type: read.value.type, size: read.value.size }
    : { ...named, unreadable: read.error };
};

/** The files of an entry, in the order they were attached */
export const filesOf = (content: EntryContent): ShownFile[] => {
  const marked = new Set(marksOf(content).flatMap((mark) => mark.fields));
  return content.fields
    .filter(isAttachment)
    .map((field) => ({ ...shownFile(field), ...(marked.has(field.id) && { toChange: true }) }));
};

const seconds = () => Math.floor(Date.now() / 1000);

/** The files taken out of the entry that can still be opened, the last one first */
export const removedFilesOf = (content: EntryContent, now = seconds()): RemovedFile[] =>
  removedAttachments(content, now).map(({ field, removedAt }) => ({
    ...shownFile(field),
    removedAt,
    until: removedAt + REMOVED_ATTACHMENT_SECONDS,
  }));

/** The field of a file the entry has, or had until lately: with what opens it */
export const fileField = (content: EntryContent, fieldId: string): Field | undefined =>
  content.fields.find((field) => field.id === fieldId && isAttachment(field)) ??
  removedAttachments(content, seconds()).find(({ field }) => field.id === fieldId)?.field;

type Saved = { ok: true; value: string } | { ok: false; error: SaveError };

/** The content as the next sync would write it; none for an entry that is gone or about to be */
const contentNow = (device: Device, entryId: Uint8Array) => {
  const known = device.known.get(idKey(entryId));
  const queued = device.queue.find((op) => idKey(op.entryId) === idKey(entryId));
  return known?.gone || queued?.gone ? undefined : (queued?.content ?? known?.content);
};

export const entryFiles = (
  syncChange: SyncChange,
  current: (vaultIdText: string) => VaultState | undefined,
  update: (vaultIdText: string, change: (state: VaultState) => VaultState) => void,
) => {
  /**
   * Changes the entry as the device has it at that moment, saved now or not at all: what the server
   * did not take leaves the queue, since the person was told it was not done
   */
  const change = async (
    vaultIdText: string,
    entryIdText: string,
    make: (device: Device, entryId: Uint8Array, now: EntryContent) => Device,
  ): Promise<Saved> => {
    const entryId = bytes(16).safeParse(entryIdText);
    if (!entryId.success) return { ok: false, error: "not-saved" };
    const before = current(vaultIdText)?.device.queue ?? [];
    const saved = await syncChange(vaultIdText, entryId.data, (device) => {
      const content = contentNow(device, entryId.data);
      return content ? make(device, entryId.data, content) : device;
    });
    if (!saved.ok) {
      update(vaultIdText, (state) => queuedAsBefore(state, before, [entryId.data]));
      return saved;
    }
    const known = saved.value.known.get(idKey(entryId.data));
    // Deleted meanwhile, here or elsewhere: nothing names the file
    return known && !known.gone
      ? { ok: true, value: entryIdText }
      : { ok: false, error: "not-saved" };
  };
  return {
    /** Names an uploaded file in its entry; once more, after an answer that got lost, adds nothing */
    addFile: (vaultIdText: string, entryIdText: string, file: Field) =>
      change(vaultIdText, entryIdText, (device, id, now) =>
        edit(device, id, { ...now, fields: [...now.fields.filter((f) => f.id !== file.id), file] }),
      ),
    /**
     * Takes a file out of its entry, whose history keeps it as long as the server does: another 30
     * days (P-29)
     */
    removeFile: (vaultIdText: string, entryIdText: string, fieldId: string) =>
      change(vaultIdText, entryIdText, (device, id, now) =>
        edit(device, id, removeAttachment(now, fieldId, seconds())),
      ),
    /** The file may stay as it is although someone who left could read it (P-11) */
    tickOffFile: (vaultIdText: string, entryIdText: string, fieldId: string) =>
      change(vaultIdText, entryIdText, (device, id) => tickOff(device, id, fieldId)),
  };
};
