/**
 * An attached file from one place to another (#195, F-16): its chunks are bound to the entry they
 * were sealed for, so whoever takes a file along – a move, an export, an import – checks the whole of
 * it in the worker and seals it anew, under a new ID and key. Of the plaintext only one file at a
 * time is in memory, and it is overwritten.
 */
import { fileLabel, referenceOf } from "@kennwort/client/entries/entry-files.ts";
import {
  attachmentField,
  type Connection,
  cancelAttachment,
  type Field,
  uploadAttachment,
} from "@kennwort/core";
import type { AttachmentPlace } from "@kennwort/crypto";
import type { FileWork } from "./in-worker.ts";

/** no-worker: nothing is wrong with the file; missing: whoever should have the chunks does not */
export type ResealError = "newer" | "damaged" | "missing" | "tampered" | "no-worker";
export type Resealed = { field: Field; id: Uint8Array; chunks: Uint8Array[] };

/** What a media type may look like: the reference comes from whoever attached the file */
const TYPE = /^[\w.+-]{1,60}\/[\w.+-]{1,60}$/;

type Load = (id: Uint8Array, size: number) => Promise<Uint8Array[] | undefined>;
type Took<T> = { ok: true; value: T } | { ok: false; error: ResealError };

/**
 * The file as its field names it, checked whole and in plain text: whoever takes it overwrites it.
 * `load` gives the chunks sealed for `from`
 */
export const openAttached = async (
  work: FileWork,
  field: Field,
  from: AttachmentPlace,
  load: Load,
  signal: AbortSignal,
): Promise<Took<{ bytes: Uint8Array; type: string }>> => {
  const reference = referenceOf(field);
  if (!reference.ok) return reference;
  const { id, key, digest, size, type } = reference.value;
  const chunks = await load(id, size);
  if (!chunks) return { ok: false, error: "missing" };
  const opened = await work(
    { kind: "open", secret: { id, key, digest, size }, place: from, chunks },
    signal,
  );
  key.fill(0);
  if (!opened.ok)
    return { ok: false, error: opened.error === "no-worker" ? "no-worker" : "tampered" };
  return { ok: true, value: { bytes: opened.bytes, type } };
};

/** The same file, sealed for `to` */
export const reseal = async (
  work: FileWork,
  field: Field,
  from: AttachmentPlace,
  to: AttachmentPlace,
  load: Load,
  signal: AbortSignal,
): Promise<Took<Resealed>> => {
  const opened = await openAttached(work, field, from, load, signal);
  if (!opened.ok) return opened;
  const { bytes, type } = opened.value;
  const file = new Blob([bytes as BlobPart]);
  bytes.fill(0);
  const sealed = await work({ kind: "seal", file, place: to }, signal);
  if (!sealed.ok) return { ok: false, error: "no-worker" };
  const named = { name: fileLabel(field), type: TYPE.test(type) ? type : "" };
  const value = attachmentField(named, sealed.secret);
  sealed.secret.key.fill(0);
  return { ok: true, value: { field: value, id: sealed.secret.id, chunks: sealed.chunks } };
};

/**
 * Uploads it for its entry; what is on the server of one that broke off is taken back. `again` may
 * try more than once: an upload goes on with the first chunk the server does not have
 */
export const uploadSealed = (
  server: Connection,
  to: AttachmentPlace,
  { id, chunks }: Resealed,
  signal: AbortSignal,
  again: <T>(upload: () => Promise<T>) => Promise<T> = (upload) => upload(),
) =>
  again(() => uploadAttachment(server, to, { id, chunks }, { signal })).catch((error: unknown) => {
    // It takes room there until then, or until a day has passed
    void cancelAttachment(server, to, id).catch(() => {});
    throw error;
  });
