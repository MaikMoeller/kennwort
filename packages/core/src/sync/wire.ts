/**
 * Zod schemas for everything else that crosses between client and server: membership log entries
 * and certificates. The client parses every response against them before it checks signatures.
 */
import { z } from "zod";
import { MEMBER_NAME_LENGTH } from "../membership/member-name.ts";
import { bytes, encodeBytes } from "./bytes.ts";

export const LogEntryWire = z.object({
  vaultId: bytes(16),
  seq: z.number().int().nonnegative(),
  prevHash: bytes(32),
  epoch: z.number().int().nonnegative(),
  action: z.enum(["create", "add", "remove", "role", "rotate", "rekey", "rename", "delete"]),
  accountId: bytes(16),
  fingerprint: bytes(),
  role: z.enum(["read", "edit", "manage", ""]),
  validUntil: z.number().int().nonnegative(),
  vkCommitment: bytes(),
  time: z.number().int().nonnegative(),
  signerId: bytes(16),
  lastSeen: bytes(),
  /** Only on a rename (kennwort/log/v2): the commitment to the sealed name */
  nameCommitment: bytes().optional(),
  signature: bytes(65),
});

export const CertificateWire = z.object({
  accountId: bytes(16),
  xwingPublicKey: bytes(1216),
  edPublicKey: bytes(32),
  companyId: bytes(16),
  role: z.enum(["owner", "admin", "member"]),
  issuedAt: z.number().int().nonnegative(),
  /** The member's signed name, only in a v2 certificate (F-06, #190) */
  name: z.string().min(1).max(MEMBER_NAME_LENGTH).optional(),
  signature: bytes(65),
});

/**
 * GET /api/vaults: the vaults this account is a member of, with their sealed names (K-305), and
 * those a manager deleted while it was one (`deleted`): only their log is left, to prove it
 */
export const VaultListWire = z.object({
  vaults: z.array(
    z.object({
      id: bytes(16),
      name: bytes().nullable(),
      nameEpoch: z.number().int().nullable(),
      deleted: z.literal(true).optional(),
    }),
  ),
});
export const VaultLogWire = z.object({ entries: z.array(LogEntryWire) });
export const VaultKeysWire = z.object({
  keys: z.array(z.object({ epoch: z.number().int().nonnegative(), wrapped: bytes() })),
});

/** GET /api/vaults/:id/requests: who asked for access, for the vault's managers (K-305) */
export const VaultRequestsWire = z.object({
  requests: z.array(
    z.object({
      accountId: bytes(16),
      requestedAt: z.number().int().nonnegative(),
    }),
  ),
});

/** POST /api/vaults, and its answer: a new vault's ID, which its creator picks */
export const VaultIdWire = z.object({ id: bytes(16) });

/** A wrapped vault key: version, X-Wing ciphertext and the box around 32 bytes (F-02) */
export const WRAPPED_VAULT_KEY_LENGTH = 1 + 1120 + 1 + 24 + 32 + 16;
/** A sealed name (F-01): version, nonce, 1 to 100 characters of up to 4 bytes, tag */
const SEALED_NAME = { min: 1 + 24 + 1 + 16, max: 1 + 24 + 400 + 16 };

/** POST /api/vaults/:id/log: the next entry with what it brings */
export const LogAppend = z.object({
  entry: LogEntryWire,
  /** A rename's new name, sealed with the vault key of the entry's epoch (P-05) */
  name: bytes()
    .refine((b) => b.length >= SEALED_NAME.min && b.length <= SEALED_NAME.max)
    .optional(),
  wrappedKey: bytes(WRAPPED_VAULT_KEY_LENGTH).optional(),
  /** A rotation's new vault key, wrapped by the manager's client to each member (P-11) */
  wrappedKeys: z
    .array(z.object({ accountId: bytes(16), wrapped: bytes(WRAPPED_VAULT_KEY_LENGTH) }))
    .optional(),
});

/** The place of a stored entry in its log (a vault's or the audit log) */
export const SeqWire = z.object({ seq: z.number().int().nonnegative() });
/** Another entry came first: how many the vault's log has now */
export const StaleLogWire = SeqWire.extend({ error: z.literal("stale") });

/** A record of bytes and plain values as `toWire` gives it: the bytes as text, the rest as it is */
export type Wired<T> = { [K in keyof T]: WiredField<T[K]> };
export type WiredField<F> = F extends Uint8Array ? string : F;

/** Any record of bytes and plain values as JSON for the wire; the schemas read it back */
export const toWire = <T extends Record<string, unknown>>(value: T) =>
  Object.fromEntries(
    Object.entries(value).map(([name, field]) => [
      name,
      field instanceof Uint8Array ? encodeBytes(field) : field,
    ]),
  ) as Wired<T>;
