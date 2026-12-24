import { encodeBytes, type Policy, signPolicy, standardPolicy } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { createRoot, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { createEntryLoad } from "./load-entries.ts";
import { popupSetup } from "./popup.test-kit.ts";

// #178: the popup reads the company policy that signs a name (F-07 v2) and takes its lock time
vi.mock("@kennwort/client/vaults/vaults.ts", () => ({
  loadVaults: async () => ({ ok: false, error: "unreachable" }),
}));

const COMPANY = new Uint8Array(16).fill(3);

const openedWith = async (change: (policy: Policy) => Policy = (policy) => policy) => {
  const { account, input, server } = popupSetup();
  await account.connect(input);
  flush();
  const root = account.opened()?.state.rootSecretKey;
  if (!root) throw new Error("no root");
  const signed = signPolicy(root, {
    ...standardPolicy(COMPANY),
    version: 2,
    lockAfterMinutes: 4,
    name: "Fliesen Krüger",
  });
  Object.assign(server.api, {
    syncFetch: fetch,
    company: async () => ({
      id: encodeBytes(COMPANY),
      rootPublicKey: ed25519KeyPair(root).publicKey,
      policy: change(signed),
      recoveryPublicKey: null,
    }),
  });
  await createRoot(() => createEntryLoad(account, { policy: true })).start();
  flush();
  return account;
};

describe("a company policy with a name in the popup", () => {
  it("counts: its lock time applies, and version and name are remembered", async () => {
    const account = await openedWith();
    expect(account.lockMinutes()).toBe(4);
    expect(account.opened()?.state).toMatchObject({ policy: 2, companyName: "Fliesen Krüger" });
  });

  it("changes nothing when the server swapped or dropped the name", async () => {
    for (const change of [
      (policy: Policy) => ({ ...policy, name: "Fremd GmbH" }),
      ({ name: _, ...policy }: Policy) => policy,
    ]) {
      const account = await openedWith(change);
      expect(account.lockMinutes()).toBe(10);
      expect(account.opened()?.state.policy).toBe(0);
    }
  });
});
