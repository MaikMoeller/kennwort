/**
 * The audit log's pages and what a client adds to it (P-20). Clients read the pages as AuditExport
 * (chain.ts) and take only types from here, so the web app starts without these schemas (#275)
 */
import { z } from "zod";
import { bytes } from "../sync/bytes.ts";
import { AuditExport, AuditText, CLIENT_ACTIONS } from "./chain.ts";

const place = z.number().int().positive().nullable();
/**
 * GET /api/audit, page by page: where the next page starts (#181), or for a page read backwards
 * the end of the one before it (#184); null where no more follows
 */
export const AuditPageWire = z.union([
  AuditExport.extend({ next: place }),
  AuditExport.extend({ previous: place }),
]);

/** POST /api/audit: an action the client signs itself (P-20) */
export const ClientEventRequest = z.object({
  action: z.enum(CLIENT_ACTIONS),
  subject: AuditText.pipe(z.string().min(1).max(200)),
  signature: bytes(65),
});
