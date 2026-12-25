/**
 * The attached files in Kennwort's encrypted export (#195, docs/sicherheitsdesign.md F-18). One after
 * the other they come from the server, are checked whole against their entry and sealed anew for the
 * export; the browser keeps the sealed chunks as Blobs, which it may move to the disk, so the memory
 * holds one file at a time. A file that is gone or damaged is named, never left out in silence; a
 * server that stops answering ends the export, since the rest would be missing too.
 */
import { fileLabel, referenceOf } from "@kennwort/client/entries/entry-files.ts";
import {
  bytes,
  type Connection,
  downloadAttachment,
  type EntryContent,
  exportVaults,
  type Field,
  isAttachment,
} from "@kennwort/core";
import { fitsArchive, missingFile, writeArchiveIndex } from "@kennwort/core/export-archive";
import type { AttachmentPlace } from "@kennwort/crypto";
import { archiveKey, archivePlace } from "@kennwort/crypto/export-archive";
import { type FileWork, inWorker } from "../files/in-worker.ts";
import type { LockTold } from "../files/lock-told.ts";
import { type ResealError, type Resealed, reseal } from "../files/reseal.ts";
import { retried } from "../files/retried.ts";
import type { SourceVault } from "./export.ts";

export type ExportFilesDeps = {
  /** Undefined once the app is locked */
  connection: () => Connection | undefined;
  work?: FileWork | undefined;
  /** What the page tells about the automatic lock */
  lock?: LockTold | undefined;
  /** Before the server is asked again; tests do not wait */
  wait?: (ms: number) => Promise<void>;
};
/** A file that did not make it, with the entry it belongs to */
export type MissingFile = { entry: string; name: string; why: ResealError };
export type FileProgress = { name: string; number: number; of: number; percent: number };
export type ExportRun = {
  signal: AbortSignal;
  onProgress: (progress: FileProgress) => void;
};
export type FilesError =
  | { error: "stopped" }
  /** The server did not deliver this file */
  | { error: "unreachable"; file: string }
  | { error: "no-worker" }
  /** The browser cannot hold as much */
  | { error: "no-space" };
export type BuiltArchive =
  | { ok: true; start: Uint8Array; chunks: Blob[]; missing: MissingFile[] }
  | ({ ok: false } & FilesError);

const attachedIn = (vaults: readonly SourceVault[]) =>
  vaults.flatMap((v) => v.entries.flatMap((entry) => entry.fields.filter(isAttachment)));

/** The files an export of these vaults can take, their size together, and whether that is too much */
export const filesIn = (vaults: readonly SourceVault[]) => {
  const attached = attachedIn(vaults);
  const sizes = attached.flatMap((field) => {
    const read = referenceOf(field);
    return read.ok ? [read.value.size] : [];
  });
  return {
    count: sizes.length,
    unreadable: attached.length - sizes.length,
    size: sizes.reduce((sum, size) => sum + size, 0),
    fits: fitsArchive(sizes),
  };
};

/** The chunks as a Blob the browser really holds: one it had no room for fails only when read */
const kept = async (chunks: readonly Uint8Array[]) => {
  const blob = new Blob([...chunks] as BlobPart[]);
  await blob.slice(blob.size - 1).arrayBuffer();
  return blob;
};

/** A file on its way into the export: its field, the entry it is named in and what it is sealed for */
type Job = { field: Field; entry: string; from: AttachmentPlace };
type Took =
  | { ok: true; value: Resealed; blob: Blob }
  | { ok: false; why: ResealError }
  | { ok: false; end: FilesError };

const jobsIn = (vaults: readonly SourceVault[]): Job[] =>
  vaults.flatMap((vault) =>
    vault.entries.flatMap((content, index) =>
      content.fields.filter(isAttachment).map((field) => ({
        field,
        entry: content.title,
        from: {
          vaultId: bytes(16).parse(vault.idText),
          entryId: bytes(16).parse(vault.ids?.[index]),
        },
      })),
    ),
  );

/** Takes one file, or says what is wrong with it or with the whole export */
const take = async (
  { connection, work = inWorker(), wait }: ExportFilesDeps,
  { signal }: ExportRun,
  { field, from }: Job,
  to: AttachmentPlace,
): Promise<Took> => {
  const answered = { all: true };
  const load = async (id: Uint8Array, size: number) => {
    answered.all = false;
    const chunks = await retried(
      signal,
      async () => {
        const server = connection();
        if (!server) throw new Error("locked");
        return downloadAttachment(server, from, { id, size }, false, { signal });
      },
      wait,
    );
    answered.all = true;
    return chunks;
  };
  const end = (error: FilesError): Took => ({ ok: false, end: error });
  try {
    const sealed = await reseal(work, field, from, to, load, signal);
    if (sealed.ok) return { ...sealed, blob: await kept(sealed.value.chunks) };
    return sealed.error === "no-worker"
      ? end({ error: "no-worker" })
      : { ok: false, why: sealed.error };
  } catch {
    if (signal.aborted) return end({ error: "stopped" });
    // What throws once the server has answered is memory the browser does not have
    return end(
      answered.all ? { error: "no-space" } : { error: "unreachable", file: fileLabel(field) },
    );
  }
};

/** The entry as the export holds it; files taken out of it before (P-29) stay behind */
const exported = (content: EntryContent, fields: ReadonlyMap<Field, Field>): EntryContent => ({
  ...content,
  fields: content.fields.map((field) => fields.get(field) ?? field),
  history: content.history.filter((item) => !isAttachment({ id: item.fieldId })),
});

/** The export of these vaults with their files, or why there is none; then nothing is left of it */
export const buildArchive = async (
  deps: ExportFilesDeps,
  vaults: readonly SourceVault[],
  passphrase: string,
  now: number,
  run: ExportRun,
): Promise<BuiltArchive> => {
  const jobs = jobsIn(vaults);
  const { key, salt } = await archiveKey(passphrase);
  const [chunks, ids, missing]: [Blob[], Uint8Array[], MissingFile[]] = [[], [], []];
  const fields = new Map<Field, Field>();
  for (const [index, job] of jobs.entries()) {
    const name = fileLabel(job.field);
    const percent = Math.round((100 * index) / jobs.length);
    run.onProgress({ name, number: index + 1, of: jobs.length, percent });
    const took = await take(deps, run, job, archivePlace(salt));
    if ("end" in took) {
      key.fill(0);
      return { ok: false, ...took.end };
    }
    fields.set(job.field, took.ok ? took.value.field : missingFile(job.field));
    if (took.ok) {
      chunks.push(took.blob);
      ids.push(took.value.id);
    } else missing.push({ entry: job.entry, name, why: took.why });
  }
  const all = vaults.map(({ name, entries }) => ({
    name,
    entries: entries.map((content) => exported(content, fields)),
  }));
  const payload = { version: 1, exportedAt: now, vaults: exportVaults(all) } as const;
  const start = writeArchiveIndex({ key, salt }, payload, ids);
  key.fill(0);
  if (run.signal.aborted) return { ok: false, error: "stopped" };
  return { ok: true, start, chunks, missing };
};
