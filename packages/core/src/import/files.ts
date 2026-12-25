/**
 * The files attached to the entries of another manager's export (#195, docs/sicherheitsdesign.md
 * P-19). A parser only says which file an entry names (`fileField`) and which files the export has;
 * here the two come together. What an entry gets is the field of a file no export had, a name and
 * nothing that opens anything, so an entry that is written without its file is no worse than that;
 * the import seals and uploads the file and puts its own field there.
 *
 * All of it comes from outside. A file larger than one the apps attach stays out, and so does what
 * goes beyond the limits of Kennwort's own export: counted by entry, since each gets a copy of its
 * own, also of a file a thousand entries name.
 */
import { attachmentLength } from "@kennwort/crypto";
import { err, ok, type Result } from "../result.ts";
import { ATTACHMENT_FIELD, isAttachment, MAX_ATTACHMENT_SIZE } from "../sync/attachment.ts";
import type { Field } from "../sync/content.ts";
import type { DraftField } from "./entry.ts";
import type { ImportedEntry } from "./types.ts";

/**
 * What an export takes of files, counted as they are padded: as much as a company may store unless
 * its operator allows more, and as a browser can hold until the download is written
 */
export const ARCHIVE_LIMITS = Object.freeze({ bytes: 1024 * 1024 * 1024, files: 10_000 });

/** The field of a file that is not in the export: its name, and nothing that opens anything */
export const missingFile = (field: Field): Field => ({ ...field, value: "{}" });

/** A file the export has. `read` gives a copy; undefined when it is damaged or packed unreadably */
export type FoundFile = {
  size: number;
  read: () => Promise<Uint8Array | undefined>;
  /** What to call it, and the entry it seems to belong to, should no entry name it */
  name?: string;
  entry?: string | undefined;
};

export type FileProblem = "too-large" | "too-many" | "not-in-export";
export type ImportedFiles = {
  /** The size of the file a field of the entries stands for, or why it cannot come along */
  find: (field: Field) => Result<number, FileProblem>;
  /** Its bytes, a copy; undefined when they do not come out whole */
  read: (field: Field) => Promise<Uint8Array | undefined>;
  /** Files of the export no entry names for certain */
  unplaced: { name: string; entry?: string | undefined }[];
  /** Overwrites what of the files waits in memory (KeePass's database): nothing is read after it */
  wipe: () => void;
};

/** What a parser gives an entry for a file: the name, and by which key the export has it, if at all */
export const fileField = (key: string | undefined, name: string): DraftField => ({
  id: ATTACHMENT_FIELD,
  name,
  value: JSON.stringify({ file: key }),
  kind: "secret",
});
const keyOf = (field: Field): string => JSON.parse(field.value).file;

/** Lets files in as long as there is room */
const doorkeeper = () => {
  const room: { files: number; bytes: number } = { ...ARCHIVE_LIMITS };
  return (file: FoundFile | undefined): Result<FoundFile, FileProblem> => {
    if (!file) return err("not-in-export");
    if (file.size > MAX_ATTACHMENT_SIZE) return err("too-large");
    const length = attachmentLength(file.size);
    if (room.files === 0 || room.bytes < length) return err("too-many");
    room.files -= 1;
    room.bytes -= length;
    return ok(file);
  };
};

/** The entries as the import takes them, with the files the export has, each under its key */
export const withFiles = (
  entries: readonly ImportedEntry[],
  found: ReadonlyMap<string, FoundFile>,
  wipe: () => void = () => {},
): { ok: true; value: ImportedEntry[]; files: ImportedFiles } => {
  const admit = doorkeeper();
  const byField = new Map<string, Result<FoundFile, FileProblem>>();
  const named = new Set<string>();
  const placed = (field: Field): Field => {
    if (!isAttachment(field)) return field;
    const key = keyOf(field);
    const id = `${ATTACHMENT_FIELD}${byField.size + 1}`;
    named.add(key);
    byField.set(id, admit(found.get(key)));
    return missingFile({ ...field, id });
  };
  const value = entries.map((entry) => ({
    ...entry,
    content: { ...entry.content, fields: entry.content.fields.map(placed) },
  }));
  const fileOf = ({ id }: Field) => byField.get(id) ?? err("not-in-export");
  const unplaced = [...found].flatMap(([key, { name, entry }]) =>
    name === undefined || named.has(key) ? [] : [{ name, entry }],
  );
  return {
    ok: true,
    value,
    files: {
      find: (field) => {
        const file = fileOf(field);
        return file.ok ? ok(file.value.size) : file;
      },
      read: async (field) => {
        const file = fileOf(field);
        return file.ok ? file.value.read() : undefined;
      },
      unplaced,
      wipe,
    },
  };
};
