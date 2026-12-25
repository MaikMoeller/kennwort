/**
 * What the server's answers are typed by (apps/server/src/web/reply.ts), and the shared answers
 * clients read. Those no client reads are in answers.ts, so the web app starts without them (#275)
 */
import { z } from "zod";

/** A schema of something that crosses between client and server, and the JSON it reads */
export type WireSchema<Input = unknown> = z.ZodType<unknown, Input>;
export type WireInput<S extends WireSchema> = z.input<S>;

/** A limit of the server that keeps something out (#181), named for the person */
export const LimitWire = z.object({
  error: z.literal("limit"),
  limit: z.enum([
    "vaults",
    "account-vaults",
    "versions",
    "storage",
    "attachment-size",
    "attachments",
    "open-attachments",
  ]),
});

/** GET /api/pwned/:prefix: the service's range as text; parseRange reads it (P-23) */
export const RangeWire = z.object({ range: z.string() });
