/**
 * Devices (K-303, P-04: "Die Geräteliste zeigt jedes Gerät, abmelden widerruft dessen Sitzung").
 * A client sends a random device ID and a name it makes up from its browser at every request; a
 * sign-in then keeps one session per device and account, so the sessions are the device list. The
 * name is the device's own label, never checked; the server shows it back to the same account only.
 */
import { DevicesWire, DoneWire } from "@kennwort/core";
import { and, eq, gt, inArray, ne } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/database.ts";
import { accounts, authSession, deviceSessions, knownDevices } from "../db/schema.ts";
import { type Notify, noNotify } from "../notifications/notify.ts";
import type { TenantEnv } from "../tenancy/routes.ts";
import { refuse, reply } from "../web/reply.ts";
import type { Auth } from "./better-auth.ts";

export const DEVICE_HEADER = "x-kennwort-device";
export const DEVICE_NAME_HEADER = "x-kennwort-device-name";

/** The device's ID (16 random bytes, base64url) and its name, when both are sent and well-formed */
export const deviceOf = (request: Request) => deviceIn(request.headers);

const deviceIn = (headers: Headers) => {
  const id = headers.get(DEVICE_HEADER);
  const name = decodeName(headers.get(DEVICE_NAME_HEADER));
  return id && /^[A-Za-z0-9_-]{22}$/.test(id) && name ? { id, name } : undefined;
};

// Headers carry Latin-1 only, so the client percent-encodes the name; control characters are refused
const decodeName = (raw: string | null) => {
  if (!raw) return undefined;
  try {
    const name = decodeURIComponent(raw).trim();
    return name.length > 0 && name.length <= 64 && !/\p{Cc}/u.test(name) ? name : undefined;
  } catch {
    return undefined;
  }
};

export type SessionDeps = { db: Db; auth: Auth; now: () => number; notify?: Notify | undefined };

/**
 * A sign-in from a device (issue #196): one the account has not signed in from before is
 * remembered, and the person hears of it, once. A sign-in that names no device cannot be
 * recognised and is new every time; otherwise leaving the header out would keep it quiet. The
 * device ID is the client's own random choice, so it proves nothing: whoever copies one from a
 * device has that device already. At the `enrolment` of an account its first device is only
 * remembered; there is nobody yet to tell. A device that another one signs out is forgotten
 * again (deviceRoutes). The notice and the device carry the same time: a device is never known
 * from before its own notice, so it cannot take that notice away (notifications/held.ts).
 */
export const noteDevice = (
  { db, now, notify = noNotify }: Omit<SessionDeps, "auth">,
  accountId: string,
  headers: Headers,
  enrolment = false,
) => {
  const device = deviceIn(headers);
  const known =
    device &&
    db
      .select()
      .from(knownDevices)
      .where(and(eq(knownDevices.accountId, accountId), eq(knownDevices.deviceId, device.id)))
      .get() !== undefined;
  if (known) return;
  const account = enrolment
    ? undefined
    : db.select().from(accounts).where(eq(accounts.id, accountId)).get();
  const at = now();
  // IDs only, like every notification (P-24); the device list names the device to its account
  if (account)
    notify({ companyId: account.companyId, recipients: [accountId], kind: "new-device", at });
  if (device)
    db.insert(knownDevices)
      .values({ accountId, deviceId: device.id, firstSeenAt: at })
      .onConflictDoNothing()
      .run();
};

/**
 * A session Better Auth made itself (a passkey sign-in): the device is noted like any sign-in's,
 * and the session is tied to it. So the device list names it, and signing it out from another
 * device forgets the device as it does after any other sign-in (review of #196). The device's
 * earlier sessions stay, as before.
 */
export const noteEndpointSession = (
  deps: Omit<SessionDeps, "auth">,
  accountId: string,
  headers: Headers,
  sessionId: string,
) => {
  noteDevice(deps, accountId, headers);
  const device = deviceIn(headers);
  if (!device) return;
  deps.db
    .insert(deviceSessions)
    .values({
      sessionId,
      accountId,
      deviceId: device.id,
      name: device.name,
      createdAt: Date.now(),
      lastSeenAt: Date.now(),
    })
    .onConflictDoNothing()
    .run();
};

/**
 * A new session for the account; from a device that says who it is, its earlier sessions of this
 * account end, so each device holds one
 */
export const startSession = async (
  deps: SessionDeps,
  accountId: string,
  request: Request,
  enrolment = false,
) => {
  const { db } = deps;
  const session = await (await deps.auth.$context).internalAdapter.createSession(accountId);
  if (session) noteDevice(deps, accountId, request.headers, enrolment);
  const device = deviceOf(request);
  if (!session || !device) return session;
  db.transaction((tx) => {
    const earlier = tx
      .select({ id: deviceSessions.sessionId })
      .from(deviceSessions)
      .where(and(eq(deviceSessions.accountId, accountId), eq(deviceSessions.deviceId, device.id)))
      .all()
      .map((row) => row.id);
    if (earlier.length > 0)
      tx.delete(authSession)
        .where(
          and(
            eq(authSession.userId, accountId),
            inArray(authSession.id, earlier),
            ne(authSession.id, session.id),
          ),
        )
        .run();
    tx.insert(deviceSessions)
      .values({
        sessionId: session.id,
        accountId,
        deviceId: device.id,
        name: device.name,
        createdAt: Date.now(),
        lastSeenAt: Date.now(),
      })
      .run();
  });
  return session;
};

/** The session was used: its device's last activity moves (review of K-303) */
export const touchDevice = (db: Db, sessionId: string | undefined, now: number) => {
  if (!sessionId) return;
  db.update(deviceSessions)
    .set({ lastSeenAt: now })
    .where(eq(deviceSessions.sessionId, sessionId))
    .run();
};

/** GET /api/devices and DELETE /api/devices/:id: only the session's own account's devices */
export const deviceRoutes = ({ db, now }: { db: Db; now: () => number }) =>
  new Hono<TenantEnv>()
    .get("/devices", (c) => {
      const { accountId, sessionId } = c.var.session;
      const rows = db
        .select({
          id: authSession.id,
          name: deviceSessions.name,
          signedInAt: authSession.createdAt,
          lastSeenAt: deviceSessions.lastSeenAt,
          updatedAt: authSession.updatedAt,
        })
        .from(authSession)
        .leftJoin(deviceSessions, eq(deviceSessions.sessionId, authSession.id))
        .where(and(eq(authSession.userId, accountId), gt(authSession.expiresAt, new Date(now()))))
        .all();
      return reply(c, DevicesWire, {
        devices: rows.map((row) => ({
          id: row.id,
          name: row.name,
          signedInAt: row.signedInAt.getTime(),
          // A session without a device (no header sent) has only Better Auth's daily update
          lastSeenAt: row.lastSeenAt ?? row.updatedAt.getTime(),
          current: row.id === sessionId,
        })),
      });
    })
    .delete("/devices/:id", (c) => {
      const { accountId, sessionId } = c.var.session;
      const id = c.req.param("id");
      const removed = db.transaction((tx) => {
        const deviceOfSession = (session: string) =>
          tx
            .select({ id: deviceSessions.deviceId })
            .from(deviceSessions)
            .where(
              and(eq(deviceSessions.sessionId, session), eq(deviceSessions.accountId, accountId)),
            )
            .get()?.id;
        // Read before the session goes: its row here goes with it (on delete cascade)
        const device = deviceOfSession(id);
        const own = deviceOfSession(sessionId ?? "");
        const session = tx
          .delete(authSession)
          .where(and(eq(authSession.id, id), eq(authSession.userId, accountId)))
          .returning()
          .get();
        // Signed out from another device, it is one the person turned away: the account forgets
        // it, so its next sign-in tells the person again (issue #196). A device that signs out
        // itself, or an older session of its own, stays known.
        if (session && device && device !== own)
          tx.delete(knownDevices)
            .where(and(eq(knownDevices.accountId, accountId), eq(knownDevices.deviceId, device)))
            .run();
        return session;
      });
      return removed ? reply(c, DoneWire, { removed: true }) : refuse(c, "not-found", 404);
    });
