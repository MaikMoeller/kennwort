// Starts the server: settings, database with migrations, HTTP on the configured port
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./app.ts";
import { authenticateWith, createAuth } from "./auth/better-auth.ts";
import { startSignInSweep } from "./auth/cleanup.ts";
import { clientAddress } from "./auth/client-address.ts";
import { rateLimiter } from "./auth/limits.ts";
import { readConfig } from "./config.ts";
import { openDatabase } from "./db/database.ts";
import { upgradeDatabase } from "./db/upgrade.ts";
import { MAX_BODY_BYTES } from "./limits/limits.ts";
import { createLog } from "./log.ts";
import { PUSH_HOSTS, pushHostAllowed } from "./notifications/push.ts";
import { loadVapid } from "./notifications/vapid.ts";
import { createProvider } from "./oidc/provider.ts";
import { startBackups } from "./operations/auto-backup.ts";
import { backupInProcess } from "./operations/backup-process.ts";
import { parseCommand, runCommand } from "./operations/command.ts";
import { interruptedRestore } from "./operations/restore.ts";
import { PWNED_LIMIT } from "./pwned/routes.ts";
import { upstreamRanges } from "./pwned/upstream.ts";
import { shutdown } from "./shutdown.ts";
import { startAttachmentSweep } from "./sync/attachment-sweep.ts";
import { latestRelease } from "./updates/releases.ts";
import { startUpdateCheck } from "./updates/update-check.ts";
import { SERVER_VERSION } from "./version.ts";

// health, backup and restore (K-703) run instead of the server and need fewer settings
const exitCode = await runCommand(parseCommand(process.argv.slice(2)), {
  env: process.env,
  log: createLog("info", (line) => console.log(line)),
  fetch: (url, init) => fetch(url, init),
  now: Date.now,
  print: (text) => console.log(text),
});
if (exitCode !== undefined) process.exit(exitCode);

const config = readConfig(process.env);
if (!config.ok) {
  // A log line for operators, not a text of the interface
  const failure = { level: "error", message: "invalid settings", fields: config.error }; // i18n-ignore
  console.error(JSON.stringify(failure));
  process.exit(1);
}
const {
  port,
  database,
  logLevel,
  publicUrl,
  authSecret,
  behindProxy,
  logAddresses,
  setupCode,
  pwnedUrl,
  webRoot,
  secure,
  oidc,
  updateCheck,
  limits,
  operatorToken,
} = config.value;
const log = createLog(logLevel, (line) => console.log(line));

if (database !== ":memory:") mkdirSync(dirname(database), { recursive: true });
// Never an empty database in place of one a restore had already set aside (#323)
const interrupted = interruptedRestore(database);
if (interrupted) {
  log(
    "error",
    "a restore was cut off and the database is missing: run restore again with the backup, or with the replaced file to go back",
    { database, replaced: interrupted.replaced },
  );
  process.exit(1);
}
const db = openDatabase(database);
// Never on a newer schema, never a migration without a copy of the state before it (#187)
const upgraded = upgradeDatabase(db, database, { now: Date.now, version: SERVER_VERSION });
if (!upgraded.ok) {
  const newer = upgraded.error === "newer-schema";
  log(
    "error",
    newer
      ? "the database was migrated by a newer Kennwort: start that version or a newer one"
      : "no copy of the database could be written before migrating: nothing was changed",
    { migratedBy: newer ? upgraded.migratedBy : undefined, serverVersion: SERVER_VERSION },
  );
  process.exit(1);
}
if (upgraded.value.copy) log("info", "database copied before migrating", upgraded.value);
const origin = new URL(publicUrl).origin;
const auth = createAuth(db, {
  secret: authSecret,
  baseURL: origin,
  rpID: new URL(publicUrl).hostname,
  origin,
  log,
});
const signIn = {
  auth,
  secret: authSecret,
  origin,
  now: Date.now,
  random: (length: number) => crypto.getRandomValues(new Uint8Array(length)),
  allow: rateLimiter(20, 60_000),
  address: clientAddress(behindProxy),
  setupCode,
  // Sign-in with OpenID Connect (K-604) where the operator configured a provider
  oidc: oidc ? { provider: createProvider(oidc, fetch, Date.now), publicUrl } : undefined,
};
// Web Push (K-602): the VAPID key is made at the first start and kept in the database
const pushConfig = config.value.push;
const vapid = pushConfig ? loadVapid(db, Date.now()) : undefined;
const push =
  pushConfig && vapid
    ? {
        fetch: (url: string, init: RequestInit) => fetch(url, init),
        vapid: () => vapid,
        subject: pushConfig.subject,
        allowHost: pushHostAllowed([...PUSH_HOSTS, ...pushConfig.extraHosts]),
      }
    : undefined;
// The leak check's proxy (K-603) asks the configured service with nothing but a SHA-1 prefix
const pwned = pwnedUrl
  ? {
      ranges: upstreamRanges({ url: pwnedUrl, fetch, now: Date.now }),
      allow: rateLimiter(PWNED_LIMIT.max, PWNED_LIMIT.windowMs),
    }
  : undefined;
const app = createApp({
  db,
  log,
  authenticate: authenticateWith(auth),
  signIn,
  push,
  pwned,
  webRoot,
  secure,
  limits,
  logAddresses,
  operator: operatorToken
    ? { token: operatorToken, database, version: SERVER_VERSION, startedAt: Date.now() }
    : undefined,
});
// The peer address goes to the app as its environment; the rate limits count it
const server = Bun.serve({
  port,
  // Bun closes a connection after 10 s without data by default; the live sync pings every 20 s
  idleTimeout: 60,
  // The app answers a body over its limit itself (limits.ts); this stops what would get past it
  maxRequestBodySize: 2 * MAX_BODY_BYTES,
  fetch: (request, bun) => app.fetch(request, { address: bun.requestIP(request)?.address }),
});
log("info", "listening", { port: server.port });
// Expired challenges and failed sign-ins that no longer count go, now and every hour (#181)
startSignInSweep({ db, now: Date.now });
// So do uploads nothing claimed and attached files their entry no longer names (#195)
startAttachmentSweep({ db, now: Date.now });
// `docker stop` and Ctrl-C end the server at once and cleanly (#197)
const stop = shutdown({ server, db, log });
const ending = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    ending.abort();
    stop();
    process.exit(0);
  });
// Backups the server makes itself and the notice about an old one (#188)
if (config.value.backup.dir || config.value.backup.maxAgeMs !== undefined)
  startBackups({
    db,
    database,
    settings: config.value.backup,
    backup: backupInProcess({ signal: ending.signal }),
    notify: app.notify,
    now: Date.now,
    startedAt: Date.now(),
    log,
  });
// The update notice (K-703), unless the operator turned it off
if (updateCheck)
  startUpdateCheck({
    db,
    notify: app.notify,
    now: Date.now,
    current: SERVER_VERSION,
    latest: () => latestRelease(fetch),
  });
