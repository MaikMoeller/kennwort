/**
 * The attached files of an export into a vault (#195, docs/sicherheitsdesign.md F-18, P-19, P-29),
 * Kennwort's own or another manager's (file-source.ts). Entries without files go first, in batches (run.ts); then each entry with files: they
 * are checked, sealed anew for it under new IDs and keys and uploaded one after the other, and only
 * then the entry is written, naming them. So an import that stops leaves no entry without files it
 * should have, and the same export imported again goes on where it ended. A file that cannot come
 * along is no reason to lose its entry: the entry arrives without it, and the person is told.
 */
import { fileLabel } from "@kennwort/client/entries/entry-files.ts";
import type { ImportWrite, NewWithFiles } from "@kennwort/client/entries/entry-import.ts";
import {
  bytes,
  type Connection,
  cancelAttachment,
  type EntryContent,
  encodeBytes,
  type Field,
  type FileProblem,
  isAttachment,
  type UploadRefusal,
} from "@kennwort/core";
import { type AttachmentPlace, randomBytes } from "@kennwort/crypto";
import { type FileWork, inWorker } from "../files/in-worker.ts";
import type { LockTold } from "../files/lock-told.ts";
import { type ResealError, type Resealed, uploadSealed } from "../files/reseal.ts";
import { retried } from "../files/retried.ts";
import type { FileSource } from "./file-source.ts";
import { BATCH_SIZE, type ImportOutcome, runImport, type SaveBatch } from "./run.ts";

export type ImportFilesDeps = {
  connection: () => Connection | undefined;
  /** Names an uploaded file in an entry that is there already */
  addFile: (vaultIdText: string, entryIdText: string, file: Field) => Promise<{ ok: boolean }>;
  work?: FileWork | undefined;
  /** What the page tells about the automatic lock */
  lock?: LockTold | undefined;
  /** Before the server is asked again; tests do not wait */
  wait?: (ms: number) => Promise<void>;
};
/**
 * not-in-export: never written into it. broken: it does not come out of it whole. unreadable: the
 * export on the disk is gone. unreachable and stopped: the entry was written already with its first
 * files when the import ended
 */
type Why =
  | ResealError
  | UploadRefusal
  | FileProblem
  | "broken"
  | "unreadable"
  | "not-saved"
  | "unreachable"
  | "stopped";
export type MissingFile = { entry: string; name: string; why: Why };
export type FilesOutcome = ImportOutcome & { missing: MissingFile[] };
/** The last entry is there with its first files only: importing again would skip it as a duplicate */
export const endedInEntry = ({ error, missing }: FilesOutcome) =>
  error !== undefined && missing.some(({ why }) => why === "stopped" || why === "unreachable");

export type ImportRun = {
  signal: AbortSignal;
  /** How many entries are through, and the file on its way */
  onProgress: (written: number, file?: string) => void;
};

/**
 * An account may have 20 uploads no entry names yet (P-29), and may be attaching others meanwhile:
 * an entry with more files is written with the first ones and then given the rest, one by one
 */
const FILES_AT_ONCE = 10;

type NewWrite = Extract<ImportWrite, { kind: "new" }>;
const attachedTo = (write: ImportWrite) =>
  write.kind === "new" ? write.content.fields.filter(isAttachment) : [];

/** How many files of these entries the export holds, how large they are, and how many stay out */
export const filesToImport = (
  contents: readonly EntryContent[],
  source: FileSource | undefined,
) => {
  const fields = contents.flatMap((content) => content.fields.filter(isAttachment));
  const sizes = fields.flatMap((field) => {
    const found = source?.find(field);
    return found?.ok ? [found.value] : [];
  });
  return {
    count: sizes.length,
    size: sizes.reduce((sum, size) => sum + size, 0),
    absent: fields.length - sizes.length,
  };
};

/** The import as a whole: where the files come from and go to, and what it has learned on the way */
type Whole = {
  deps: ImportFilesDeps;
  work: FileWork;
  vaultIdText: string;
  source: FileSource;
  signal: AbortSignal;
  onFile: (name: string) => void;
  /** The company has no room for files any more, or too many are under way: no more are tried */
  full: { why?: UploadRefusal };
};
type Ended = "unreachable" | "stopped";
/** What is kept of an uploaded file: not its chunks, or an entry with many files would hold them all */
type Uploaded = Pick<Resealed, "field" | "id">;
type Brought =
  | { ok: true; value: Uploaded }
  | { ok: false; why: Exclude<Why, Ended> }
  | { ok: false; ended: Ended };

/** Opens one file of the export, seals it for the entry and uploads it */
const bring = async (whole: Whole, field: Field, to: AttachmentPlace): Promise<Brought> => {
  const { deps, source, signal, full } = whole;
  const found = source.find(field);
  if (!found.ok) return { ok: false, why: found.error };
  if (signal.aborted) return { ok: false, ended: "stopped" };
  if (full.why) return { ok: false, why: full.why };
  whole.onFile(fileLabel(field));
  const sealed = await source
    .seal(whole.work, field, to, signal)
    .catch(() => ({ ok: false, error: "unreadable" }) as const);
  if (signal.aborted) return { ok: false, ended: "stopped" };
  if (!sealed.ok)
    return sealed.error === "no-worker"
      ? { ok: false, ended: "unreachable" }
      : { ok: false, why: sealed.error };
  const server = deps.connection();
  if (!server) return { ok: false, ended: "unreachable" };
  const again = <T>(upload: () => Promise<T>) => retried(signal, upload, deps.wait);
  const done = await uploadSealed(server, to, sealed.value, signal, again).catch(() => undefined);
  if (!done) return { ok: false, ended: signal.aborted ? "stopped" : "unreachable" };
  if (done.ok) return { ok: true, value: { field: sealed.value.field, id: sealed.value.id } };
  if (done.error !== "attachment-size") full.why = done.error;
  return { ok: false, why: done.error };
};

/** Takes back uploads no entry names; what the server does not hear of it drops after a day */
const takeBack = async (deps: ImportFilesDeps, to: AttachmentPlace, files: readonly Uploaded[]) => {
  const server = deps.connection();
  if (server) await Promise.allSettled(files.map(({ id }) => cancelAttachment(server, to, id)));
};

/** Gives an entry that is written the files it had no room for at once */
const addRest = async (whole: Whole, to: AttachmentPlace, rest: readonly Field[]) => {
  const lost: [Field, Why][] = [];
  const end: { why?: Ended } = {};
  for (const field of rest) {
    const brought: Brought = end.why
      ? { ok: false, ended: end.why }
      : await bring(whole, field, to);
    if ("ended" in brought) end.why = brought.ended;
    if (!brought.ok) lost.push([field, "why" in brought ? brought.why : brought.ended]);
    else {
      const id = encodeBytes(to.entryId);
      const named = await whole.deps.addFile(whole.vaultIdText, id, brought.value.field);
      if (named.ok) continue;
      await takeBack(whole.deps, to, [brought.value]);
      lost.push([field, "not-saved"]);
    }
  }
  return { lost, ended: end.why };
};

/** One entry with its files: written once the first of them are uploaded, or not at all */
const importEntry = async (
  whole: Whole,
  save: SaveBatch,
  write: NewWrite,
): Promise<FilesOutcome> => {
  const to = { vaultId: bytes(16).parse(whole.vaultIdText), entryId: randomBytes(16) };
  const files = attachedTo(write);
  const uploaded: Uploaded[] = [];
  const lost: [Field, Why][] = [];
  const rest = [...files];
  while (rest.length > 0 && uploaded.length < FILES_AT_ONCE) {
    const field = rest.shift() as Field;
    const brought = await bring(whole, field, to);
    if ("ended" in brought) {
      await takeBack(whole.deps, to, uploaded);
      return { imported: 0, unsaved: 1, error: brought.ended, missing: [] };
    }
    if (brought.ok) uploaded.push(brought.value);
    else lost.push([field, brought.why]);
  }
  const withFiles: NewWithFiles = { entryId: to.entryId, files: uploaded.map((f) => f.field) };
  const saved = await runImport(save, [{ ...write, withFiles }], () => {});
  if (saved.imported === 0) {
    await takeBack(whole.deps, to, uploaded);
    return { ...saved, missing: [] };
  }
  const after = await addRest(whole, to, rest);
  const missing = [...lost, ...after.lost].map(([field, why]) => ({
    entry: write.content.title,
    name: fileLabel(field),
    why,
  }));
  return { ...saved, ...(after.ended && { error: after.ended }), missing };
};

const whyNot = (source: FileSource | undefined, field: Field) => {
  const found = source?.find(field);
  return found && !found.ok ? found.error : "not-in-export";
};

/** Entries without files, or whose files all stay out: written as ever, and told of */
const importPlain = async (
  save: SaveBatch,
  writes: readonly ImportWrite[],
  source: FileSource | undefined,
  { onProgress, signal }: ImportRun,
): Promise<FilesOutcome> => {
  const outcome = await runImport(save, writes, onProgress, BATCH_SIZE, signal);
  const written = outcome.error ? writes.slice(0, outcome.imported) : writes;
  const missing = written.flatMap((write) =>
    attachedTo(write).map((field) => ({
      entry: write.kind === "new" ? write.content.title : "",
      name: fileLabel(field),
      why: whyNot(source, field),
    })),
  );
  return { ...outcome, missing };
};

/** Writes the entries and brings along the files the export has of them */
export const importWithFiles = async (
  save: SaveBatch,
  writes: readonly ImportWrite[],
  from: { deps: ImportFilesDeps; vaultIdText: string; source: FileSource | undefined },
  { signal, onProgress }: ImportRun,
): Promise<FilesOutcome> => {
  const { source } = from;
  const comes = (write: ImportWrite): write is NewWrite =>
    source !== undefined && attachedTo(write).some((field) => source.find(field).ok);
  const withFiles = writes.filter(comes);
  const total = await importPlain(
    save,
    writes.filter((write) => !comes(write)),
    source,
    { signal, onProgress },
  );
  if (!source || total.error) return { ...total, unsaved: total.unsaved + withFiles.length };
  const whole = { ...from, source, signal, work: from.deps.work ?? inWorker(), full: {} };
  const plain = writes.length - withFiles.length;
  for (const [index, write] of withFiles.entries()) {
    const onFile = (name: string) => onProgress(plain + index, name);
    const one = await importEntry({ ...whole, onFile }, save, write);
    total.imported += one.imported;
    total.unsaved += one.unsaved;
    total.missing.push(...one.missing);
    if (one.error) {
      const left = withFiles.length - index - 1;
      return { ...total, unsaved: total.unsaved + left, error: one.error };
    }
    onProgress(plain + index + 1);
  }
  return total;
};
