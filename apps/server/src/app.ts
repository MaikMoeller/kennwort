/** The HTTP API (Hono): one place where every route is mounted and every request logged */
import { HealthWire } from "@kennwort/core";
import { createOriginCheck } from "@speicherstadt/auth-security/origin";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { Hono, type MiddlewareHandler } from "hono";
import { companyRecoveryRoutes } from "./account/company-recovery.ts";
import { deletionRoutes } from "./account/deletion.ts";
import { emergencyRoutes } from "./account/emergency.ts";
import { memberRoutes } from "./account/members.ts";
import { policyRoutes } from "./account/policy.ts";
import { rekeyRoutes } from "./account/rekey.ts";
import { rootRoutes } from "./account/root.ts";
import { accountRoutes } from "./account/routes.ts";
import { auditRoutes } from "./audit/routes.ts";
import { type Auth, CLIENT_HEADER } from "./auth/better-auth.ts";
import type { ClientAddress, ClientEnv } from "./auth/client-address.ts";
import { deviceRoutes, noteEndpointSession, touchDevice } from "./auth/devices.ts";
import { extensionCors } from "./auth/extension-cors.ts";
import { acceptInvitationRoute, invitationApiRoutes } from "./auth/invitations.ts";
import { loginKeyRoutes } from "./auth/login-key.ts";
import { pairingApiRoutes, pairingPublicRoutes } from "./auth/pairings.ts";
import { createSecurityEvents, type SecurityEvents } from "./auth/security-events.ts";
import { setupRoute } from "./auth/setup.ts";
import type { Db } from "./db/database.ts";
import { accounts, authSession } from "./db/schema.ts";
import { DEFAULT_LIMITS, type Limits, limitBody, usageMeter } from "./limits/limits.ts";
import { linkApiRoutes, linkPublicRoutes } from "./links/routes.ts";
import { type Log, pathForLog } from "./log.ts";
import { type AccountEvent, createNotifier, type NotificationHub } from "./notifications/notify.ts";
import { createPusher, type PushDeps } from "./notifications/push.ts";
import { notificationRoutes } from "./notifications/routes.ts";
import { oidcApiRoutes } from "./oidc/api-routes.ts";
import type { Provider } from "./oidc/provider.ts";
import { oidcPublicRoutes } from "./oidc/routes.ts";
import { type OperatorDeps, operatorRoutes } from "./operator/status.ts";
import { type PwnedDeps, pwnedRoutes } from "./pwned/routes.ts";
import { attachmentRoutes } from "./sync/attachment-routes.ts";
import { createHub, type Hub } from "./sync/hub.ts";
import { logRoutes } from "./sync/log-routes.ts";
import { requestRoutes } from "./sync/request-routes.ts";
import { syncRoutes } from "./sync/routes.ts";
import { storedBytes } from "./sync/scope.ts";
import { shareRoutes } from "./sync/share-routes.ts";
import { companyRoutes, type TenantEnv } from "./tenancy/routes.ts";
import { companyScope } from "./tenancy/scope.ts";
import type { Authenticate, Session } from "./tenancy/session.ts";
import { refuse, reply } from "./web/reply.ts";
import { securityHeaders } from "./web/security-headers.ts";
import { webFiles } from "./web/static-files.ts";

/** Sign-in: Better Auth, the sign-in key routes and invitations (K-203); absent in tests of other parts */
export type SignIn = {
  auth: Auth;
  secret: string;
  /** The server's own origin: what sign-in signatures name, and for CSRF checks on cookies */
  origin: string;
  now: () => number;
  random: (length: number) => Uint8Array;
  allow: (key: string) => boolean;
  address: ClientAddress;
  setupCode?: string | undefined;
  /** Sign-in with OpenID Connect (K-604): the provider and the address people open */
  oidc?: { provider: Provider; publicUrl: string } | undefined;
};

export type Deps = {
  db: Db;
  log: Log;
  authenticate: Authenticate;
  signIn?: SignIn;
  hub?: Hub;
  /** The notifications' live channel per account (K-602) */
  notificationHub?: NotificationHub;
  /** Web Push (K-602); without it notifications show in the app only */
  push?: PushDeps | undefined;
  now?: () => number;
  keepAliveMs?: number;
  /** The built web app to serve (KENNWORT_WEB_ROOT); without it the server answers only its API */
  webRoot?: string | undefined;
  /** Whether people reach the server over https (KENNWORT_PUBLIC_URL): HSTS and upgrades */
  secure?: boolean;
  /** The leak check's proxy (K-603); without it the route answers that the check is off */
  pwned?: PwnedDeps | undefined;
  /** What a company and an account may store (#181, KENNWORT_LIMIT_*) */
  limits?: Limits;
  /** The security log names client addresses (KENNWORT_LOG_ADDRESSES); on unless turned off */
  logAddresses?: boolean;
  /** The operator's status (#197); without a token the route does not exist */
  operator?: OperatorDeps | undefined;
};

const hasLeft = (db: Db, accountId: string) =>
  db.select({ leftAt: accounts.leftAt }).from(accounts).where(eq(accounts.id, accountId)).get()
    ?.leftAt != null;

/** The account is there and in the company; the session has not run out, and nobody ended it (P-12) */
const holds = (db: Db, { accountId, sessionId }: Session) =>
  db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.id, accountId), isNull(accounts.leftAt)))
    .get() !== undefined &&
  (sessionId === undefined ||
    db
      .select({ id: authSession.id })
      .from(authSession)
      .where(and(eq(authSession.id, sessionId), gt(authSession.expiresAt, new Date())))
      .get() !== undefined);

const databaseReachable = (db: Db) => {
  try {
    db.get(sql`select 1`);
    return true;
  } catch {
    return false;
  }
};

const mountSignIn = (
  app: Hono,
  api: Hono<TenantEnv>,
  {
    db,
    log,
    notify,
    signIn,
    authenticate,
    security,
  }: {
    db: Db;
    log: Log;
    notify: ReturnType<typeof createNotifier>;
    signIn: SignIn;
    authenticate: Authenticate;
    security: SecurityEvents;
  },
) => {
  const deps = { db, ...signIn, notify, authenticate, security };
  // A reached limit on any sign-in route, Better Auth's own included, is a line in the security
  // log (issue #196); here, so a route added later cannot forget it
  app.use("/auth/*", async (c, next) => {
    await next();
    if (c.res.status === 429)
      security.rateLimited(c.req.path, signIn.address(c.req.raw, c.env as ClientEnv));
  });
  // A passkey sign-in is Better Auth's own route: its new session tells of a new device as well
  signIn.auth.onEndpointSession((accountId, headers, sessionId) =>
    noteEndpointSession(deps, accountId, headers, sessionId),
  );
  // Invitations, pairing, one-time links, deleting the account and its data export (K-607)
  for (const routes of [invitationApiRoutes, pairingApiRoutes, linkApiRoutes, deletionRoutes])
    api.route("/", routes(deps));
  // Public: sign-in key, accepting an invitation, and Better Auth (passkeys, sessions) for the rest
  app.route("/auth/login-key", loginKeyRoutes(deps));
  app.route("/auth/pairings", pairingPublicRoutes(deps));
  // One-time links (K-601): fetched without an account, by the ID in the link's address
  app.route("/auth/links", linkPublicRoutes(deps));
  app.route("/auth", acceptInvitationRoute(deps));
  app.route("/auth", setupRoute({ ...deps, setupCode: signIn.setupCode }));
  if (signIn.oidc) {
    const oidc = { ...deps, ...signIn.oidc, log };
    app.route("/auth", oidcPublicRoutes(oidc));
    api.route("/", oidcApiRoutes(oidc));
  } else {
    // The app asks on every load whether there is a provider: without one that is an answer, not
    // a 404 in the browser's console (issue 199)
    app.get("/auth/oidc", (c) => c.body(null, 204));
  }
  app.on(["GET", "POST"], "/auth/*", (c) => {
    // Better Auth's rate limit reads the client address from this header only; any value a
    // client sent itself is stripped first (review of K-203)
    const request = new Request(c.req.raw);
    request.headers.delete(CLIENT_HEADER);
    const ip = signIn.address(c.req.raw, c.env as ClientEnv);
    if (ip !== "unknown") request.headers.set(CLIENT_HEADER, ip);
    return signIn.auth.handler(request);
  });
};

const sessionMiddleware = (
  db: Db,
  authenticate: Authenticate,
  now: () => number,
  origin?: string,
): MiddlewareHandler<TenantEnv> => {
  const checkOrigin = origin ? createOriginCheck({ allowed: [origin] }) : undefined;
  return async (c, next) => {
    // State-changing requests carrying a Cookie header must come from Kennwort's own origin (CSRF)
    if (checkOrigin && c.req.raw.headers.has("cookie") && !checkOrigin(c.req.raw).ok)
      return refuse(c, "forbidden", 403);
    const session = await authenticate(c.req.raw);
    // Someone who left the company (K-307) gets in nowhere, with any session they still hold
    if (!session || hasLeft(db, session.accountId)) return refuse(c, "unauthenticated", 401);
    c.set("session", session);
    touchDevice(db, session.sessionId, now());
    c.set("scope", companyScope(db, session.companyId));
    c.set("stillSignedIn", () => holds(db, session));
    await next();
  };
};

export const createApp = ({
  db,
  log,
  authenticate,
  signIn,
  hub = createHub(),
  notificationHub = createHub<AccountEvent>(),
  push,
  now = Date.now,
  keepAliveMs,
  webRoot,
  secure = false,
  pwned,
  limits = DEFAULT_LIMITS,
  logAddresses = true,
  operator,
}: Deps) => {
  const app = new Hono();
  // Notifications (K-602) from events the routes handle anyway, IDs only
  const notify = createNotifier({
    db,
    now,
    hub: notificationHub,
    push: push ? createPusher(db, push, log, now) : undefined,
  });

  // Method, path without query string, status and duration; nothing of headers or body
  app.use(async (c, next) => {
    const started = performance.now();
    await next();
    log("info", "request", {
      method: c.req.method,
      path: pathForLog(c.req.path),
      status: c.res.status,
      ms: Math.round(performance.now() - started),
    });
  });

  // The CSP and the other security headers on every answer, error pages included
  app.use(securityHeaders(secure));

  // The extension's popup calls the API from its own origin (K-402); before the session check,
  // which a preflight without a token would fail
  app.use(extensionCors);

  // No body over 2 MiB on any route, with or without a session (#181)
  app.use(limitBody);

  app.get("/health", (c) => {
    const ok = databaseReachable(db);
    return reply(
      c,
      HealthWire,
      { status: ok ? "ok" : "unavailable", database: ok ? "ok" : "unreachable" },
      ok ? 200 : 503,
    );
  });

  if (operator) app.route("/operator", operatorRoutes(db, operator));

  // Everything under /api needs a session; routes see only the session's company
  const api = new Hono<TenantEnv>();
  const requireSession = sessionMiddleware(db, authenticate, now, signIn?.origin);
  api.use(requireSession);
  api.route("/", companyRoutes());
  api.route("/", auditRoutes({ db, now }));
  const security = createSecurityEvents({ db, log, logAddresses });
  // Without sign-in there is no address of its own, and no account gets keys
  const own = { origin: "", address: () => "unknown", ...signIn, security };
  api.route("/", accountRoutes({ db, now, own }));
  api.route("/", rekeyRoutes({ db, now, notify, own }));
  api.route("/", memberRoutes({ db, now }));
  api.route("/", policyRoutes({ db, now }));
  api.route("/", rootRoutes({ db, now, notify }));
  api.route("/", companyRecoveryRoutes({ db, now }));
  api.route("/", emergencyRoutes({ db, now, notify }));
  api.route("/", deviceRoutes({ db, now }));
  api.route("/", logRoutes({ db, now, notify }));
  api.route("/", requestRoutes({ db, now, notify }));
  api.route("/", shareRoutes({ db, now, notify }));
  api.route("/", attachmentRoutes({ db, now, limits }));
  api.route("/", pwnedRoutes(pwned));
  const usage = usageMeter((companyId) => storedBytes(db, companyId), now);
  const live = { db, now, ...(keepAliveMs ? { keepAliveMs } : {}) };
  api.route("/", syncRoutes({ ...live, hub, accounts: notificationHub, limits, usage }));
  api.route("/", notificationRoutes({ ...live, hub: notificationHub, push }));
  if (signIn) mountSignIn(app, api, { db, log, notify, signIn, authenticate, security });
  app.route("/api", api);
  if (webRoot) app.on(["GET", "HEAD"], "*", webFiles(webRoot, secure));

  // Every answer is JSON, unknown routes too; clients and the stand-in (K-207) rely on it
  app.notFound((c) => refuse(c, "not-found", 404));

  app.onError((error, c) => {
    log("error", "unhandled", { path: pathForLog(c.req.path), name: error.name });
    return refuse(c, "internal", 500);
  });

  // The tenancy test tells the middleware from endpoints by this handler, not by method and path
  return Object.assign(app, { requireSession, hub, notificationHub, notify });
};
