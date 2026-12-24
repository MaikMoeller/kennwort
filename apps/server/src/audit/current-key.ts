/**
 * Whether an action is signed with the key its account has now. A renewal (P-12) ends every other
 * session, but what the renewing device signed just before may arrive after it. Clients take a line
 * by a replaced key behind the renewal for a forgery (P-20), so an honest log must hold none; nor
 * one by a key that was replaced before anyone certified it, which no list of old ones names.
 */
import { type ClientAction, signerOf } from "@kennwort/core";
import { eq } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { accountKeys } from "../db/schema.ts";

type Signed = {
  companyId: string;
  actor: string;
  action: ClientAction;
  subject: string;
  signature: Uint8Array;
};

export const signedWithCurrentKey = (db: Db, event: Signed) => {
  const keys = db.select().from(accountKeys).where(eq(accountKeys.accountId, event.actor)).get();
  const current = keys ? [new Uint8Array(keys.edPublicKey)] : [];
  return signerOf(event, { publicKeysOf: () => current }) !== undefined;
};
