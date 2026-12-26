/**
 * Deleting one's own account (K-607, docs/sicherheitsdesign.md P-28). The person confirms with the
 * passphrase: the device answers a challenge with the sign-in key (P-02) under a purpose of its own
 * and for this server only, so a stolen session alone deletes nothing. The rules in packages/core
 * (`deletionPlan`, `companyFate`) decide: the last owner does not leave others behind without one,
 * the only manager of a vault others are in does not leave it without one.
 * Then the account leaves the company as on removal (P-11): the vaults it was in owe a removal and
 * a rotation, which the managers' clients sign. A vault nobody else is in goes with it; the last account of a company takes the company.
 */
import {
  ANSWER_VERSION,
  bytes,
  ChallengeAnswer,
  ChallengeWire,
  checkAnswer,
  companyFate,
  DeletedWire,
  DeletionPlanWire,
  DeletionRefusedWire,
  deletionPlan,
  encodeBytes,
} from "@kennwort/core";
import { and, eq, gt } from "drizzle-orm";
import { Hono } from "hono";
import type { ClientAddress, ClientEnv } from "../auth/client-address.ts";
import {
  clearFailures,
  failedSignIn,
  isLocked,
  knownDeviceOrigin,
  sessionOrigin,
} from "../auth/limits.ts";
import { noSecurityEvents, type SecurityEvents } from "../auth/security-events.ts";
import type { Db } from "../db/database.ts";
import { accounts, loginChallenges, loginKeys, vaults } from "../db/schema.ts";
import type { Notify } from "../notifications/notify.ts";
import { storedMembers } from "../sync/vault-chain.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import { eraseAccount, eraseCompany, eraseVault } from "./erase.ts";
import { privacyRoutes } from "./privacy-export.ts";

const CHALLENGE_MS = 2 * 60 * 1000;

export type DeletionDeps = {
  db: Db;
  /** The server's own origin (KENNWORT_PUBLIC_URL), which the confirmation has to name */
  origin: string;
  now: () => number;
  random: (length: number) => Uint8Array;
  notify: Notify;
  address: ClientAddress;
  /** A wrong confirmation counts for the sign-in's lock, and shows like a failed sign-in (#196) */
  security?: SecurityEvents | undefined;
};

/** What deleting would do now: the company's fate and each vault's (by the stored logs) */
const planFor = (db: Db, companyId: string, accountId: string, now: number) => {
  const companyAccounts = db.select().from(accounts).where(eq(accounts.companyId, companyId)).all();
  // A member who has left the company manages nothing and keeps no vault alive, though the log
  // names them until a manager removes them (P-11)
  const active = new Set(companyAccounts.filter((a) => a.leftAt === null).map((a) => a.id));
  const companyVaults = db
    .select({ id: vaults.id })
    .from(vaults)
    .where(eq(vaults.companyId, companyId))
    .all()
    .map(({ id }) => ({
      id,
      members: new Map([...storedMembers(db, id)].filter(([key]) => active.has(key))),
    }));
  const company = companyFate(companyAccounts, accountId);
  return { company, vaults: deletionPlan(companyVaults, accountId, Math.floor(now / 1000)) };
};

type Plan = ReturnType<typeof planFor>;

/** Why the deletion has to wait, if it does */
const refusal = (plan: Plan) => {
  if (plan.company === "last-owner") return "last-owner" as const;
  if (plan.company !== "erase" && plan.vaults["sole-manager"].length > 0)
    return "sole-manager" as const;
  return undefined;
};

/** Takes the challenge if it is this account's, for a deletion and not expired */
const takeChallenge = (db: Db, id: string, accountId: string, at: number) =>
  db
    .delete(loginChallenges)
    .where(
      and(
        eq(loginChallenges.id, id),
        eq(loginChallenges.accountId, accountId),
        eq(loginChallenges.way, "delete"),
        gt(loginChallenges.expiresAt, at),
      ),
    )
    .returning()
    .get();

/** Whether the sign-in key signed this challenge for a deletion at this server */
const confirmed = (
  { db, origin }: DeletionDeps,
  accountId: string,
  challenge: string,
  { signature, signedFor }: { signature: Uint8Array; signedFor: string },
) => {
  const key = db.select().from(loginKeys).where(eq(loginKeys.accountId, accountId)).get();
  if (!key) return "denied";
  return checkAnswer(bytes(32).parse(key.publicKey), origin, {
    way: "delete",
    signature,
    signedFor,
    accountId,
    challenge: bytes(32).parse(challenge),
  });
};

/** The deletion itself, in one transaction */
const erase = (db: Db, companyId: string, accountId: string, plan: Plan, at: number) =>
  db.transaction((tx) => {
    if (plan.company === "erase") return eraseCompany(tx, companyId);
    for (const vaultId of plan.vaults.drop) eraseVault(tx, vaultId);
    tx.update(accounts).set({ leftAt: at }).where(eq(accounts.id, accountId)).run();
    eraseAccount(tx, accountId, true);
  });

const deleteAccount = (deps: DeletionDeps) =>
  afterBody((c, body) => {
    const { db, now, security = noSecurityEvents } = deps;
    const { session, scope } = c.var;
    const parsed = ChallengeAnswer.safeParse(body);
    if (!parsed.success) return refuse(c, "invalid", 400);
    const { signature, server: signedFor } = parsed.data;
    if (signedFor === undefined) return refuse(c, "client-outdated", 400);
    const at = now();
    const { accountId, companyId } = session;
    const challenge = takeChallenge(db, parsed.data.challengeId, accountId, at);
    if (!challenge) return refuse(c, "unknown-challenge", 401);
    // Counted like a failed sign-in, for this device or session only (#180); every session Better
    // Auth makes has an ID, the account stands in only for an Authenticate that names none
    const origin =
      knownDeviceOrigin(db, accountId, c.req.raw) ?? sessionOrigin(session.sessionId ?? accountId);
    const attempt = { accountId, address: deps.address(c.req.raw, c.env as ClientEnv) };
    if (isLocked(db, accountId, origin, at)) {
      security.signInWhileLocked(attempt);
      return refuse(c, "locked", 423);
    }
    const checked = confirmed(deps, accountId, challenge.challenge, { signature, signedFor });
    if (checked === "other-address") {
      security.signedForOther({ ...attempt, signedFor, expected: deps.origin });
      return refuse(c, "other-address", 409);
    }
    if (checked === "denied") {
      const locked = failedSignIn(deps, accountId, origin, at);
      security.signInFailed({ ...attempt, way: challenge.way, at, locked });
      return refuse(c, "denied", 401);
    }
    clearFailures(db, accountId, origin);
    const plan = planFor(db, companyId, accountId, at);
    const refused = refusal(plan);
    if (refused)
      return reply(
        c,
        DeletionRefusedWire,
        { error: refused, vaults: plan.vaults["sole-manager"] },
        409,
      );
    if (!plan.company) return refuse(c, "not-found", 404);
    erase(db, companyId, accountId, plan, at);
    // Who deleted whom: the account itself, by ID only; the chain goes with an erased company
    if (plan.company !== "erase")
      scope.audit({
        time: at,
        actor: accountId,
        action: "member-left",
        subject: accountId,
        signature: new Uint8Array(),
      });
    return reply(c, DeletedWire, { deleted: true, company: plan.company === "erase" });
  });

export const deletionRoutes = (deps: DeletionDeps) =>
  new Hono<TenantEnv>()
    // What a deletion would do, before the person confirms it
    .get("/account/deletion", (c) => {
      const { accountId, companyId } = c.var.session;
      const plan = planFor(deps.db, companyId, accountId, deps.now());
      return reply(c, DeletionPlanWire, { ...plan, refused: refusal(plan) ?? null });
    })
    // A challenge only this session's account answers, and only for a deletion
    .post("/account/deletion/challenge", (c) => {
      const { accountId } = c.var.session;
      const key = deps.db.select().from(loginKeys).where(eq(loginKeys.accountId, accountId)).get();
      if (!key) return refuse(c, "no-keys", 409);
      const id = encodeBytes(deps.random(16));
      const challenge = encodeBytes(deps.random(32));
      deps.db
        .insert(loginChallenges)
        .values({ id, accountId, way: "delete", challenge, expiresAt: deps.now() + CHALLENGE_MS })
        .run();
      return reply(c, ChallengeWire, {
        challengeId: id,
        challenge,
        accountSalt: key.accountSalt,
        version: ANSWER_VERSION,
      });
    })
    .delete("/account", deleteAccount(deps))
    // What the server keeps about the account, for the person to download (Art. 15 and 20 GDPR)
    .route("/", privacyRoutes(deps));
