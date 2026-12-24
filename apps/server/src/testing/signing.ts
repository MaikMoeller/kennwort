// Signs client actions for the audit log as the account itself does: the server takes them only by
// the key the account has now (P-20)
import { type ClientAction, encodeBytes, signAudit } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import type { Db } from "../db/database.ts";
import { accountKeys } from "../db/schema.ts";

/** An action signed with this key, as the body of POST /api/audit */
export const signedAction = (
  edSecretKey: Uint8Array,
  event: { companyId: string; actor: string; action: ClientAction; subject: string },
) => ({
  action: event.action,
  subject: event.subject,
  signature: encodeBytes(signAudit(edSecretKey, event)),
});

/** Gives an account a signing key; the rest of its bundle is a placeholder */
export const giveSigningKey = (db: Db, accountId: string, seed: number) => {
  const keys = ed25519KeyPair(new Uint8Array(32).fill(seed));
  const placeholder = Buffer.alloc(8);
  db.insert(accountKeys)
    .values({
      accountId,
      xwingPublicKey: Buffer.alloc(1216),
      edPublicKey: Buffer.from(keys.publicKey),
      keyBlock: placeholder,
      unlockPassphrase: placeholder,
      unlockRecovery: placeholder,
      state: placeholder,
      stateCounter: 0,
      updatedAt: 1,
    })
    .onConflictDoUpdate({
      target: accountKeys.accountId,
      set: { edPublicKey: Buffer.from(keys.publicKey) },
    })
    .run();
  return keys;
};
