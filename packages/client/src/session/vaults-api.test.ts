import { describe, expect, it } from "vitest";
import type { Call } from "./api.ts";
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
