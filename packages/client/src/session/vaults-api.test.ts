import type { LogEntry, Share } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import type { Call } from "./api.ts";
import { shareCalls } from "./shares-api.ts";
import { vaultCalls } from "./vaults-api.ts";

// #181: the server refuses a new vault at its limits; the app tells that from other failures
const creating = (answer: { status: number; json: unknown }) => {
  const call: Call = async () => answer;
  return vaultCalls(call).newVault("token", new Uint8Array(16));
};

describe("vaultCalls.newVault", () => {
  it.each([
    [201, { id: "x" }, "ok"],
    [409, { error: "taken" }, "taken"],
    [403, { error: "limit", limit: "vaults" }, "limit"],
    [403, { error: "limit", limit: "account-vaults" }, "limit"],
    [403, { error: "forbidden" }, "failed"],
    [403, undefined, "failed"],
    [500, { error: "limit" }, "failed"],
    [0, undefined, "failed"],
  ])("reads status %i with %j as %s", async (status, json, outcome) => {
    expect(await creating({ status, json })).toBe(outcome as "ok");
  });
});

// Someone who left the company while a manager added them, or an editor shared an entry with them
describe("adding or sharing with someone who left", () => {
  const id = new Uint8Array(16);
  const entry = { vaultId: id } as LogEntry;
  const share = { vaultId: id, entryId: id } as Share;

  it.each([
    [400, { error: "left" }, "left", "left"],
    [400, { error: "invalid" }, "refused", "failed"],
    [409, { error: "stale" }, "stale", "failed"],
    [0, undefined, "unreachable", "failed"],
  ])("reads status %i with %j", async (status, json, appended, shared) => {
    const call: Call = async () => ({ status, json });
    expect(await vaultCalls(call).appendLog("token", entry)).toBe(appended as "left");
    expect(await shareCalls(call).putShare("token", share)).toBe(shared as "left");
  });
});
