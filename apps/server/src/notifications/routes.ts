/**
 * Notifications under /api (K-602, P-24): the account's own list, marking read, deleting, which
 * kinds go out as push, a live channel (SSE) that only says "something new", and the device's push
 * subscription. Each route reads and writes only rows of the session's account; a row of anyone
 * else answers like one that does not exist. A notice of a new device is held against the device
 * it warns of (held.ts): that one sees it, but cannot mark it read or delete it.
 */
import {
  DoneWire,
  encodeBytes,
  NotificationList,
  NotificationPrefs,
  PushKey,
  PushSubscriptionWire,
} from "@kennwort/core";
import { and, asc, count, desc, eq, isNull, not, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { Db } from "../db/database.ts";
import { notificationPrefs, notifications, pushSubscriptions } from "../db/schema.ts";
import { afterBody } from "../tenancy/after-body.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import { newDeviceHold, withinHold } from "./held.ts";
import type { NotificationHub } from "./notify.ts";
import { prefsOf } from "./notify.ts";
import type { PushDeps } from "./push.ts";

/** What the list shows at most; older rows stay until pruned (MAX_NOTIFICATIONS) */
export const LISTED = 100;
/** Devices with push per account: a bound on the fan-out of one event */
export const MAX_SUBSCRIPTIONS = 20;

export type NotificationRouteDeps = {
  db: Db;
  now: () => number;
  hub: NotificationHub;
  push?: PushDeps | undefined;
  keepAliveMs?: number;
};

const own = (accountId: string, id?: string) =>
  id === undefined
    ? eq(notifications.accountId, accountId)
    : and(eq(notifications.accountId, accountId), eq(notifications.id, id));

const listOf = (db: Db, session: TenantEnv["Variables"]["session"], at: number) => {
  const { accountId } = session;
  const { holds } = newDeviceHold(db, session, at);
  const some = (group: SQL, order: SQL, limit: number) =>
    db
      .select()
      .from(notifications)
      .where(and(own(accountId), group))
      .orderBy(order)
      .limit(limit)
      .all();
  // Held notices of a new device are on the list whatever came after them (held.ts): the oldest
  // always, with the newest of them; the others up to the limit, as before
  const held = withinHold(at) as SQL;
  const [oldest] = some(held, asc(notifications.createdAt), 1);
  const rows = [
    ...some(held, desc(notifications.createdAt), LISTED - 1).filter((row) => row.id !== oldest?.id),
    ...(oldest ? [oldest] : []),
    ...some(not(held), desc(notifications.createdAt), LISTED),
  ].sort((a, b) => b.createdAt - a.createdAt);
  const unread =
    db
      .select({ value: count() })
      .from(notifications)
      .where(and(own(accountId), isNull(notifications.readAt)))
      .get()?.value ?? 0;
  return {
    notifications: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      subject: row.subject,
      actor: row.actor,
      createdAt: row.createdAt,
      read: row.readAt !== null,
      // This session can neither mark it read nor delete it; the app says why
      held: holds(row),
    })),
    unread,
  };
};

const listRoutes = ({ db, now }: NotificationRouteDeps) =>
  new Hono<TenantEnv>()
    .get("/notifications", (c) => reply(c, NotificationList, listOf(db, c.var.session, now())))
    .post("/notifications/read", (c) => {
      const at = now();
      // All but the notices held against this session; those stay unread (held.ts)
      db.update(notifications)
        .set({ readAt: at })
        .where(
          and(
            own(c.var.session.accountId),
            isNull(notifications.readAt),
            newDeviceHold(db, c.var.session, at).free,
          ),
        )
        .run();
      return reply(c, DoneWire, { ok: true });
    })
    .post("/notifications/:id/read", (c) => {
      const row = own(c.var.session.accountId, c.req.param("id"));
      const found = db.select().from(notifications).where(row).get();
      if (!found) return refuse(c, "not-found", 404);
      if (newDeviceHold(db, c.var.session, now()).holds(found)) return refuse(c, "held", 403);
      // Read once: marking it again keeps the first time
      db.update(notifications)
        .set({ readAt: now() })
        .where(and(row, isNull(notifications.readAt)))
        .run();
      return reply(c, DoneWire, { ok: true });
    })
    .delete("/notifications/:id", (c) => {
      const row = own(c.var.session.accountId, c.req.param("id"));
      const found = db.select().from(notifications).where(row).get();
      if (!found) return refuse(c, "not-found", 404);
      if (newDeviceHold(db, c.var.session, now()).holds(found)) return refuse(c, "held", 403);
      db.delete(notifications).where(row).run();
      return reply(c, DoneWire, { ok: true });
    })
    .get("/notifications/preferences", (c) =>
      reply(c, NotificationPrefs, prefsOf(db, c.var.session.accountId)),
    )
    .put(
      "/notifications/preferences",
      afterBody((c, body) => {
        const parsed = NotificationPrefs.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        const prefs = JSON.stringify(parsed.data);
        db.insert(notificationPrefs)
          .values({ accountId: c.var.session.accountId, prefs })
          .onConflictDoUpdate({ target: notificationPrefs.accountId, set: { prefs } })
          .run();
        return reply(c, NotificationPrefs, parsed.data);
      }),
    );

/** "ready" once listening, then "notification" with no data for each new row, and pings */
const liveRoute = ({ hub, keepAliveMs = 20_000 }: NotificationRouteDeps) =>
  new Hono<TenantEnv>().get("/notifications/events", (c) =>
    streamSSE(c, async (stream) => {
      // An account that left the company hears nothing more (as the vault stream, review of K-307)
      const stillIn = () => {
        const stayed = c.var.scope.account(c.var.session.accountId)?.leftAt == null;
        if (!stayed) stream.abort();
        return stayed;
      };
      const unsubscribe = hub.subscribe(c.var.session.accountId, (event) => {
        if (!stillIn()) return;
        // Whoever wrote the version has it, and pulled the vault right before (issue #339); a change
        // someone else makes at the same time comes with an event of its own
        if (event?.by !== undefined && event.by === c.var.session.sessionId) return;
        // A vault's change names only the vault; who may hear it the sync worked out (P-21)
        void stream.writeSSE(
          event ? { event: "vault", data: event.vault } : { event: "notification", data: "" },
        );
      });
      stream.onAbort(unsubscribe);
      await stream.writeSSE({ event: "ready", data: "" });
      while (!stream.aborted) {
        await stream.sleep(keepAliveMs);
        if (!stream.aborted && stillIn()) await stream.writeSSE({ event: "ping", data: "" });
      }
    }),
  );

const subscriptionCount = (db: Db, accountId: string) =>
  db
    .select({ value: count() })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.accountId, accountId))
    .get()?.value ?? 0;

/** The device's push subscription; 404 for the key and the subscription where push is not set up */
const pushRoutes = ({ db, now, push }: NotificationRouteDeps) =>
  new Hono<TenantEnv>()
    .get("/push/key", async (c) =>
      push
        ? reply(c, PushKey, { publicKey: encodeBytes((await push.vapid()).publicKey) })
        : refuse(c, "not-found", 404),
    )
    .put(
      "/push/subscription",
      afterBody(
        (c, body) => {
          if (!push) return refuse(c, "not-found", 404);
          const parsed = PushSubscriptionWire.safeParse(body);
          const sessionId = c.var.session.sessionId;
          if (!parsed.success || !push.allowHost(parsed.data.endpoint) || !sessionId)
            return refuse(c, "invalid", 400);
          const { endpoint } = parsed.data;
          const accountId = c.var.session.accountId;
          const mine = db
            .select()
            .from(pushSubscriptions)
            .where(
              and(
                eq(pushSubscriptions.endpoint, endpoint),
                eq(pushSubscriptions.accountId, accountId),
              ),
            )
            .get();
          if (!mine && subscriptionCount(db, accountId) >= MAX_SUBSCRIPTIONS)
            return refuse(c, "too-many", 409);
          // The same browser signed in to another account takes its address along: one account per device
          db.insert(pushSubscriptions)
            .values({ endpoint, accountId, sessionId, createdAt: now() })
            .onConflictDoUpdate({
              target: pushSubscriptions.endpoint,
              set: { accountId, sessionId },
            })
            .run();
          return reply(c, DoneWire, { ok: true });
        },
        (c) => (push ? undefined : refuse(c, "not-found", 404)),
      ),
    )
    .delete(
      "/push/subscription",
      afterBody((c, body) => {
        const parsed = PushSubscriptionWire.safeParse(body);
        if (!parsed.success) return refuse(c, "invalid", 400);
        db.delete(pushSubscriptions)
          .where(
            and(
              eq(pushSubscriptions.endpoint, parsed.data.endpoint),
              eq(pushSubscriptions.accountId, c.var.session.accountId),
            ),
          )
          .run();
        return reply(c, DoneWire, { ok: true });
      }),
    );

export const notificationRoutes = (deps: NotificationRouteDeps) =>
  new Hono<TenantEnv>()
    .route("/", listRoutes(deps))
    .route("/", liveRoute(deps))
    .route("/", pushRoutes(deps));
