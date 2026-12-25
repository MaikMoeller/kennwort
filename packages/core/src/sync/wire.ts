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

/** GET /api/vaults/:id/ages: how long the server has held every entry's newest version (P-09) */
export const AgesWire = z.array(
  z.object({
    entryId: bytes(16),
    version: z.number().int().positive(),
    seconds: z.number().int(),
  }),
);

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
