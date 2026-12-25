/**
 * Kennwort's encrypted export with the attached files (docs/sicherheitsdesign.md, F-18, #195): an
 * index as in the export without files (payload.ts) plus the order of the files, then every file
 * sealed anew for this export. The entries name them as they name any attachment (F-16), only that
 * the reference opens the chunks here and nowhere else. A file nobody could load stands in its
 * entry with an empty reference, so whoever imports it hears of it.
 *
 * Read piece by piece and never whole: the source is a file on a disk of up to a gigabyte, from
 * outside. What it says is checked before the memory for it is taken: head and lengths before the
 * costly key derivation, and all lengths together against the file's, so nothing is missing at the
 * end or added there. The chunks are checked when their file is opened (openAttachment).
 */
import {
  type ArgonParams,
  ATTACHMENT_ID_LENGTH,
  type AttachmentPlace,
  attachmentLength,
  EXPORT_ARGON2_V1,
} from "@kennwort/crypto";
import {
  ARCHIVE_HEAD_LENGTH,
  ARCHIVE_INDEX_OVERHEAD,
  type ArchiveKey,
  archivePlace,
  openArchiveIndexWith,
  readArchiveHead,
  sealArchiveIndex,
} from "@kennwort/crypto/export-archive";
import { z } from "zod";
import { readJson } from "../import/text.ts";
import type { ImportError, ImportedEntry } from "../import/types.ts";
import { err, ok, type Result } from "../result.ts";
import { MAX_ATTACHMENT_SIZE, readAttachment } from "../sync/attachment.ts";
import { chunkLength, chunkTotal } from "../sync/attachment-wire.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import type { Field } from "../sync/content.ts";
import { ExportPayload, importedEntries } from "./payload.ts";

/**
 * What an export takes of files, counted as they are padded: as much as a company may store unless
 * its operator allows more, and as a browser can hold until the download is written
 */
export const ARCHIVE_LIMITS = Object.freeze({ bytes: 1024 * 1024 * 1024, files: 10_000 });
/** As much as the export without files may have */
const MAX_INDEX_BYTES = 64 * 1024 * 1024;

/** Whether files of these sizes fit into one export */
export const fitsArchive = (sizes: readonly number[]) =>
  sizes.length <= ARCHIVE_LIMITS.files &&
  sizes.reduce((sum, size) => sum + attachmentLength(size), 0) <= ARCHIVE_LIMITS.bytes;

const Index = ExportPayload.extend({ files: z.array(bytes(ATTACHMENT_ID_LENGTH)) });

/** The field of a file that is not in the export: its name, and nothing that opens anything */
export const missingFile = (field: Field): Field => ({ ...field, value: "{}" });

/** Head and index: the start of the export, before the chunks of these files in this order */
export const writeArchiveIndex = (
  key: ArchiveKey,
  payload: ExportPayload,
  files: readonly Uint8Array[],
): Uint8Array => {
  const content = JSON.stringify({ ...payload, files: files.map(encodeBytes) });
  const plain = new TextEncoder().encode(content);
  if (plain.length + ARCHIVE_INDEX_OVERHEAD > MAX_INDEX_BYTES) {
    plain.fill(0);
    throw new RangeError("export index too large");
  }
  const start = sealArchiveIndex(key, plain);
  plain.fill(0);
  return start;
};

/** A file of any size, of which the bytes from `start` up to `end` can be read into fresh memory */
export type ArchiveSource = {
  size: number;
  read: (start: number, end: number) => Promise<Uint8Array>;
};
type Chunks = { start: number; length: number };
export type Archive = {
  entries: ImportedEntry[];
  /** What the files are sealed for */
  place: AttachmentPlace;
  /** Whether the file a field of the entries names is in here */
  has: (field: Field) => boolean;
  /** Its sealed chunks; undefined for one not in here */
  chunks: (field: Field) => Promise<Uint8Array[]> | undefined;
};

/** The sizes of the files the entries name, each named once; undefined if any is named twice */
const sizesIn = (entries: readonly ImportedEntry[]) => {
  const sizes = new Map<string, number>();
  for (const field of entries.flatMap(({ content }) => content.fields)) {
    const read = readAttachment(field);
    if (!read?.ok) continue;
    const id = encodeBytes(read.value.id);
    if (sizes.has(id)) return undefined;
    sizes.set(id, read.value.size);
  }
  return sizes;
};

/**
 * Where each file lies behind the index, or why they cannot lie there: twice in the order, named by
 * no entry, named by one but not in the order, more or larger than an export takes, or not exactly
 * as long together as the source is
 */
const placed = (
  entries: readonly ImportedEntry[],
  order: readonly Uint8Array[],
  from: number,
  size: number,
): Result<Map<string, Chunks>, ImportError> => {
  const named = sizesIn(entries);
  const sizes = order.map((id) => named?.get(encodeBytes(id)));
  if (!named || !sizes.every((one) => one !== undefined)) return err("damaged");
  if (sizes.some((one) => one > MAX_ATTACHMENT_SIZE) || !fitsArchive(sizes))
    return err("too-large");
  const files = new Map<string, Chunks>();
  const end = order.reduce((start, id, index) => {
    const length = attachmentLength(sizes[index] as number);
    files.set(encodeBytes(id), { start, length });
    return start + sealedLength(length);
  }, from);
  const each = files.size === order.length && files.size === named.size;
  return each && end === size ? ok(files) : err("damaged");
};

/** The numbers of a file's chunks, and how long each is */
const lengthsOf = (length: number) =>
  Array.from({ length: chunkTotal(length) }, (_, index) => chunkLength(length, index) ?? 0);
const sealedLength = (length: number) => lengthsOf(length).reduce((sum, one) => sum + one, 0);

const readChunks = async (source: ArchiveSource, { start, length }: Chunks) => {
  const chunks: Uint8Array[] = [];
  const at = { now: start };
  for (const one of lengthsOf(length)) {
    chunks.push(await source.read(at.now, at.now + one));
    at.now += one;
  }
  return chunks;
};

const HEAD_ERRORS = {
  "no-archive": "wrong-format",
  "unknown-version": "unsupported",
  "too-short": "damaged",
} as const satisfies Record<string, ImportError>;

/** The entries, and the way to their files. With given Argon2id parameters only for tests */
export const openArchive = async (
  source: ArchiveSource,
  passphrase: string,
  params: ArgonParams = EXPORT_ARGON2_V1,
): Promise<Result<Archive, ImportError>> => {
  const head = readArchiveHead(await source.read(0, Math.min(ARCHIVE_HEAD_LENGTH, source.size)));
  if (!head.ok) return err(HEAD_ERRORS[head.error]);
  const { salt, indexLength } = head.value;
  if (indexLength > MAX_INDEX_BYTES) return err("too-large");
  const end = ARCHIVE_HEAD_LENGTH + indexLength;
  if (end > source.size) return err("damaged");
  const sealed = await source.read(ARCHIVE_HEAD_LENGTH, end);
  const opened = await openArchiveIndexWith(params, passphrase, salt, sealed);
  if (!opened.ok) return err("wrong-key");
  const index = readJson(opened.value, Index);
  opened.value.fill(0);
  if (!index.ok) return err("wrong-format");
  const entries = importedEntries(index.value.vaults);
  const files = placed(entries, index.value.files, end, source.size);
  if (!files.ok) return files;
  const chunksOf = (field: Field) => {
    const read = readAttachment(field);
    return read?.ok ? files.value.get(encodeBytes(read.value.id)) : undefined;
  };
  return ok({
    entries,
    place: archivePlace(salt),
    has: (field) => chunksOf(field) !== undefined,
    chunks: (field) => {
      const found = chunksOf(field);
      return found && readChunks(source, found);
    },
  });
};
