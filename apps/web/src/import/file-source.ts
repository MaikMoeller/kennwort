/**
 * Where the attached files of an import come from (#195): Kennwort's own export holds them sealed
 * (F-18), any other manager's in plain text. Either way one file at a time is opened, sealed for its
 * entry by the worker and overwritten; the rest of the import (import-files.ts) sees no difference.
 */
import { fileLabel, referenceOf } from "@kennwort/client/entries/entry-files.ts";
import { attachmentField, type Field, type FileProblem, type ImportedFiles } from "@kennwort/core";
import type { Archive } from "@kennwort/core/export-archive";
import type { AttachmentPlace, Result } from "@kennwort/crypto";
import type { FileWork } from "../files/in-worker.ts";
import { type ResealError, type Resealed, reseal } from "../files/reseal.ts";

/** broken: the export has the file, but it does not come out whole */
type SealError = ResealError | "broken";
export type FileSource = {
  /** The size of the file the field stands for, or why it cannot come along */
  find: (field: Field) => Result<number, FileProblem | ResealError>;
  /** The file, sealed for the entry; throws when the export can no longer be read */
  seal: (
    work: FileWork,
    field: Field,
    to: AttachmentPlace,
    signal: AbortSignal,
  ) => Promise<Result<Resealed, SealError>>;
  /** Files no entry names for certain */
  unplaced: ImportedFiles["unplaced"];
  /** Overwrites what of them waits in memory */
  wipe: () => void;
};

/** Kennwort's own export */
export const fromArchive = ({ place, has, chunks }: Omit<Archive, "entries">): FileSource => ({
  find: (field) => {
    if (!has(field)) return { ok: false, error: "not-in-export" };
    const read = referenceOf(field);
    return read.ok ? { ok: true, value: read.value.size } : read;
  },
  seal: (work, field, to, signal) =>
    reseal(work, field, place, to, async () => chunks(field), signal),
  unplaced: [],
  wipe: () => {},
});

/** Another manager's export: what it says of a file is its name, so it has no media type */
export const fromPlain = (files: ImportedFiles): FileSource => ({
  find: files.find,
  seal: async (work, field, to, signal) => {
    const plain = await files.read(field);
    if (!plain) return { ok: false, error: "broken" };
    const file = new Blob([plain as BlobPart]);
    plain.fill(0);
    const sealed = await work({ kind: "seal", file, place: to }, signal);
    if (!sealed.ok) return { ok: false, error: "no-worker" };
    const { secret, chunks } = sealed;
    const named = attachmentField({ name: fileLabel(field), type: "" }, secret);
    secret.key.fill(0);
    return { ok: true, value: { field: named, id: secret.id, chunks } };
  },
  unplaced: files.unplaced,
  wipe: files.wipe,
});
