/**
 * Kennwort's own export with files (F-18, #195), opened from the disk piece by piece: it may be a
 * gigabyte, so only its start and the list of entries are read here, and each file when it is its turn.
 */
import type { ByteSource, ImportError } from "@kennwort/core";
import { type Archive, openArchive } from "@kennwort/core/export-archive";
import { isArchive } from "@kennwort/crypto/export-archive";

/** A file on the disk, read piece by piece */
export const onDisk = (file: Blob): ByteSource => ({
  size: file.size,
  read: async (start, end) => new Uint8Array(await file.slice(start, end).arrayBuffer()),
});

type Opened = { ok: true; value: Archive } | { ok: false; error: ImportError | "unreadable" };

/** The export's entries and the way to its files; undefined for a file that is no such export */
export const openWithFiles = async (
  file: Blob,
  passphrase: string,
): Promise<Opened | undefined> => {
  const source = onDisk(file);
  try {
    if (!isArchive(await source.read(0, Math.min(file.size, 16)))) return undefined;
    return await openArchive(source, passphrase);
  } catch {
    return { ok: false, error: "unreadable" };
  }
};
