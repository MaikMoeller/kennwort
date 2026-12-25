/**
 * A new passphrase for an account (issue #185, docs/sicherheitsdesign.md P-03): the device sends AK
 * sealed under the new passphrase, a new account salt, the new sign-in key and the account state
 * that names the replaced box, signed by the sign-in key of the current passphrase. The server
 * swaps all four in one transaction, only with that signature over exactly these values (a session
 * alone, a stolen token, swaps nothing) and only on top of the account state it holds, and records
 * the change in the audit log with them (P-20). The Recovery Key's box, the key block, the
 * passkeys and the account's sessions stay: AK is the same.
 */
import {
  bytes,
  DoneWire,
  encodeBytes,
  PASSPHRASE_CHANGE_PURPOSE,
  PassphraseChange,
  passphraseChangeFields,
  StaleWire,
} from "@kennwort/core";
import { verify } from "@kennwort/crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import { recordAudit } from "../audit/store.ts";
import type { Db } from "../db/database.ts";
import { accountKeys, loginKeys } from "../db/schema.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";

type Change = z.infer<typeof PassphraseChange>;

type Account = { accountId: string; companyId: string };
type Swapped = "stored" | "not-found" | "not-proven" | { stale: number };

/**
 * Proof, counter, swap and audit event in one transaction: two changes at once cannot both count,
 * and none is stored without its line in the log
 */
const swap = (db: Db, at: number, { accountId, companyId }: Account, change: Change) =>
  db.transaction((tx): Swapped => {
    const login = tx.select().from(loginKeys).where(eq(loginKeys.accountId, accountId)).get();
    const keys = tx.select().from(accountKeys).where(eq(accountKeys.accountId, accountId)).get();
    if (!login || !keys) return "not-found";
    const { proof, ...values } = change;
    const proven = verify(
      bytes(32).parse(login.publicKey),
      proof,
      PASSPHRASE_CHANGE_PURPOSE,
      ...passphraseChangeFields(accountId, values),
    );
    if (!proven) return "not-proven";
    // Only the next counter: a device that missed a newer state merges it first (P-03)
    if (keys.stateCounter !== change.stateCounter - 1) return { stale: keys.stateCounter };
    tx.update(accountKeys)
      .set({
        unlockPassphrase: Buffer.from(change.unlockPassphrase),
        state: Buffer.from(change.state),
        stateCounter: change.stateCounter,
        updatedAt: at,
      })
      .where(eq(accountKeys.accountId, accountId))
      .run();
    tx.update(loginKeys)
      .set({
        publicKey: encodeBytes(change.loginPublicKey),
        accountSalt: encodeBytes(change.accountSalt),
      })
      .where(eq(loginKeys.accountId, accountId))
      .run();
    recordAudit(tx, {
      companyId,
      time: at,
      actor: accountId,
      action: "passphrase-changed",
      subject: "account",
      signature: new Uint8Array(),
    });
    return "stored";
  });

export const passphraseRoutes = ({ db, now }: { db: Db; now: () => number }) =>
  new Hono<TenantEnv>().put(
    "/account/passphrase",
    afterBody((c, body) => {
      const parsed = PassphraseChange.safeParse(body);
      if (!parsed.success) return refuse(c, "invalid", 400);
      const done = swap(db, now(), c.var.session, parsed.data);
      if (done === "stored") return reply(c, DoneWire, { stored: true });
      if (done === "not-found") return refuse(c, "not-found", 404);
      if (done === "not-proven") return refuse(c, "not-proven", 403);
      return reply(c, StaleWire, { error: "stale", stateCounter: done.stale }, 409);
    }),
  );
