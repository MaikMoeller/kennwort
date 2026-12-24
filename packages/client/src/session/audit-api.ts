/**
 * The company's audit log for its page (#184, P-20): one page of events, oldest first. Nothing in
 * it is trusted: the caller checks numbers, chain and signatures (packages/core/src/audit).
 */
import { AuditExport } from "@kennwort/core";
import type { Call } from "./api.ts";

/** The page that ends before a number or with the newest event, or the one from a number on */
export type AuditPlace = { before: number | "end" } | { from: number };

const queryOf = (place: AuditPlace) =>
  "from" in place ? `from=${place.from}` : `before=${place.before}`;

export const auditCalls = (call: Call) => ({
  /** Undefined when the server gives none: not reachable, not allowed or not readable */
  auditPage: async (token: string, place: AuditPlace) => {
    const answer = await call("GET", `/api/audit?${queryOf(place)}`, undefined, token);
    const parsed = AuditExport.safeParse(answer.json);
    return answer.status === 200 && parsed.success ? parsed.data.events : undefined;
  },
});

export type AuditApi = ReturnType<typeof auditCalls>;
