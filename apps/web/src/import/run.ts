/**
 * Writing an import (K-501): batch by batch through the entry store's normal write path, so every
 * entry is encrypted, signed and bound like one made by hand (P-09); the progress after each
 * batch. The first batch the store refuses (rotation due, offline, read only) ends the import:
 * the rest is not written, and nothing of a refused batch stays queued (entry-import.ts).
 */
import type { Imported, ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";

export type SaveBatch = (
  batch: ImportWrite[],
) => Promise<{ ok: true; value: Imported } | { ok: false; error: SaveError }>;

export type ImportOutcome = { imported: number; unsaved: number; error?: SaveError | "stopped" };

/** One sync per batch: small enough for steady progress, large enough not to pull for each entry */
export const BATCH_SIZE = 25;

export const runImport = async (
  save: SaveBatch,
  contents: readonly ImportWrite[],
  onProgress: (written: number) => void,
  size = BATCH_SIZE,
  signal?: AbortSignal,
): Promise<ImportOutcome> => {
  let imported = 0;
  let unsaved = 0;
  for (let start = 0; start < contents.length; start += size) {
    if (signal?.aborted) return { imported, unsaved: contents.length - imported, error: "stopped" };
    const batch = contents.slice(start, start + size);
    const saved = await save(batch);
    if (!saved.ok) return { imported, unsaved: contents.length - imported, error: saved.error };
    imported += saved.value.saved.length;
    // A limit of the server (#181): the next batch would meet it too
    if (saved.value.limit)
      return { imported, unsaved: contents.length - imported, error: saved.value.limit };
    unsaved += saved.value.unsaved;
    onProgress(start + batch.length);
  }
  return { imported, unsaved };
};
