/**
 * Creating a vault and writing its log (P-05, P-11). Apart from what clients read (wire.ts): they
 * only take the types from here, so the web app starts without these schemas (#275)
 */
import { z } from "zod";
import { bytes } from "./bytes.ts";
import { LogEntryWire } from "./wire.ts";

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
