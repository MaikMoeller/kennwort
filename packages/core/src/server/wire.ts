/**
 * Answers every part of the server shares, and those about the server itself. The server's answers
 * are typed by a schema each (apps/server/src/web/reply.ts); clients parse what they read.
 */
import { z } from "zod";

/** A schema of something that crosses between client and server, and the JSON it reads */
export type WireSchema<Input = unknown> = z.ZodType<unknown, Input>;
export type WireInput<S extends WireSchema> = z.input<S>;

/** A request that is done, by the word its route uses; clients go by the status */
export const DoneWire = z.union([
  z.object({ ok: z.literal(true) }),
  z.object({ stored: z.literal(true) }),
  z.object({ removed: z.literal(true) }),
  z.object({ revoked: z.literal(true) }),
  z.object({ cancelled: z.literal(true) }),
  z.object({ confirmed: z.literal(true) }),
  z.object({ certified: z.literal(true) }),
  z.object({ named: z.literal(true) }),
  z.object({ left: z.literal(true) }),
  z.object({ changed: z.literal(true) }),
]);

/** A refusal; clients go by the status, and by `error` only where a schema of its own names it */
export const RefusedWire = z.object({ error: z.string().min(1) });

/** A limit of the server that keeps something out (#181), named for the person */
export const LimitWire = z.object({
  error: z.literal("limit"),
  limit: z.enum(["vaults", "account-vaults", "versions", "storage"]),
});

/** GET /api/accounts/:accountId, and GET /api/accounts as a list */
export const AccountWire = z.object({ id: z.string().min(1), createdAt: z.number().int() });
export const AccountsWire = z.array(AccountWire);

/** GET /api/pwned/:prefix: the service's range as text; parseRange reads it (P-23) */
export const RangeWire = z.object({ range: z.string() });

/** GET /api/account/export: a download for the person, which no client reads (privacy-export.ts) */
export const PrivacyExportWire = z.record(z.string(), z.unknown());

/** GET /health, for the container's health check */
export const HealthWire = z.object({
  status: z.enum(["ok", "unavailable"]),
  database: z.enum(["ok", "unreachable"]),
});

const count = z.number().int().nonnegative();
/** GET /operator/status, for the operator's monitoring; null for what cannot be read */
export const OperatorStatusWire = z.object({
  version: z.string(),
  startedAt: z.string().optional(),
  schema: z.object({ applied: count.nullable(), known: count }),
  database: z.object({ bytes: count.nullable(), freeBytes: count.nullable() }),
  lastBackupAt: z.string().nullable(),
  companies: count.nullable(),
});
