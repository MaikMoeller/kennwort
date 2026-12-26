/**
 * Invitation links (docs/sicherheitsdesign.md, P-08). An owner or admin creates an invitation and
 * gets a one-time token; the link carries it next to the invitation secret and the root
 * fingerprint in its fragment, which never reaches the server. The server keeps only a hash of the
 * token. Accepting creates the account in the company with its sign-in key and returns a session.
 * Owners and admins see the company's open invitations and take one back; its row is deleted, so
 * the link's token matches nothing any more.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  AcceptRequest,
  DoneWire,
  encodeBytes,
  InvitationCreatedWire,
  InvitationRequest,
  OpenInvitationsWire,
  SessionWire,
} from "@kennwort/core";
import { and, asc, eq, gt, isNull } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { recordAudit } from "../audit/store.ts";
import type { Db } from "../db/database.ts";
import { accounts, invitations } from "../db/schema.ts";
import { type Notify, noNotify } from "../notifications/notify.ts";
import { afterBody, onlyRoles } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import type { Auth } from "./better-auth.ts";
import type { ClientAddress, ClientEnv } from "./client-address.ts";
import { startSession } from "./devices.ts";
import { enrol } from "./enrol.ts";
import { enrolmentRefusal } from "./enrolment-proof.ts";
import type { SecurityEvents } from "./security-events.ts";

export const INVITATION_MS = 7 * 24 * 60 * 60 * 1000;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const sameHash = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export type InvitationDeps = {
  db: Db;
  auth: Auth;
  now: () => number;
  random: (length: number) => Uint8Array;
};

type AcceptDeps = InvitationDeps & {
  allow: (key: string) => boolean;
  address: ClientAddress;
  notify?: Notify;
  /** The server's own origin (KENNWORT_PUBLIC_URL), which the new account is signed for */
  origin: string;
  security?: SecurityEvents;
};

/** Not accepted and not expired: what a link can still be used for */
const isOpen = (at: number) => and(isNull(invitations.acceptedAt), gt(invitations.expiresAt, at));

/** The session's account if it is an owner or admin of the session's company, as the server knows it */
const manager = (c: Context<TenantEnv>) => {
  const me = c.var.scope.account(c.var.session.accountId);
  return me && (me.role === "owner" || me.role === "admin") ? me : undefined;
};

/**
 * GET /api/invitations and DELETE /api/invitations/:id: the open invitations of the session's
 * company, for its owners and admins. The list names who each is for and until when, never the
 * token's hash or the sealed secret. Revoking deletes the row only while it is open, in one
 * statement: of a revoke and an acceptance at the same moment exactly one wins, and an accepted
 * invitation stays as the record of who invited the member.
 */
const openInvitationRoutes = ({ db, now }: InvitationDeps) =>
  new Hono<TenantEnv>()
    .get("/invitations", (c) => {
      const me = manager(c);
      if (!me) return refuse(c, "forbidden", 403);
      const rows = db
        .select()
        .from(invitations)
        .where(and(eq(invitations.companyId, c.var.session.companyId), isOpen(now())))
        .orderBy(asc(invitations.expiresAt), asc(invitations.id))
        .all();
      return reply(c, OpenInvitationsWire, {
        invitations: rows.map((row) => ({
          id: row.id,
          label: row.label ?? "",
          // Every invitation lives INVITATION_MS from its creation, which is not stored by itself
          createdAt: row.expiresAt - INVITATION_MS,
          expiresAt: row.expiresAt,
        })),
      });
    })
    .delete("/invitations/:id", (c) => {
      const me = manager(c);
      if (!me) return refuse(c, "forbidden", 403);
      const id = InvitationRequest.shape.id.safeParse(c.req.param("id"));
      const at = now();
      // Another company's invitation is not found, like one that does not exist
      const gone = id.success
        ? db
            .delete(invitations)
            .where(
              and(
                eq(invitations.id, id.data),
                eq(invitations.companyId, c.var.session.companyId),
                isOpen(at),
              ),
            )
            .returning()
            .get()
        : undefined;
      if (!gone) return refuse(c, "not-found", 404);
      c.var.scope.audit({
        time: at,
        actor: me.id,
        action: "invitation-revoked",
        subject: gone.id,
        signature: new Uint8Array(),
      });
      return reply(c, DoneWire, { ok: true });
    });

/** POST /api/invitations */
const createInvitationRoute = ({ db, now, random }: InvitationDeps) =>
  new Hono<TenantEnv>().post(
    "/invitations",
    afterBody(
      (c, body) => {
        const me = manager(c);
        if (!me) return refuse(c, "forbidden", 403);
        const parsed = InvitationRequest.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        const { id, sealedSecret, label } = parsed.data;
        const token = encodeBytes(random(32));
        const expiresAt = now() + INVITATION_MS;
        const inserted = db
          .insert(invitations)
          .values({
            id,
            companyId: c.var.session.companyId,
            createdBy: me.id,
            tokenHash: hashToken(token),
            expiresAt,
            sealedSecret: Buffer.from(sealedSecret),
            label,
          })
          .onConflictDoNothing()
          .returning()
          .get();
        if (!inserted) return refuse(c, "exists", 409);
        c.var.scope.audit({
          time: now(),
          actor: me.id,
          action: "invitation-created",
          subject: id,
          signature: new Uint8Array(),
        });
        return reply(c, InvitationCreatedWire, { id, token, expiresAt }, 201);
      },
      onlyRoles("owner", "admin"),
    ),
  );

/** /api/invitations: creating one, the open ones and revoking, for owners and admins of the session's company */
export const invitationApiRoutes = (deps: InvitationDeps) =>
  new Hono<TenantEnv>()
    .route("/", createInvitationRoute(deps))
    .route("/", openInvitationRoutes(deps));

/** POST /auth/invitations/:id/accept: public, the token is the proof */
export const acceptInvitationRoute = (deps: AcceptDeps) => {
  const { db, auth, now, allow, address, notify = noNotify } = deps;
  return new Hono().post("/invitations/:id/accept", async (c) => {
    if (!allow(`accept:${address(c.req.raw, c.env as ClientEnv)}`))
      return refuse(c, "too-many-requests", 429);
    const parsed = AcceptRequest.safeParse(await c.req.json().catch(() => undefined));
    if (!parsed.success) return refuse(c, "invalid", 400);
    const at = now();
    const id = c.req.param("id");
    // The token first: without it, nothing about accounts is answered (review of K-203)
    const found = db.select().from(invitations).where(eq(invitations.id, id)).get();
    if (!found || !sameHash(found.tokenHash, hashToken(parsed.data.token)))
      return refuse(c, "invalid-invitation", 410);
    const refused = enrolmentRefusal(deps, parsed.data, address(c.req.raw, c.env as ClientEnv));
    if (refused) return refuse(c, refused.error, refused.status);
    if (db.select().from(accounts).where(eq(accounts.id, parsed.data.accountId)).get())
      return refuse(c, "account-exists", 409);
    // Claimed in one statement: of two requests with the same token, only one gets past this
    const open = db
      .update(invitations)
      .set({ acceptedAt: at })
      .where(
        and(eq(invitations.id, id), isNull(invitations.acceptedAt), gt(invitations.expiresAt, at)),
      )
      .returning()
      .get();
    if (!open) return refuse(c, "invalid-invitation", 410);
    const user = await enrol(
      db,
      auth,
      { ...parsed.data, companyId: open.companyId, role: "member", at },
      (tx) =>
        tx
          .update(invitations)
          .set({ acceptedAt: at, accountId: parsed.data.accountId })
          .where(eq(invitations.id, open.id))
          .run(),
    );
    // Lost a race for the same account ID: the invitation goes back, so it can be used again
    if (!user) {
      db.update(invitations).set({ acceptedAt: null }).where(eq(invitations.id, open.id)).run();
      return refuse(c, "account-exists", 409);
    }
    recordAudit(db, {
      companyId: open.companyId,
      time: at,
      actor: user.id,
      action: "invitation-accepted",
      subject: open.id,
      signature: new Uint8Array(),
    });
    // Its creator checks the new member's keys and certifies them (P-08): it hears of it
    notify({
      companyId: open.companyId,
      recipients: [open.createdBy],
      kind: "invitation-accepted",
      subject: open.id,
      actor: user.id,
    });
    const session = await startSession({ db, auth, now }, user.id, c.req.raw, true);
    return session
      ? reply(c, SessionWire, { accountId: user.id, token: session.token }, 201)
      : refuse(c, "internal", 500);
  });
};
