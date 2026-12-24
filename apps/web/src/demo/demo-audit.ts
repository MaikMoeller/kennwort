/**
 * The demo's audit log (#184, P-20): the stand-in chains what happens in this tab like the real
 * server (apps/server/src/audit/store.ts), so the page „Protokoll“ checks a real chain.
 */
import { AUDIT_GENESIS, type AuditEvent, chainAudit, toWire } from "@kennwort/core";
import type { Handler } from "./demo-routes.ts";
import type { DemoStore } from "./demo-store.ts";

export const recordDemo = (
  store: DemoStore,
  event: Pick<AuditEvent, "actor" | "action" | "subject">,
) => {
  const last = store.audit.at(-1);
  store.audit.push(
    chainAudit(last?.hash ?? AUDIT_GENESIS, {
      ...event,
      companyId: store.company?.id ?? "",
      seq: store.audit.length,
      time: Date.now(),
      signature: new Uint8Array(),
    }),
  );
};

/** A page backwards, as the page asks for it; the demo's people are the owner and members */
export const auditPage: Handler = ({ store, caller, query }) => {
  if (!caller || store.accounts.get(caller)?.role === "member")
    return { status: 403, json: { error: "forbidden" } };
  const before = query.get("before");
  const end = before === null || before === "end" ? store.audit.length : Number(before);
  const events = store.audit.slice(Math.max(0, end - 500), end);
  return {
    status: 200,
    json: { companyId: store.company?.id, events: events.map((e) => toWire(e)) },
  };
};
