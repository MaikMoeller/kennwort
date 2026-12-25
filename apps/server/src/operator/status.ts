/**
 * The operator's status (#197): what /health leaves out on purpose, for the person who runs the
 * server. GET /operator/status answers only with the token of KENNWORT_OPERATOR_TOKEN as
 * `Authorization: Bearer`; without that setting the route does not exist. Nothing a request claims
 * about where it comes from opens it: not the socket's peer (behind Caddy every request has a
 * private one), not Host, not a Forwarded header. A request a proxy passed on gets no answer even
 * with the token, so the status is asked on the server itself (`kennwort-server status`) and the
 * token never travels through the proxy. The answer holds counts and versions, no name and no
 * secret.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { statfsSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { OperatorStatusWire } from "@kennwort/core";
import { Hono } from "hono";
import type { Db } from "../db/database.ts";
import { migrations } from "../db/migrations.gen.ts";
import { lastBackupAt } from "../operations/last-backup.ts";
import { refuse, reply } from "../web/reply.ts";

export type OperatorDeps = {
  /** KENNWORT_OPERATOR_TOKEN, at least 32 characters (config.ts) */
  token: string;
  /** The database's path, for its size and the space left beside it */
  database: string;
  /** This server's version, X.Y.Z */
  version: string;
  /** When this process started, ms */
  startedAt: number;
};

/** What a reverse proxy adds to a request it passes on (RFC 7239, RFC 9110 "Via", de facto X-*) */
const PROXY_HEADERS = [
  "forwarded",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "via",
] as const;

const digest = (text: string) => createHash("sha256").update(text).digest();

/**
 * Compares in constant time (node:crypto timingSafeEqual). Both sides are hashed first, so they
 * have one length and the comparison tells nothing of the token, not even how long it is.
 */
export const sameToken = (given: string, expected: string) =>
  timingSafeEqual(digest(given), digest(expected));

const BEARER = "Bearer ";
const bearerOf = (request: Request) => {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith(BEARER) ? header.slice(BEARER.length) : "";
};

/** A value read from the database or the disk, null when either is gone: the status still answers */
const orNull = <T>(read: () => T | undefined) => {
  try {
    return read() ?? null;
  } catch {
    return null;
  }
};

const count = (db: Db, table: "companies" | "__drizzle_migrations") =>
  (db.$client.query(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;

const attachedBytes = (db: Db) =>
  (db.$client.query("SELECT coalesce(sum(length), 0) AS n FROM attachments").get() as { n: number })
    .n;

const iso = (ms: number | undefined) => (ms === undefined ? undefined : new Date(ms).toISOString());

const statusOf = (db: Db, deps: OperatorDeps) => {
  const onDisk = deps.database !== ":memory:";
  return {
    version: deps.version,
    startedAt: iso(deps.startedAt),
    schema: { applied: orNull(() => count(db, "__drizzle_migrations")), known: migrations.length },
    database: {
      bytes: orNull(() => (onDisk ? statSync(deps.database).size : undefined)),
      freeBytes: orNull(() => {
        if (!onDisk) return undefined;
        const disk = statfsSync(dirname(deps.database));
        return disk.bavail * disk.bsize;
      }),
    },
    lastBackupAt: orNull(() => iso(lastBackupAt(db))),
    companies: orNull(() => count(db, "companies")),
    // Of all companies, padded: what the database and every backup hold of files (#195)
    attachments: { bytes: orNull(() => attachedBytes(db)) },
  };
};

export const operatorRoutes = (db: Db, deps: OperatorDeps) => {
  const routes = new Hono();
  routes.get("/status", (c) => {
    if (PROXY_HEADERS.some((name) => c.req.raw.headers.has(name)))
      return refuse(c, "not-found", 404);
    if (!sameToken(bearerOf(c.req.raw), deps.token))
      return refuse(c, "unauthenticated", 401, { "www-authenticate": "Bearer" });
    return reply(c, OperatorStatusWire, statusOf(db, deps), 200, { "cache-control": "no-store" });
  });
  return routes;
};
