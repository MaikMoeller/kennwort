/**
 * Adding a device (docs/sicherheitsdesign.md, P-04). The new device announces a one-time X-Wing
 * public key and gets a poll token; an unlocked device of an account loads that key (checking it
 * against the fingerprint in the QR code), answers with the wrapped package and, once both devices
 * show the same comparison code, confirms. Only then does the new device's poll return a session
 * for that account, and only then the package: before the confirmation the poll tells the new device
 * no more than the comparison code (issue 175), so who announces a pairing and sends its link to a
 * member gets nothing out of an answer alone. The server sees public keys and a package it cannot
 * open; it keeps only a hash of the poll token, and a pairing lasts ten minutes.
 *
 * Company recovery (K-307 part c, P-13) answers the same pairing: an owner answers for a member of
 * its company that has a deposit, with a recovery package, and its confirmation gives the new device
 * a session for that member. Only who answered may confirm.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { bytes, encodeBytes, RECOVERY_PACKAGE_LENGTH } from "@kennwort/core";
import { deviceCode } from "@kennwort/crypto";
import { and, eq, gt, isNotNull, isNull, lte } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { hasDeposit } from "../account/company-recovery.ts";
import type { Db } from "../db/database.ts";
import { pairings } from "../db/schema.ts";
import { type Notify, noNotify } from "../notifications/notify.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import type { Auth } from "./better-auth.ts";
import type { ClientAddress, ClientEnv } from "./client-address.ts";
import { startSession } from "./devices.ts";

export const PAIRING_MS = 10 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// An X-Wing public key (F-02)
const Announce = z.object({ publicKey: bytes(1216) });
const Poll = z.object({ pollToken: z.string().min(1).max(128) });
// A device package and nothing else: X-Wing header and ciphertext, then the box around the four
// keys of P-04 (version, nonce, enc of 32 + 16 + 16 + 32 bytes, tag); review of K-303
export const DEVICE_PACKAGE_LENGTH = 1 + 1120 + 1 + 24 + (4 * 4 + 96) + 16;
const Answer = z.object({
  package: bytes(),
  /** The member an owner recovers (P-13); absent for a device of the answering account */
  accountId: z.string().min(1).max(64).optional(),
});

export type PairingDeps = {
  db: Db;
  auth: Auth;
  now: () => number;
  random: (length: number) => Uint8Array;
  allow: (key: string) => boolean;
  address: ClientAddress;
  notify?: Notify;
};

/** The pairing behind an ID and a poll token, while it lasts */
const byPollToken = (db: Db, id: string, token: string, at: number) => {
  const row = db
    .select()
    .from(pairings)
    .where(and(eq(pairings.id, id), gt(pairings.expiresAt, at)))
    .get();
  return row && sameHash(row.pollHash, hashToken(token)) ? row : undefined;
};

/** Public: the new device announces itself, polls and may cancel; the poll token is its proof */
export const pairingPublicRoutes = (deps: PairingDeps) => {
  const { db, now, random, allow, address } = deps;
  return new Hono()
    .post("/", async (c) => {
      if (!allow(`pairing:${address(c.req.raw, c.env as ClientEnv)}`))
        return c.json({ error: "too-many-requests" }, 429);
      const parsed = Announce.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid" }, 400);
      const id = encodeBytes(random(16));
      const pollToken = encodeBytes(random(32));
      // Pairings that ran out are not kept: each announcement clears them first
      db.delete(pairings).where(lte(pairings.expiresAt, now())).run();
      db.insert(pairings)
        .values({
          id,
          publicKey: Buffer.from(parsed.data.publicKey),
          pollHash: hashToken(pollToken),
          expiresAt: now() + PAIRING_MS,
        })
        .run();
      return c.json({ id, pollToken }, 201);
    })
    .post("/:id/poll", async (c) => {
      if (!allow(`pairing-poll:${address(c.req.raw, c.env as ClientEnv)}`))
        return c.json({ error: "too-many-requests" }, 429);
      const parsed = Poll.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid" }, 400);
      const row = byPollToken(db, c.req.param("id"), parsed.data.pollToken, now());
      if (!row) return c.json({ error: "unknown-pairing" }, 404);
      if (!row.package || !row.accountId) return c.json({ state: "waiting" });
      // Not confirmed: the code both screens compare, never the package
      if (!row.confirmed)
        return c.json({ state: "answered", code: deviceCode(row.publicKey, row.package) });
      const pkg = encodeBytes(row.package);
      // Confirmed: one session, once; the pairing is gone with it
      const taken = db.delete(pairings).where(eq(pairings.id, row.id)).returning().get();
      if (!taken) return c.json({ error: "unknown-pairing" }, 404);
      const session = await startSession(deps, row.accountId, c.req.raw);
      return session
        ? c.json({
            state: "confirmed",
            package: pkg,
            accountId: row.accountId,
            token: session.token,
          })
        : c.json({ error: "internal" }, 500);
    })
    .post("/:id/cancel", async (c) => {
      const parsed = Poll.safeParse(await c.req.json().catch(() => undefined));
      if (!parsed.success) return c.json({ error: "invalid" }, 400);
      const row = byPollToken(db, c.req.param("id"), parsed.data.pollToken, now());
      if (!row) return c.json({ error: "unknown-pairing" }, 404);
      db.delete(pairings).where(eq(pairings.id, row.id)).run();
      return c.json({ cancelled: true });
    });
};

type Refusal = { error: string; status: 400 | 403 | 404 };

/**
 * Whose session the answer is for: the answering account with a device package, or a member of its
 * company with a deposit, which only an owner recovers with a recovery package (P-13)
 */
const answerFor = (
  db: Db,
  { scope, session }: TenantEnv["Variables"],
  answer: z.infer<typeof Answer>,
): string | Refusal => {
  const target = answer.accountId ?? session.accountId;
  const length = answer.package.length;
  if (target === session.accountId)
    return length === DEVICE_PACKAGE_LENGTH ? target : { error: "invalid", status: 400 };
  if (length !== RECOVERY_PACKAGE_LENGTH) return { error: "invalid", status: 400 };
  if (scope.account(session.accountId)?.role !== "owner")
    return { error: "forbidden", status: 403 };
  const member = scope.account(target);
  return member && member.leftAt === null && hasDeposit(db, member.id)
    ? member.id
    : { error: "not-found", status: 404 };
};

/**
 * A recovery is confirmed only by an owner who still is one, and only once that owner signed it into
 * the audit log (P-13, P-20): a modified client must not hand out a session for a member without a
 * trace, nor one who lost the role after answering (review of K-307 part c)
 */
const recoveryRefusal = (
  { scope, session }: TenantEnv["Variables"],
  accountId: string | null,
  pairingId: string,
): { error: string; status: 403 | 409 } | undefined => {
  if (scope.account(session.accountId)?.role !== "owner")
    return { error: "forbidden", status: 403 };
  const subject = `${accountId}/${pairingId}`;
  const signed = scope.auditHas("recovery", subject, session.accountId);
  return signed ? undefined : { error: "not-signed", status: 409 };
};

/** For an unlocked device: load the one-time key, answer with the package, confirm the code */
export const pairingApiRoutes = ({
  db,
  now,
  notify = noNotify,
}: Pick<PairingDeps, "db" | "now" | "notify">) =>
  new Hono<TenantEnv>()
    .get("/pairings/:id", (c) => {
      const row = db
        .select()
        .from(pairings)
        .where(
          and(
            eq(pairings.id, c.req.param("id")),
            gt(pairings.expiresAt, now()),
            isNull(pairings.package),
          ),
        )
        .get();
      return row
        ? c.json({ publicKey: encodeBytes(row.publicKey) })
        : c.json({ error: "not-found" }, 404);
    })
    .put(
      "/pairings/:id",
      afterBody((c, body) => {
        const parsed = Answer.safeParse(body);
        if (!parsed.success) return c.json({ error: "invalid" }, 400);
        const target = answerFor(db, c.var, parsed.data);
        if (typeof target !== "string") return c.json({ error: target.error }, target.status);
        // The first answer wins; a pairing never changes hands afterwards
        const answered = db
          .update(pairings)
          .set({
            accountId: target,
            answeredBy: c.var.session.accountId,
            package: Buffer.from(parsed.data.package),
          })
          .where(
            and(
              eq(pairings.id, c.req.param("id") ?? ""),
              gt(pairings.expiresAt, now()),
              isNull(pairings.package),
            ),
          )
          .returning()
          .get();
        return answered ? c.json({ stored: true }) : c.json({ error: "not-found" }, 404);
      }),
    )
    .post("/pairings/:id/confirm", (c) => {
      const id = c.req.param("id");
      const me = c.var.session.accountId;
      const open = and(
        eq(pairings.id, id),
        eq(pairings.answeredBy, me),
        isNotNull(pairings.package),
        gt(pairings.expiresAt, now()),
      );
      const row = db.select().from(pairings).where(open).get();
      if (!row) return c.json({ error: "not-found" }, 404);
      const refused = row.accountId === me ? undefined : recoveryRefusal(c.var, row.accountId, id);
      if (refused) return c.json({ error: refused.error }, refused.status);
      const confirmed = db.update(pairings).set({ confirmed: true }).where(open).returning().get();
      if (!confirmed) return c.json({ error: "not-found" }, 404);
      // A member an owner recovered hears of it on every device still signed in (K-602, P-13)
      if (row.accountId && row.accountId !== me)
        notify({
          companyId: c.var.session.companyId,
          recipients: [row.accountId],
          kind: "account-recovered",
          actor: me,
        });
      return c.json({ confirmed: true });
    });
