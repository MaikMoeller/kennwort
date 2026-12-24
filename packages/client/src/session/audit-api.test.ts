import { AUDIT_GENESIS, chainAudit, toWire } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import type { Call } from "./api.ts";
import { auditCalls } from "./audit-api.ts";

// #184: the pages of the audit log the app asks for, against a recorded server
const event = chainAudit(AUDIT_GENESIS, {
  companyId: "weber",
  seq: 0,
  time: 1,
  actor: "jonas",
  action: "signed-in",
  subject: "session",
  signature: new Uint8Array(),
});
const page = { companyId: "weber", events: [toWire(event)], previous: null };

const recorder = (answer: { status: number; json: unknown }) => {
  const calls: unknown[][] = [];
  const call: Call = async (...args) => {
    calls.push(args);
    return answer;
  };
  return { calls, api: auditCalls(call) };
};

describe("auditCalls", () => {
  it("asks for the newest page, the one before a number and the one from a number on", async () => {
    const { calls, api } = recorder({ status: 200, json: page });
    expect(await api.auditPage("token", { before: "end" })).toEqual([event]);
    await api.auditPage("token", { before: 500 });
    await api.auditPage("token", { from: 1200 });
    expect(calls.map(([method, path, , token]) => [method, path, token])).toEqual([
      ["GET", "/api/audit?before=end", "token"],
      ["GET", "/api/audit?before=500", "token"],
      ["GET", "/api/audit?from=1200", "token"],
    ]);
  });

  it("gives nothing for a refusal or an answer it cannot read", async () => {
    const refused = recorder({ status: 403, json: page });
    expect(await refused.api.auditPage("token", { before: "end" })).toBeUndefined();
    const broken = recorder({ status: 200, json: { ...page, events: [{ seq: 0 }] } });
    expect(await broken.api.auditPage("token", { before: "end" })).toBeUndefined();
  });
});
