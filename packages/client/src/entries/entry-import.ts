/**
 * Writing imported entries (K-501): a batch of new entries goes through the same path as any new
 * entry (encrypted, signed and bound to entry, vault and version, P-09), but in one sync. A code
 * from an authenticator app can instead go into the field „Einmalcode“ of a login already there
 * (K-503 Teil 2): a new version of that login, built from the content as the device has it at that
 * moment, and refused when the login has another code by then. What
 * the server did not take is not written later either (write-now.ts): an import that stopped must not
 * finish behind the person's back with entries they were told were not imported. The files the content
 * names do not come along: they are sealed for the entry they lay in (F-16, #195). An import that
 * brings files uploads them first, for an entry ID it chose, and gives the fields that name them.
 */
import {
  AT_ONCE,
  addTotp,
  bytes,
  type Device,
  type EntryContent,
  edit,
  encodeBytes,
  type Field,
  idKey,
  type PushRefusal,
  withoutAttachments,
} from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import type { SaveError } from "./entry-store.ts";
import type { WriteNow } from "./write-now.ts";

/** The IDs of the entries stored, how many were not, and the server's limit that kept them out (#181) */
export type Imported = { saved: string[]; unsaved: number; limit?: PushRefusal };

/** Files uploaded already for the entry with this ID, which is to be new (P-29) */
export type NewWithFiles = { entryId: Uint8Array; files: readonly Field[] };
/** A new entry, or a code for the field „Einmalcode“ of a login of the vault */
export type ImportWrite =
  | { kind: "new"; content: EntryContent; withFiles?: NewWithFiles | undefined }
  | { kind: "code"; entryIdText: string; totp: string };

/** The content the login has, with what an earlier write of the same import makes of it */
const contentNow = (device: Device, entryId: Uint8Array) =>
  device.queue.find((op) => idKey(op.entryId) === idKey(entryId))?.content ??
  device.known.get(idKey(entryId))?.content;

/** The device with the code in the login, or as it was when it is no login of the vault or has a code */
const withCode = (device: Device, entryId: Uint8Array, totp: string) => {
  const content = contentNow(device, entryId);
  const added = content && addTotp(content, totp);
  return added?.ok ? edit(device, entryId, added.value) : device;
};

/** A new entry with its own files only */
const contentOf = ({ content, withFiles }: Extract<ImportWrite, { kind: "new" }>) => {
  const plain = withoutAttachments(content);
  return { ...plain, fields: [...plain.fields, ...(withFiles?.files ?? [])] };
};

/** The entry ID a write goes to: a new one, or the login's; nothing for an ID that is none */
const targetOf = (write: ImportWrite) => {
  if (write.kind === "new") return write.withFiles?.entryId ?? randomBytes(16);
  const id = bytes(16).safeParse(write.entryIdText);
  return id.success ? id.data : undefined;
};

export const entryImport = (writeNow: WriteNow) => ({
  /** New entries and codes in one sync, a few on their way at once (issue #339) */
  saveImport: async (
    vaultIdText: string,
    writes: readonly ImportWrite[],
  ): Promise<{ ok: true; value: Imported } | { ok: false; error: SaveError }> => {
    const targets = writes.map(targetOf);
    const entryIds = targets.filter((id) => id !== undefined);
    /** The entries the change queued; a code that went to no login is not among them */
    const written: Uint8Array[] = [];
    const queue = (device: Device) =>
      writes.reduce((d, write, i) => {
        const id = targets[i];
        if (!id) return d;
        const next =
          write.kind === "new" ? edit(d, id, contentOf(write)) : withCode(d, id, write.totp);
        if (next !== d) written.push(id);
        return next;
      }, device);
    const done = await writeNow(vaultIdText, entryIds, queue, undefined, AT_ONCE);
    if (!done.ok) return done;
    const { unsaved, limit } = done.value;
    const left = new Set(unsaved.map(idKey));
    const saved = written.filter((id) => !left.has(idKey(id))).map(encodeBytes);
    const notSaved = writes.length - saved.length;
    return {
      ok: true,
      value: { saved, unsaved: notSaved, ...(limit && notSaved > 0 ? { limit } : {}) },
    };
  },
});
