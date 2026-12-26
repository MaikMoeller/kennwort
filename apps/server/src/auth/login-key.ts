/**
 * The notweg sign-in (docs/sicherheitsdesign.md, P-02): the device derives an Ed25519 key from
 * passphrase and Secret Key (F-05, "login"); the server keeps only its public key and the account
 * salt, sends a one-time challenge and checks the signature. Neither the passphrase nor anything
 * that lets one guess it without the Secret Key ever reaches the server. Who forgot the passphrase
 * signs in the same way with the key the Recovery Key gives (P-12, way "recovery"); its signatures
 * have a purpose of their own, so one never counts for the other. Every signature names the server
 * it is for, checked against KENNWORT_PUBLIC_URL and never against a header, so a foreign server
 * gains nothing by passing one on.
 */
import { createHmac } from "node:crypto";
import {
  ANSWER_VERSION,
  bytes,
  ChallengeAnswer,
  ChallengeRequest,
  ChallengeWire,
  checkAnswer,
  encodeBytes,
  TokenWire,
} from "@kennwort/core";
import { and, eq, gt } from "drizzle-orm";
import { type Context, Hono } from "hono";
import type { Db } from "../db/database.ts";
import { loginChallenges, loginKeys } from "../db/schema.ts";
import type { Notify } from "../notifications/notify.ts";
import type { Authenticate } from "../tenancy/session.ts";
import { refuse, reply } from "../web/reply.ts";
import type { Auth } from "./better-auth.ts";
import { addressKey, type ClientAddress, type ClientEnv } from "./client-address.ts";
import { startSession } from "./devices.ts";
import {
  addressOrigin,
  clearFailures,
  failedSignIn,
  isLocked,
  knownDeviceOrigin,
  sessionOrigin,
} from "./limits.ts";
import { noSecurityEvents, type SecurityEvents } from "./security-events.ts";

const CHALLENGE_MS = 2 * 60 * 1000;

/**
 * The body of a request that says it is JSON. A page of another site can make a person's browser
 * post text or a form here, but JSON only after a preflight, which this server grants to the
 * extension's origin alone (extension-cors.ts; Fetch, "CORS-safelisted request-header"). So no
 * stranger's page can answer a challenge from the person's address and have the failure logged
 * against it, where fail2ban counts it (review of #196).
 */
const jsonBody = (c: Context): Promise<unknown> =>
  /^application\/json\s*(;|$)/i.test(c.req.header("content-type") ?? "")
    ? c.req.json().catch(() => undefined)
    : Promise.resolve(undefined);

export type LoginKeyDeps = {
  db: Db;
  /** The server's own origin (KENNWORT_PUBLIC_URL), which every answer has to name */
  origin: string;
  /** The server secret, for decoy salts of accounts that do not exist */
  secret: string;
  auth: Auth;
  now: () => number;
  random: (length: number) => Uint8Array;
  allow: (key: string) => boolean;
  address: ClientAddress;
  /** Tells a request that carries a session of the account (#180) */
  authenticate: Authenticate;
  notify: Notify;
  /** Failures and locks, for the operator's log and the audit log (issue #196) */
  security?: SecurityEvents | undefined;
};

/**
 * Whose count a failed answer goes to (#180): a device the account knows, else a session of the
 * account the request carries, else the client address. What a stranger can send (a made-up device
 * ID, another account's session, a forwarded header) never moves them out of their address.
 */
const originOf = async (
  { db, secret, address, authenticate }: LoginKeyDeps,
  accountId: string,
  request: Request,
  env: ClientEnv,
) => {
  const device = knownDeviceOrigin(db, accountId, request);
  if (device) return device;
  const session = await authenticate(request);
  return session?.accountId === accountId && session.sessionId
    ? sessionOrigin(session.sessionId)
    : addressOrigin(secret, address(request, env));
};

export const loginKeyRoutes = (deps: LoginKeyDeps) => {
  const { db, secret, now, random, allow, address, security = noSecurityEvents } = deps;
  const decoySalt = (accountId: string) =>
    encodeBytes(
      createHmac("sha256", secret).update(`decoy-salt:${accountId}`).digest().subarray(0, 16),
    );
  return new Hono()
    .post("/challenge", async (c) => {
      if (!allow(`challenge:${addressKey(address(c.req.raw, c.env as ClientEnv))}`))
        return refuse(c, "too-many-requests", 429);
      const parsed = ChallengeRequest.safeParse(await jsonBody(c));
      if (!parsed.success) return refuse(c, "invalid", 400);
      const key = db
        .select()
        .from(loginKeys)
        .where(eq(loginKeys.accountId, parsed.data.accountId))
        .get();
      // An unknown account gets a challenge too, with a stable salt derived from its name and the
      // server secret: asking twice tells nothing about whether the account exists
      const accountSalt = key?.accountSalt ?? decoySalt(parsed.data.accountId);
      const id = encodeBytes(random(16));
      const challenge = encodeBytes(random(32));
      db.insert(loginChallenges)
        .values({
          id,
          accountId: parsed.data.accountId,
          way: parsed.data.way,
          challenge,
          expiresAt: now() + CHALLENGE_MS,
        })
        .run();
      return reply(c, ChallengeWire, {
        challengeId: id,
        challenge,
        accountSalt,
        version: ANSWER_VERSION,
      });
    })
    .post("/verify", async (c) => {
      if (!allow(`verify:${addressKey(address(c.req.raw, c.env as ClientEnv))}`))
        return refuse(c, "too-many-requests", 429);
      const parsed = ChallengeAnswer.safeParse(await jsonBody(c));
      if (!parsed.success) return refuse(c, "invalid", 400);
      const { signature, server: signedFor } = parsed.data;
      // The answer of a client of before names no server: it would count here whoever passed it on
      if (signedFor === undefined) return refuse(c, "client-outdated", 400);
      const at = now();
      const challenge = db
        .delete(loginChallenges)
        .where(
          and(eq(loginChallenges.id, parsed.data.challengeId), gt(loginChallenges.expiresAt, at)),
        )
        .returning()
        .get();
      // A challenge that confirms a deletion (K-607) never signs anyone in
      if (!challenge || challenge.way === "delete") return refuse(c, "unknown-challenge", 401);
      const { accountId } = challenge;
      const origin = await originOf(deps, accountId, c.req.raw, c.env as ClientEnv);
      const attempt = { accountId, address: address(c.req.raw, c.env as ClientEnv) };
      if (isLocked(db, accountId, origin, at)) {
        security.signInWhileLocked(attempt);
        return refuse(c, "locked", 423);
      }
      const key = db.select().from(loginKeys).where(eq(loginKeys.accountId, accountId)).get();
      const publicKey = challenge.way === "recovery" ? key?.recoveryPublicKey : key?.publicKey;
      const checked = publicKey
        ? checkAnswer(bytes(32).parse(publicKey), deps.origin, {
            way: challenge.way,
            signature,
            signedFor,
            accountId,
            challenge: bytes(32).parse(challenge.challenge),
          })
        : "denied";
      // The right key for another address: no guess, so nothing that counts for the lock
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
      const session = await startSession(deps, accountId, c.req.raw);
      return session ? reply(c, TokenWire, { token: session.token }) : refuse(c, "internal", 500);
    });
};
