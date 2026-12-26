/**
 * An entry on the wire and how a client seals and accepts it (docs/sicherheitsdesign.md, P-09):
 * entry key under the vault key, content under the entry key, both bound to vault, entry and
 * version, signed by the author; the client accepts a record only from an author who may edit, and
 * never an older version than it has seen (E-13).
 */
import {
  digest,
  encode,
  newEntryKey,
  openEntry,
  openEntryKey,
  sealEntry,
  sealEntryKey,
  sign,
  verify,
} from "@kennwort/crypto";
import { z } from "zod";
import type { Certificate } from "../membership/certificate.ts";
import {
  certificateFor,
  certificateOf,
  idKey,
  type LogState,
  type Trust,
} from "../membership/verify-log.ts";
import { err, ok, type Result } from "../result.ts";
import { bytes } from "./bytes.ts";
import { EntryContent } from "./content.ts";
import { toWire } from "./wire.ts";

export const EntryRecord = z.object({
  vaultId: bytes(16),
  entryId: bytes(16),
  version: z.number().int().positive(),
  epoch: z.number().int().nonnegative(),
  entryKey: bytes(),
  content: bytes(),
  author: bytes(16),
  lastSeen: bytes(),
  signature: bytes(65),
});
export type EntryRecord = z.infer<typeof EntryRecord>;

/** The newest record of every entry of a vault, or every version of one entry */
export const RecordsWire = z.array(EntryRecord);

/** A time in Unix milliseconds that a Date can show: the server's word is not trusted to stay in range */
export const TimeWire = z.number().int().nonnegative().max(8_640_000_000_000_000);

/**
 * GET …/versions: every version of one entry, each with the time (Unix milliseconds) at which the
 * server stored it. The time is the server's word and not signed. Clients that do not know the
 * field read the record and leave it out (#194).
 */
export const VersionsWire = z.array(EntryRecord.extend({ storedAt: TimeWire }));

/** A version as the history shows it: the record, and the server's time if it gave one (not signed) */
export type StoredVersion = { record: EntryRecord; storedAt: number | undefined };

/**
 * PUT …/records, a conflict: the version the server holds, if any. `error` says "epoch" or
 * "deleted" where it is more than a newer version; clients go by `current`
 */
export const ConflictWire = z.object({
  error: z.string().optional(),
  current: EntryRecord.nullable(),
});

/** A record as JSON for the wire; EntryRecord.parse reads it back */
export const recordToWire = (record: EntryRecord) => toWire(record);

const signedFields = (r: Omit<EntryRecord, "signature">) =>
  [
    r.vaultId,
    r.entryId,
    r.version,
    r.epoch,
    digest(encode(r.entryKey, r.content)),
    r.lastSeen,
  ] as const;

export type Author = { id: Uint8Array; edSecretKey: Uint8Array };
export type VaultKeyring = { vaultId: Uint8Array; epoch: number; vaultKey: Uint8Array };
/** An entry key with the epoch it was sealed in */
export type EntryKey = { entryKey: Uint8Array; epoch: number };

/**
 * The entry key for the next version: the one the entry has, so a share covers later versions too
 * (P-10), but a new one in a new epoch, so a key change also changes every entry key (P-11)
 */
export const entryKeyFor = (ring: VaultKeyring, known: EntryKey | undefined): EntryKey =>
  known?.epoch === ring.epoch ? known : { entryKey: newEntryKey(), epoch: ring.epoch };

export const sealRecord = (
  author: Author,
  ring: VaultKeyring,
  entryId: Uint8Array,
  version: number,
  content: EntryContent,
  lastSeen: Uint8Array,
  key?: EntryKey,
): EntryRecord => {
  const at = { vaultId: ring.vaultId, entryId, epoch: ring.epoch };
  const { entryKey } = entryKeyFor(ring, key);
  const unsigned = {
    vaultId: ring.vaultId,
    entryId,
    version,
    epoch: ring.epoch,
    entryKey: sealEntryKey(ring.vaultKey, entryKey, at),
    content: sealEntry(entryKey, new TextEncoder().encode(JSON.stringify(content)), at, version),
    author: author.id,
    lastSeen,
  };
  return { ...unsigned, signature: sign(author.edSecretKey, "entry", ...signedFields(unsigned)) };
};

/**
 * A tombstone (P-09): the entry is deleted for good. It is the entry's next version with neither
 * key nor content, signed like every version; the signature covers that both are empty, so no
 * server makes one from a record that has them, and nobody but an editor writes one.
 */
export const sealTombstone = (
  author: Author,
  ring: VaultKeyring,
  entryId: Uint8Array,
  version: number,
  lastSeen: Uint8Array,
): EntryRecord => {
  const unsigned = {
    vaultId: ring.vaultId,
    entryId,
    version,
    epoch: ring.epoch,
    entryKey: new Uint8Array(),
    content: new Uint8Array(),
    author: author.id,
    lastSeen,
  };
  return { ...unsigned, signature: sign(author.edSecretKey, "entry", ...signedFields(unsigned)) };
};

/** Whether the record is a tombstone; a ciphertext is never empty (F-01), so no entry looks like one */
export const isTombstone = (record: Pick<EntryRecord, "entryKey" | "content">) =>
  record.entryKey.length === 0 && record.content.length === 0;

/** What a tombstone opens as: nothing of the entry is left */
export const NO_CONTENT: EntryContent = {
  type: "note",
  title: "",
  fields: [],
  tags: [],
  favorite: false,
  history: [],
};

/** JSON as a value, so content that does not parse is an error value, not a throw */
export const parseJson = (text: string): Result<unknown, "not-json"> => {
  try {
    return ok(JSON.parse(text));
  } catch {
    return err("not-json");
  }
};

export type AcceptError =
  | "not-json"
  | "malformed"
  | "wrong-vault"
  | "stale"
  | "uncertified-author"
  | "bad-signature"
  | "not-editor"
  | "unreadable";

/** Whether the record's signature is the author's, by the key of the given certificate */
export const isSignedBy = (certificate: Pick<Certificate, "edPublicKey">, record: EntryRecord) =>
  verify(certificate.edPublicKey, record.signature, "entry", ...signedFields(record));

/** The content opened with its entry key, as an entry */
export const readContent = (
  entryKey: Uint8Array,
  record: EntryRecord,
): Result<EntryContent, "unreadable" | "not-json" | "malformed"> => {
  const at = { vaultId: record.vaultId, entryId: record.entryId, epoch: record.epoch };
  const plain = openEntry(entryKey, record.content, at, record.version);
  if (!plain.ok) return err("unreadable");
  const json = parseJson(new TextDecoder().decode(plain.value));
  if (!json.ok) return json;
  const parsed = EntryContent.safeParse(json.value);
  return parsed.success ? ok(parsed.data) : err("malformed");
};

/** gone: the record is a tombstone that passed the checks; content and key are then empty */
export type Opened = { content: EntryContent; entryKey: Uint8Array; gone?: true };

/**
 * The certificates a record's author may have signed with. Signed by the company root for this
 * author, and the very certificate the signed log names for the member: a server cannot file
 * another key under an editor (E-05, found by K-206). After the author renewed her keys (P-12)
 * that is her old bundle until a rekey entry names the new one, and either until the rotation, for
 * what she wrote before (found in review)
 */
const certificatesOf = (log: LogState, trust: Trust, author: Uint8Array): Certificate[] => {
  const member = log.members.get(idKey(author));
  return member
    ? [member.fingerprint, member.replaced].flatMap((fingerprint) => {
        const found = fingerprint && certificateFor(trust, author, fingerprint);
        return found ? [found] : [];
      })
    : [certificateOf(trust, author)].filter((c) => c !== undefined);
};

/**
 * Opens records under one checked log and one trust. Every look at a certificate checks the root's
 * signature on it, and a vault's records come from a few authors: each author's certificates are
 * worked out once and kept only as long as this opener (#276). Neither log nor trust may change
 * meanwhile, so an opener lives no longer than one pull or sync.
 */
export const recordOpener = (log: LogState, trust: Trust) => {
  const byAuthor = new Map<string, Certificate[]>();
  const authorCertificates = (author: Uint8Array) => {
    const key = idKey(author);
    const known = byAuthor.get(key) ?? certificatesOf(log, trust, author);
    byAuthor.set(key, known);
    return known;
  };
  return (
    record: EntryRecord,
    ring: VaultKeyring,
    knownVersion: number,
  ): Result<Opened, AcceptError> => {
    if (idKey(record.vaultId) !== idKey(ring.vaultId) || record.epoch !== ring.epoch)
      return err("wrong-vault");
    if (record.version <= knownVersion) return err("stale");
    const certificates = authorCertificates(record.author);
    if (certificates.length === 0) return err("uncertified-author");
    if (!certificates.some((certificate) => isSignedBy(certificate, record)))
      return err("bad-signature");
    const role = log.members.get(idKey(record.author))?.role;
    if (role !== "edit" && role !== "manage") return err("not-editor");
    if (isTombstone(record))
      return ok({ content: NO_CONTENT, entryKey: record.entryKey, gone: true as const });
    const at = { vaultId: record.vaultId, entryId: record.entryId, epoch: record.epoch };
    const entryKey = openEntryKey(ring.vaultKey, record.entryKey, at);
    if (!entryKey.ok) return err("unreadable");
    const content = readContent(entryKey.value, record);
    return content.ok ? ok({ content: content.value, entryKey: entryKey.value }) : content;
  };
};

/**
 * Opens a record as openRecord does, and gives its entry key too, to seal the next version with.
 * A tombstone passes the same checks of vault, epoch, version, author and signature.
 */
export const openRecordWithKey = (
  record: EntryRecord,
  ring: VaultKeyring,
  log: LogState,
  trust: Trust,
  knownVersion: number,
): Result<Opened, AcceptError> => recordOpener(log, trust)(record, ring, knownVersion);

export const openRecord = (
  record: EntryRecord,
  ring: VaultKeyring,
  log: LogState,
  trust: Trust,
  knownVersion: number,
): Result<EntryContent, AcceptError | "gone"> => {
  const opened = openRecordWithKey(record, ring, log, trust, knownVersion);
  if (!opened.ok) return opened;
  // Deleted for good by someone who may: there is no entry to read
  return opened.value.gone ? err("gone") : ok(opened.value.content);
};
