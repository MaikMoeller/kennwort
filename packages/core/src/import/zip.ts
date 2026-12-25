/**
 * A small ZIP reader for the export containers (K-502 Teil 2): 1Password's 1PUX and the ZIPs of
 * Dashlane and Proton Pass. It reads the central directory and unpacks only the files asked for,
 * stored or deflated, with the platform's `DecompressionStream`; no library. It reads piece by piece
 * from the disk: an export with attached files (#195) may be far larger than its entries. Source: PKWARE's
 * APPNOTE.TXT (6.3.10), the section of each record named where it is read.
 *
 * The file comes from outside, so none of its numbers is trusted: ZIP64, archives across disks and
 * encryption are refused, every offset and length is checked against the file, and a zip bomb ends
 * at the limits (entries, bytes unpacked in all, compression ratio) before anything is inflated.
 * What comes out must have the declared size and CRC-32. Names only find a file, they are never a
 * path; still a name that climbs out (`..`, a leading `/`, `\`, a drive letter) or appears twice
 * refuses the archive, as no export a manager writes has one. Errors are values; nothing throws.
 */
import type { Result } from "@kennwort/crypto";
import { err, ok } from "../result.ts";
import type { FoundFile } from "./files.ts";
import { type ByteSource, sourceOf } from "./source.ts";
import type { ImportError, ImportResult, SourceParser } from "./types.ts";

export type ZipError = Extract<
  ImportError,
  "bad-zip" | "unsupported-zip" | "encrypted" | "too-large"
>;
export type ZipFile = { name: string; bytes: Uint8Array };

/**
 * How much an archive may make the reader do. Exports with every entry of a team are a few
 * megabytes; deflate packs at most about 1:1032, and text exports land far below 1:200.
 */
export type ZipLimits = { entries: number; bytes: number; ratio: number };
export const ZIP_LIMITS: ZipLimits = { entries: 10_000, bytes: 64 * 1024 * 1024, ratio: 200 };

/** APPNOTE 4.3.16: end of central directory record */
const END_SIGNATURE = 0x06054b50;
const END_SIZE = 22;
/** APPNOTE 4.3.15: the ZIP64 locator sits right before the end record */
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_LOCATOR_SIZE = 20;
/** APPNOTE 4.3.12: central directory file header */
const CENTRAL_SIGNATURE = 0x02014b50;
const CENTRAL_SIZE = 46;
/** APPNOTE 4.3.7: local file header */
const LOCAL_SIGNATURE = 0x04034b50;
const LOCAL_SIZE = 30;
/** APPNOTE 4.4.4: bit 0 of the general purpose flags, set for every kind of encryption */
const ENCRYPTED = 1;
/** APPNOTE 4.4.5: compression methods */
const STORED = 0;
const DEFLATED = 8;

type Entry = {
  name: string;
  flags: number;
  method: number;
  crc: number;
  packed: number;
  size: number;
  offset: number;
};

const u16 = (data: DataView, at: number) => data.getUint16(at, true);
const u32 = (data: DataView, at: number) => data.getUint32(at, true);

/**
 * Where the end record starts, searched from the back: the last signature whose comment ends
 * exactly with the file (APPNOTE 4.3.16). The match also bounds the search to 64 KiB of comment.
 */
const findEnd = (data: DataView): number => {
  for (let at = data.byteLength - END_SIZE; at >= 0; at--)
    if (u32(data, at) === END_SIGNATURE && at + END_SIZE + u16(data, at + 20) === data.byteLength)
      return at;
  return -1;
};

/** CRC-32 as ZIP uses it (APPNOTE 4.4.7): polynomial 0xEDB88320, reflected */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

export const crc32 = (bytes: Uint8Array): number => {
  let c = 0xffffffff;
  for (const byte of bytes) c = (CRC_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const DRIVE = /^[a-z]:/i;

/** A name that would leave the folder it is unpacked into, were it ever used as a path */
const climbsOut = (name: string) =>
  name.startsWith("/") || name.includes("\\") || DRIVE.test(name) || name.split("/").includes("..");

// Names are UTF-8 (APPNOTE 4.4.4 bit 11) or CP437; the names looked up are ASCII, the same in both
const names = new TextDecoder();

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** One central directory header (APPNOTE 4.3.12) and where the next one starts */
const central = (
  bytes: Uint8Array,
  at: number,
): Result<{ entry: Entry; next: number }, ZipError> => {
  const data = viewOf(bytes);
  if (at + CENTRAL_SIZE > bytes.length || u32(data, at) !== CENTRAL_SIGNATURE)
    return err("bad-zip");
  const nameEnd = at + CENTRAL_SIZE + u16(data, at + 28);
  const next = nameEnd + u16(data, at + 30) + u16(data, at + 32);
  if (next > bytes.length) return err("bad-zip");
  return ok({
    entry: {
      name: names.decode(bytes.subarray(at + CENTRAL_SIZE, nameEnd)),
      flags: u16(data, at + 8),
      method: u16(data, at + 10),
      crc: u32(data, at + 16),
      packed: u32(data, at + 20),
      size: u32(data, at + 24),
      offset: u32(data, at + 42),
    },
    next,
  });
};

/** Where the central directory lies and how many files it has */
type Directory = { start: number; end: number; count: number };

/** The end record can only be here: with the longest comment, and a ZIP64 locator before it */
const TAIL_SIZE = ZIP64_LOCATOR_SIZE + END_SIZE + 0xffff;

/** 10,000 files with paths of a thousand letters; it is read whole */
const MAX_DIRECTORY = 16 * 1024 * 1024;

/** What the end record says of the central directory (APPNOTE 4.3.16) */
const directoryOf = async (
  source: ByteSource,
  limits: ZipLimits,
): Promise<Result<Directory, ZipError>> => {
  const from = Math.max(0, source.size - TAIL_SIZE);
  const data = viewOf(await source.read(from, source.size));
  const end = findEnd(data);
  if (end < 0) return err("bad-zip");
  const locator = end - ZIP64_LOCATOR_SIZE;
  if (locator >= 0 && u32(data, locator) === ZIP64_LOCATOR_SIGNATURE) return err("unsupported-zip");
  const count = u16(data, end + 10);
  const onThisDisk = u16(data, end + 8) === count;
  if (u16(data, end + 4) !== 0 || u16(data, end + 6) !== 0 || !onThisDisk)
    return err("unsupported-zip");
  const start = u32(data, end + 16);
  const length = u32(data, end + 12);
  if (count > limits.entries || length > MAX_DIRECTORY) return err("too-large");
  if (start + length > from + end) return err("bad-zip");
  return ok({ start, end: start + length, count });
};

/** The files the directory lists, by name */
const entriesOf = (bytes: Uint8Array, count: number): Result<Map<string, Entry>, ZipError> => {
  const entries = new Map<string, Entry>();
  for (let i = 0, at = 0; i < count; i++) {
    const header = central(bytes, at);
    if (!header.ok) return header;
    const { name } = header.value.entry;
    if (climbsOut(name) || entries.has(name)) return err("bad-zip");
    entries.set(name, header.value.entry);
    at = header.value.next;
  }
  return ok(entries);
};

/** The next piece the stream gives, `undefined` at its end, or an error for broken data */
const nextChunk = (reader: ReadableStreamDefaultReader<Uint8Array>) =>
  reader.read().then(
    (chunk): Result<Uint8Array | undefined, "bad-zip"> => ok(chunk.value),
    () => err("bad-zip"),
  );

/** Raw deflate (APPNOTE 4.4.5, method 8), stopped as soon as it gives more than `size` bytes */
const inflate = async (packed: Uint8Array, size: number): Promise<Result<Uint8Array, ZipError>> => {
  const stream = new Blob([packed as Uint8Array<ArrayBuffer>]).stream();
  const reader = stream.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const out = new Uint8Array(size);
  let length = 0;
  for (;;) {
    const chunk = await nextChunk(reader);
    if (!chunk.ok) return chunk;
    if (chunk.value === undefined) break;
    // Stopped by no longer reading: backpressure halts the inflater. A cancel would reject on
    // Node 24 when junk follows the stream's end (ERR_TRAILING_JUNK_AFTER_STREAM_END), unhandled
    if (length + chunk.value.length > size) return err("bad-zip");
    out.set(chunk.value, length);
    length += chunk.value.length;
  }
  return length === size ? ok(out) : err("bad-zip");
};

/** The file's bytes, from its local header (APPNOTE 4.3.7) up to the central directory */
const contents = async (
  source: ByteSource,
  limits: ZipLimits,
  entry: Entry,
  directoryStart: number,
): Promise<Result<Uint8Array, ZipError>> => {
  const { method, packed, size, offset } = entry;
  if (entry.flags & ENCRYPTED) return err("encrypted");
  if (method !== STORED && method !== DEFLATED) return err("unsupported-zip");
  if (size > packed * limits.ratio || Math.max(size, packed) > limits.bytes)
    return err("too-large");
  if (method === STORED && packed !== size) return err("bad-zip");
  const header = viewOf(await source.read(offset, offset + LOCAL_SIZE));
  if (header.byteLength < LOCAL_SIZE || u32(header, 0) !== LOCAL_SIGNATURE) return err("bad-zip");
  const start = offset + LOCAL_SIZE + u16(header, 26) + u16(header, 28);
  if (start + packed > directoryStart) return err("bad-zip");
  const bytes = await source.read(start, start + packed);
  const unpacked = method === STORED ? ok(bytes) : await inflate(bytes, size);
  if (!unpacked.ok) return unpacked;
  return crc32(unpacked.value) === entry.crc ? unpacked : err("bad-zip");
};

/** An archive whose directory is read and sound; its files are read one by one, each a copy */
export type Zip = {
  /** The files with the sizes they say they have, in the order of the central directory */
  files: { name: string; size: number }[];
  /** Undefined for a name that is not in it */
  read: (name: string) => Promise<Result<Uint8Array, ZipError> | undefined>;
};

export const openZip = async (
  source: ByteSource,
  limits: ZipLimits = ZIP_LIMITS,
): Promise<Result<Zip, ZipError>> => {
  const directory = await directoryOf(source, limits);
  if (!directory.ok) return directory;
  const { start, end, count } = directory.value;
  const entries = entriesOf(await source.read(start, end), count);
  if (!entries.ok) return entries;
  return ok({
    files: [...entries.value.values()].map(({ name, size }) => ({ name, size })),
    read: async (name) => {
      const entry = entries.value.get(name);
      return entry && contents(source, limits, entry, start);
    },
  });
};

/**
 * The files of the archive `wanted` picks by name, in the order of the central directory, each a
 * copy of its own; or why the archive cannot be read.
 */
export const readZip = async (
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
  limits: ZipLimits = ZIP_LIMITS,
): Promise<Result<ZipFile[], ZipError>> => {
  const zip = await openZip(sourceOf(bytes), limits);
  if (!zip.ok) return zip;
  const picked = zip.value.files.filter((file) => wanted(file.name));
  if (picked.reduce((sum, file) => sum + file.size, 0) > limits.bytes) return err("too-large");
  const files: ZipFile[] = [];
  for (const { name } of picked) {
    const read = (await zip.value.read(name)) as Result<Uint8Array, ZipError>;
    if (!read.ok) return read;
    files.push({ name, bytes: read.value });
  }
  return ok(files);
};

/**
 * Each file of the archive `wanted` picks, handed to `parse` and overwritten right after, since it
 * holds every secret in plain text.
 */
export const parseEachZipped = async (
  bytes: Uint8Array,
  wanted: (name: string) => boolean,
  parse: (file: Uint8Array) => ImportResult,
): Promise<Result<ImportResult[], ZipError>> => {
  const zip = await readZip(bytes, wanted);
  if (!zip.ok) return zip;
  return ok(
    zip.value.map((file) => {
      const parsed = parse(file.bytes);
      file.bytes.fill(0);
      return parsed;
    }),
  );
};

/**
 * An export that is one file in a ZIP, with what lies beside it: its bytes go to `parse` and are
 * overwritten right after; an archive without it is another's
 */
export const openZipped =
  (name: string, parse: (file: Uint8Array, zip: Zip) => ImportResult): SourceParser =>
  async (source) => {
    const zip = await openZip(source);
    if (!zip.ok) return zip;
    const file = await zip.value.read(name);
    if (!file?.ok) return file ?? err("wrong-format");
    const parsed = parse(file.value, zip.value);
    file.value.fill(0);
    return parsed;
  };

/** The attached files under this folder of the archive (#195), each by its path in there */
export const zippedFiles = (zip: Zip, folder: string): { path: string; file: FoundFile }[] =>
  zip.files
    .filter(({ name }) => name.startsWith(folder) && !name.endsWith("/"))
    .map(({ name, size }) => ({
      path: name.slice(folder.length),
      file: {
        size,
        read: async () => {
          const read = (await zip.read(name)) as Result<Uint8Array, ZipError>;
          return read.ok ? read.value : undefined;
        },
      },
    }));
