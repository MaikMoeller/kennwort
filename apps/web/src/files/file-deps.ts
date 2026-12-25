/** What the attached files need of the open account (files-wiring.tsx), and what they share */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import { bytes, type Connection, type EntryContent, type Field } from "@kennwort/core";
import type { AttachmentPlace } from "@kennwort/crypto";
import { createSignal } from "solid-js";
import type { FileWork } from "./in-worker.ts";

export type Saved = { ok: true; value: string } | { ok: false; error: SaveError };
export type FileDeps = {
  /** Undefined once the app is locked */
  connection: () => Connection | undefined;
  /** The entry as stored, its own or a shared one; the files' keys stand only there */
  contentOf: (entry: ShownEntry) => EntryContent | undefined;
  addFile: (vaultIdText: string, entryIdText: string, file: Field) => Promise<Saved>;
  removeFile: (vaultIdText: string, entryIdText: string, fieldId: string) => Promise<Saved>;
  tickOffFile: (vaultIdText: string, entryIdText: string, fieldId: string) => Promise<Saved>;
  work: FileWork;
  /** Hands the opened file to the browser as a download; none in the mobile app */
  save?: ((bytes: Uint8Array, name: string) => void) | undefined;
  /** Decodes an image to pixels */
  decode: (image: Blob) => Promise<ImageBitmap>;
};

/** The entry a file is sealed for (F-16) */
export const placeOf = (entry: ShownEntry): AttachmentPlace | undefined => {
  const vaultId = bytes(16).safeParse(entry.vault);
  const entryId = bytes(16).safeParse(entry.id);
  return vaultId.success && entryId.success
    ? { vaultId: vaultId.data, entryId: entryId.data }
    : undefined;
};

/** A list on screen whose items change one at a time, each by its key */
export const createItems = <T extends { key: string }>() => {
  const [items, setItems] = createSignal<readonly T[]>([]);
  return {
    items,
    add: (item: T) => setItems((now) => [...now.filter((one) => one.key !== item.key), item]),
    patch: (key: string, change: Partial<T>) =>
      setItems((now) => now.map((one) => (one.key === key ? { ...one, ...change } : one))),
    drop: (key: string) => setItems((now) => now.filter((one) => one.key !== key)),
    clear: () => setItems([]),
  };
};
