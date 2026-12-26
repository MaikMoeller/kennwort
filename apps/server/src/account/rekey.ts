/**
 * New account keys after a recovery kit got into other hands (K-307 part e, P-12): the device sends
 * a new bundle, key block, account state, both boxes of AK, both sign-in keys and every vault key
 * it held wrapped anew, signed by the account's previous Ed25519 key (F-11). The server replaces
 * all of it in one transaction and keeps nothing the old keys open or signed: the old boxes and
 * wrapped vault keys, the recovery deposit, the root and recovery keys wrapped to the old bundle,
 * shares and emergency grants to and by it, every passkey and every other session (Bitwarden and 1Password sign the other devices
 * out as well). The old certificate goes to the history, for the logs it signed; the new bundle
 * counts once an owner or admin certifies it after comparing its code with the person.
 */
import {
  bytes,
  CertificateWire,
  DoneWire,
  encodeBytes,
  RekeyBody,
  StaleWire,
  type WireInput,
} from "@kennwort/core";
import { isSignedRekey } from "@kennwort/crypto";
import { and, asc, eq, inArray, ne, or } from "drizzle-orm";
import { Hono } from "hono";
import type { z } from "zod";
import { type KeysProofDeps, keysRefusal } from "../auth/enrolment-proof.ts";
import type { Db } from "../db/database.ts";
import {
  accountKeys,
  authPasskey,
  authSession,
  emergencyGrants,
  emergencyRevocations,
  entryShares,
  loginKeys,
  recoveryDeposits,
  recoveryGrants,
  rootGrants,
  supersededCertificates,
  vaultKeys,
} from "../db/schema.ts";
import { type Notify, noNotify } from "../notifications/notify.ts";
import { companyAccounts } from "../notifications/recipients.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply, storedJson } from "../web/reply.ts";

type Rekey = z.infer<typeof RekeyBody>;
type KeysRow = typeof accountKeys.$inferSelect;

const placeOf = (vaultId: string, epoch: number) => `${vaultId}:${epoch}`;

/** Every vault key wrapped anew is one the account holds now, each once */
const fitsHeld = (db: Db, accountId: string, rekey: Rekey) => {
  const held = new Set(
    db
      .select()
      .from(vaultKeys)
      .where(eq(vaultKeys.accountId, accountId))
      .all()
      .map((row) => placeOf(row.vaultId, row.epoch)),
  );
  const given = rekey.vaultKeys.map((key) => placeOf(encodeBytes(key.vaultId), key.epoch));
  return new Set(given).size === given.length && given.every((place) => held.has(place));
};

/** The previous Ed25519 key signed exactly these values (F-11) */
const proven = (keys: KeysRow, accountId: string, rekey: Rekey) => {
  const { proof, server: _, signature: __, ...statement } = rekey;
  const account = bytes(16).safeParse(accountId);
  return (
    account.success &&
    isSignedRekey(new Uint8Array(keys.edPublicKey), proof, {
      ...statement,
      accountId: account.data,
    })
  );
};

/**
 * What only the old keys could open or what they signed goes: shares and emergency grants to the
 * account are wrapped to the old bundle, and those by it carry the old key's signature, which
 * whoever has the kit can forge with any date (P-12); the person gives them anew
 */
const dropOld = (tx: Pick<Db, "delete">, accountId: string, sessionId: string | undefined) => {
  tx.delete(vaultKeys).where(eq(vaultKeys.accountId, accountId)).run();
  tx.delete(recoveryDeposits).where(eq(recoveryDeposits.accountId, accountId)).run();
  tx.delete(rootGrants).where(eq(rootGrants.accountId, accountId)).run();
  tx.delete(recoveryGrants).where(eq(recoveryGrants.accountId, accountId)).run();
  tx.delete(entryShares)
    .where(or(eq(entryShares.recipient, accountId), eq(entryShares.sharer, accountId)))
    .run();
  for (const table of [emergencyGrants, emergencyRevocations])
    tx.delete(table)
      .where(or(eq(table.grantee, accountId), eq(table.grantor, accountId)))
      .run();
  tx.delete(authSession)
    .where(and(eq(authSession.userId, accountId), ne(authSession.id, sessionId ?? "")))
    .run();
  // A passkey gives a session too, and whoever had the kit could add one with a session of the old
  // keys; the person adds hers anew (found in review)
  tx.delete(authPasskey).where(eq(authPasskey.userId, accountId)).run();
};

/** Everything at once, only on top of the state counter the server holds */
const replace = (
  db: Db,
  at: number,
  accountId: string,
  sessionId: string | undefined,
  rekey: Rekey,
) =>
  db.transaction((tx) => {
    const keys = tx.select().from(accountKeys).where(eq(accountKeys.accountId, accountId)).get();
    if (!keys || keys.stateCounter !== rekey.stateCounter - 1)
      return { stale: keys?.stateCounter ?? 0 };
    if (keys.certificate)
      tx.insert(supersededCertificates)
        .values({ accountId, certificate: keys.certificate, supersededAt: at })
        .run();
    tx.update(accountKeys)
      .set({
        xwingPublicKey: Buffer.from(rekey.xwingPublicKey),
        edPublicKey: Buffer.from(rekey.edPublicKey),
        keyBlock: Buffer.from(rekey.keyBlock),
        unlockPassphrase: Buffer.from(rekey.unlock.passphrase),
        unlockRecovery: Buffer.from(rekey.unlock.recovery),
        state: Buffer.from(rekey.state),
        stateCounter: rekey.stateCounter,
        certificate: null,
        inviteMac: null,
        updatedAt: at,
      })
      .where(eq(accountKeys.accountId, accountId))
      .run();
    tx.update(loginKeys)
      .set({
        publicKey: encodeBytes(rekey.loginPublicKey),
        accountSalt: encodeBytes(rekey.accountSalt),
        recoveryPublicKey: encodeBytes(rekey.recoveryLoginPublicKey),
      })
      .where(eq(loginKeys.accountId, accountId))
      .run();
    dropOld(tx, accountId, sessionId);
    for (const key of rekey.vaultKeys)
      tx.insert(vaultKeys)
        .values({
          vaultId: encodeBytes(key.vaultId),
          accountId,
          epoch: key.epoch,
          wrapped: Buffer.from(key.wrapped),
        })
        .run();
    return { stale: undefined };
  });

type RekeyDeps = { db: Db; now: () => number; notify?: Notify; own: KeysProofDeps };

/** PUT /api/account/rekey */
const rekeyAccount = ({ db, now, notify = noNotify, own }: RekeyDeps) =>
  afterBody((c, body) => {
    const parsed = RekeyBody.safeParse(body);
    if (!parsed.success) return refuse(c, "invalid", 400);
    const { accountId, sessionId } = c.var.session;
    const keys = db.select().from(accountKeys).where(eq(accountKeys.accountId, accountId)).get();
    if (!keys) return refuse(c, "not-found", 404);
    if (!proven(keys, accountId, parsed.data)) return refuse(c, "not-proven", 403);
    // Whoever set the account up with keys of its own must not put someone else's in their place
    const refused = keysRefusal(c, own, { ...parsed.data, accountId });
    if (refused) return refused;
    // Nobody confirmed the first keys yet: the invitation's MAC names them (P-08), and without it
    // nobody could confirm the account any more
    if (!keys.certificate && !supersededOf(db, [accountId]).has(accountId))
      return refuse(c, "not-confirmed", 403);
    if (!fitsHeld(db, accountId, parsed.data)) return refuse(c, "invalid", 400);
    const done = replace(db, now(), accountId, sessionId, parsed.data);
    if (done.stale !== undefined)
      return reply(c, StaleWire, { error: "stale", stateCounter: done.stale }, 409);
    // The new bundle counts once an owner or admin certifies it: they hear of it (K-602)
    notify({
      companyId: c.var.session.companyId,
      recipients: companyAccounts(db, c.var.session.companyId, ["owner", "admin"]),
      kind: "member-renewed",
      subject: accountId,
      actor: accountId,
    });
    return reply(c, DoneWire, { stored: true });
  });

/** The certificates of bundles these accounts have replaced, as stored JSON, oldest first */
export const supersededOf = (db: Db, accountIds: readonly string[]) => {
  const byAccount = new Map<string, WireInput<typeof CertificateWire>[]>();
  const rows = db
    .select()
    .from(supersededCertificates)
    .where(inArray(supersededCertificates.accountId, [...accountIds]))
    .orderBy(asc(supersededCertificates.supersededAt))
    .all();
  for (const row of rows)
    byAccount.set(row.accountId, [
      ...(byAccount.get(row.accountId) ?? []),
      storedJson(CertificateWire, row.certificate),
    ]);
  return byAccount;
};

export const rekeyRoutes = (deps: RekeyDeps) =>
  new Hono<TenantEnv>().put("/account/rekey", rekeyAccount(deps));
