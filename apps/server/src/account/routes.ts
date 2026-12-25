/**
 * The account's own ciphertexts (K-303, P-01 and P-03): uploaded once after the account is made,
 * read when a device unlocks, and the account state written back only with the next counter, so a
 * device never overwrites a newer state it has not seen. Each session reaches only its own account.
 * After the Recovery Key was used (P-12) the device replaces the unlock ways: salt, both sign-in
 * keys and the two boxes of AK, in one transaction, and only with a signature by the account's
 * current recovery sign-in key over all of them: a session alone changes nothing (review of K-303).
 * After company recovery (P-13) the account's own Ed25519 key signs instead. A new passphrase for
 * an open account is passphrase.ts (issue #185).
 */
import {
  ACCOUNT_RENEWAL_PURPOSE,
  AccountKeysWire,
  bytes,
  CertificateWire,
  DoneWire,
  encodeBytes,
  KeysUpload,
  RENEWAL_PURPOSE,
  renewalFields,
  StaleWire,
  StateUpdate,
  toWire,
  UnlockUpdate,
} from "@kennwort/core";
import { verify } from "@kennwort/crypto";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import type { Db } from "../db/database.ts";
import { accountKeys, accounts, invitations, loginKeys } from "../db/schema.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply, storedJson } from "../web/reply.ts";
import { passphraseRoutes } from "./passphrase.ts";
import { passkeyWays, unlockPasskeyRoutes } from "./unlock-passkeys.ts";

/**
 * True when the account's current recovery sign-in key signed exactly these new values, or, after
 * company recovery (P-13), the account's own Ed25519 key, which only AK opens
 */
const provenRenewal = (db: Db, accountId: string, update: z.infer<typeof UnlockUpdate>) => {
  const key = db.select().from(loginKeys).where(eq(loginKeys.accountId, accountId)).get();
  const keys = db.select().from(accountKeys).where(eq(accountKeys.accountId, accountId)).get();
  const { proof, ...values } = update;
  const fields = renewalFields(accountId, values);
  const byRecovery =
    key?.recoveryPublicKey &&
    verify(bytes(32).parse(key.recoveryPublicKey), proof, RENEWAL_PURPOSE, ...fields);
  const byAccount =
    keys && verify(new Uint8Array(keys.edPublicKey), proof, ACCOUNT_RENEWAL_PURPOSE, ...fields);
  return Boolean(byRecovery || byAccount);
};

const same = (a: Uint8Array, b: Uint8Array) => encodeBytes(a) === encodeBytes(b);

/** The company's first owner, set up with a code and not invited, certifying itself as owner */
const selfCertifies = (db: Db, accountId: string, role: string) => {
  const account = db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  const invited = db.select().from(invitations).where(eq(invitations.accountId, accountId)).get();
  return account?.role === "owner" && role === "owner" && !invited;
};

/** The keys once, and the Recovery Key's sign-in key with them; undefined when they exist */
const storeKeys = (db: Db, at: number, accountId: string, upload: z.infer<typeof KeysUpload>) =>
  db.transaction((tx) => {
    const row = tx
      .insert(accountKeys)
      .values({
        accountId,
        xwingPublicKey: Buffer.from(upload.xwingPublicKey),
        edPublicKey: Buffer.from(upload.edPublicKey),
        keyBlock: Buffer.from(upload.keyBlock),
        unlockPassphrase: Buffer.from(upload.unlock.passphrase),
        unlockRecovery: Buffer.from(upload.unlock.recovery),
        state: Buffer.from(upload.state),
        stateCounter: 0,
        certificate: upload.certificate ? JSON.stringify(toWire(upload.certificate)) : null,
        inviteMac: upload.inviteMac ? Buffer.from(upload.inviteMac) : null,
        updatedAt: at,
      })
      .onConflictDoNothing()
      .returning()
      .get();
    if (row)
      tx.update(loginKeys)
        .set({ recoveryPublicKey: encodeBytes(upload.recoveryLoginPublicKey) })
        .where(eq(loginKeys.accountId, accountId))
        .run();
    return row;
  });

/** Both boxes of AK, the salt and both sign-in keys at once; false for an account without keys */
const replaceUnlock = (
  db: Db,
  at: number,
  accountId: string,
  update: z.infer<typeof UnlockUpdate>,
) =>
  db.transaction((tx) => {
    const keys = tx
      .update(accountKeys)
      .set({
        unlockPassphrase: Buffer.from(update.unlock.passphrase),
        unlockRecovery: Buffer.from(update.unlock.recovery),
        updatedAt: at,
      })
      .where(eq(accountKeys.accountId, accountId))
      .returning()
      .get();
    if (!keys) return false;
    tx.update(loginKeys)
      .set({
        publicKey: encodeBytes(update.loginPublicKey),
        accountSalt: encodeBytes(update.accountSalt),
        recoveryPublicKey: encodeBytes(update.recoveryLoginPublicKey),
      })
      .where(eq(loginKeys.accountId, accountId))
      .run();
    return true;
  });

/** PUT /api/account/state: the sealed state, only as the next one */
const putState = (db: Db, now: () => number) =>
  afterBody((c, body) => {
    const parsed = StateUpdate.safeParse(body);
    if (!parsed.success) return refuse(c, "invalid", 400);
    const { accountId } = c.var.session;
    const updated = db
      .update(accountKeys)
      .set({
        state: Buffer.from(parsed.data.state),
        stateCounter: parsed.data.stateCounter,
        updatedAt: now(),
      })
      // Only the next counter: a device that missed a newer state merges it first (P-03)
      .where(
        and(
          eq(accountKeys.accountId, accountId),
          eq(accountKeys.stateCounter, parsed.data.stateCounter - 1),
        ),
      )
      .returning()
      .get();
    if (updated) return reply(c, DoneWire, { stored: true });
    const current = db.select().from(accountKeys).where(eq(accountKeys.accountId, accountId)).get();
    return current
      ? reply(c, StaleWire, { error: "stale", stateCounter: current.stateCounter }, 409)
      : refuse(c, "not-found", 404);
  });

export const accountRoutes = ({ db, now }: { db: Db; now: () => number }) =>
  new Hono<TenantEnv>()
    .get("/account/keys", (c) => {
      const { accountId } = c.var.session;
      const row = db.select().from(accountKeys).where(eq(accountKeys.accountId, accountId)).get();
      const login = db.select().from(loginKeys).where(eq(loginKeys.accountId, accountId)).get();
      // The salt is in the sign-in key's row, there since the account enrolled; keys without it open
      // nothing
      if (!row || !login) return refuse(c, "not-found", 404);
      return reply(c, AccountKeysWire, {
        accountId,
        accountSalt: login.accountSalt,
        xwingPublicKey: encodeBytes(row.xwingPublicKey),
        edPublicKey: encodeBytes(row.edPublicKey),
        keyBlock: encodeBytes(row.keyBlock),
        unlock: {
          passphrase: encodeBytes(row.unlockPassphrase),
          recovery: encodeBytes(row.unlockRecovery),
          passkeys: passkeyWays(db, accountId),
        },
        state: encodeBytes(row.state),
        stateCounter: row.stateCounter,
        certificate: row.certificate ? storedJson(CertificateWire, row.certificate) : null,
      });
    })
    .put(
      "/account/keys",
      afterBody((c, body) => {
        const parsed = KeysUpload.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        const { session } = c.var;
        const upload = parsed.data;
        const certificate = upload.certificate;
        // A certificate comes with the keys only from the first owner, who made the root key at
        // setup; an invited member's comes from an admin's client (P-08, review of K-304)
        if (certificate && !selfCertifies(db, session.accountId, certificate.role))
          return refuse(c, "invalid", 400);
        // ... and only for this account, this company and the uploaded keys
        if (
          certificate &&
          (encodeBytes(certificate.accountId) !== session.accountId ||
            encodeBytes(certificate.companyId) !== session.companyId ||
            !same(certificate.xwingPublicKey, upload.xwingPublicKey) ||
            !same(certificate.edPublicKey, upload.edPublicKey))
        )
          return refuse(c, "invalid", 400);
        const inserted = storeKeys(db, now(), session.accountId, upload);
        return inserted ? reply(c, DoneWire, { stored: true }, 201) : refuse(c, "exists", 409);
      }),
    )
    .put(
      "/account/unlock",
      afterBody((c, body) => {
        const parsed = UnlockUpdate.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        const { accountId } = c.var.session;
        if (!provenRenewal(db, accountId, parsed.data)) return refuse(c, "not-proven", 403);
        const replaced = replaceUnlock(db, now(), accountId, parsed.data);
        return replaced ? reply(c, DoneWire, { stored: true }) : refuse(c, "not-found", 404);
      }),
    )
    .put("/account/state", putState(db, now))
    .route("/", unlockPasskeyRoutes({ db, now }))
    .route("/", passphraseRoutes({ db, now }));
