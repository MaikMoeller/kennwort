/**
 * F-18 of docs/sicherheitsdesign.md: Kennwort's encrypted export with the attached files (#195).
 * An index sealed like F-13, and behind it the files, each sealed as an attachment (F-16) under a
 * key of its own for a place that is this one export. The index names every file with ID, key,
 * digest and size, and their order; so whoever swaps, cuts, adds or reorders anything behind it is
 * found out, and a device reads or writes one file at a time instead of the whole.
 *
 *   key    = kdf(Argon2id(NFKC(passphrase), salt), empty, "kennwort/export-archive/v1")
 *   head   = "kennwort-archive" ‖ 0x01 ‖ salt (16) ‖ length of index (4, big-endian)
 *   index  = F-01(key, content, purpose "export-archive", context 1, salt)
 *   file   = head ‖ index ‖ the chunks of every file (F-16), in the order the index gives
 *   place  = vault ID: salt, entry ID: sixteen zero bytes
 *
 * The Argon2id parameters are those of F-13 and belong to the version, as there.
 */
import type { AttachmentPlace } from "./attachment.ts";
import { NONCE_LENGTH, open, sealWithNonce } from "./box.ts";
import {
  assertExportPassphrase,
  EXPORT_ARGON2_V1,
  EXPORT_SALT_LENGTH,
  exportKey,
} from "./export-file.ts";
import type { ArgonParams } from "./passphrase.ts";
import { randomBytes } from "./random.ts";
import { err, ok, type Result } from "./result.ts";

const ARCHIVE_V1 = 0x01;
const MAGIC = new TextEncoder().encode("kennwort-archive");
const SALT_AT = MAGIC.length + 1;
const LENGTH_AT = SALT_AT + EXPORT_SALT_LENGTH;
export const ARCHIVE_HEAD_LENGTH = LENGTH_AT + 4;
/** What F-01 adds to the index: version, nonce and tag */
export const ARCHIVE_INDEX_OVERHEAD = 1 + NONCE_LENGTH + 16;

/** The key of one export, made once and kept until its index is sealed */
export type ArchiveKey = { salt: Uint8Array; key: Uint8Array };
export type ArchiveHead = { salt: Uint8Array; indexLength: number };

/** The place the files of this export are sealed for (F-16): no entry of any vault */
export const archivePlace = (salt: Uint8Array): AttachmentPlace => ({
  vaultId: salt,
  entryId: new Uint8Array(16),
});

const indexContext = (salt: Uint8Array) => ({
  purpose: "export-archive",
  context: [ARCHIVE_V1, salt],
});
const keyFor = (params: ArgonParams, passphrase: string, salt: Uint8Array) =>
  exportKey(params, passphrase, salt, "kennwort/export-archive/v1");

/** With given Argon2id parameters and salt; only for test vectors and tests */
export const archiveKeyWith = async (
  params: ArgonParams,
  passphrase: string,
  salt: Uint8Array,
): Promise<ArchiveKey> => {
  if (salt.length !== EXPORT_SALT_LENGTH) throw new RangeError("export salt must be 16 bytes");
  assertExportPassphrase(passphrase);
  return { salt, key: await keyFor(params, passphrase, salt) };
};

/** The key of a new export, under a fresh salt */
export const archiveKey = (passphrase: string) =>
  archiveKeyWith(EXPORT_ARGON2_V1, passphrase, randomBytes(EXPORT_SALT_LENGTH));

/** Head and index of an export. With a given nonce only for test vectors: a key seals one index */
export const sealArchiveIndex = (
  { salt, key }: ArchiveKey,
  content: Uint8Array,
  nonce: Uint8Array = randomBytes(NONCE_LENGTH),
): Uint8Array => {
  const index = sealWithNonce(key, nonce, content, indexContext(salt));
  const file = new Uint8Array(ARCHIVE_HEAD_LENGTH + index.length);
  file.set(MAGIC);
  file[MAGIC.length] = ARCHIVE_V1;
  file.set(salt, SALT_AT);
  new DataView(file.buffer).setUint32(LENGTH_AT, index.length);
  file.set(index, ARCHIVE_HEAD_LENGTH);
  return file;
};

/** Whether a file begins as an export with files, of whatever version */
export const isArchive = (start: Uint8Array) => MAGIC.every((byte, index) => start[index] === byte);

/** What the first ARCHIVE_HEAD_LENGTH bytes say, before anything costly */
export const readArchiveHead = (
  head: Uint8Array,
): Result<ArchiveHead, "no-archive" | "unknown-version" | "too-short"> => {
  if (!isArchive(head)) return err("no-archive");
  const version = head[MAGIC.length];
  if (version !== undefined && version !== ARCHIVE_V1) return err("unknown-version");
  if (head.length < ARCHIVE_HEAD_LENGTH) return err("too-short");
  const indexLength = new DataView(head.buffer, head.byteOffset).getUint32(LENGTH_AT);
  if (indexLength < ARCHIVE_INDEX_OVERHEAD) return err("too-short");
  return ok({ salt: head.slice(SALT_AT, LENGTH_AT), indexLength });
};

/** The content of the index. With given Argon2id parameters, for tests; else EXPORT_ARGON2_V1 */
export const openArchiveIndexWith = async (
  params: ArgonParams,
  passphrase: string,
  salt: Uint8Array,
  index: Uint8Array,
): Promise<Result<Uint8Array, "wrong-passphrase">> => {
  if (!passphrase.isWellFormed()) return err("wrong-passphrase");
  const key = await keyFor(params, passphrase, salt);
  const opened = open(key, index, indexContext(salt));
  key.fill(0);
  return opened.ok ? ok(opened.value) : err("wrong-passphrase");
};
