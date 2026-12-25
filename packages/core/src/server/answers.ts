/** Answers of the server that clients take by their status, or never read (issue #169) */
import { z } from "zod";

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

/** GET /api/accounts/:accountId, and GET /api/accounts as a list */
export const AccountWire = z.object({ id: z.string().min(1), createdAt: z.number().int() });
export const AccountsWire = z.array(AccountWire);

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
  attachments: z.object({ bytes: count.nullable() }),
});
