import { applyPolicy, type PolicyDeps, saveLockTime } from "@kennwort/client/policy/policy.ts";
import { type AccountUpload, encodeBytes, type Policy } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";

// The owner's device signed version 1 itself, so it knows that version (P-07)
const withheld = async () => {
  const sent: { upload?: AccountUpload; policy?: Policy | undefined } = {};
  const session = createSession({
    api: fakeApi({
      setup: async (_c, _i, u, _r, first) => {
        sent.upload = u;
        sent.policy = first;
        return { ok: true, value: "token-1" };
      },
    }),
    storage: memory(),
    derive,
  });
  await session.setUp("richtiger-code", PASSPHRASE, { company: "Fliesen Krüger", owner: "Mia" });
  flush();
  const root = session.opened()?.state.rootSecretKey;
  if (!sent.upload || !sent.policy || !root) throw new Error("setup");
  const first = sent.policy;
  const saved: Policy[] = [];
  const api: PolicyDeps = {
    ...stateServer(sent.upload).deps,
    // The server took the signed policy and says there is none
    company: async () => ({
      id: encodeBytes(first.companyId),
      rootPublicKey: ed25519KeyPair(root).publicKey,
      policy: saved.at(-1) ?? null,
      recoveryPublicKey: null,
    }),
    savePolicy: async (_t, next) => {
      saved.push(next);
      return true;
    },
  };
  return { session, api, saved, first };
};

describe("a server that withholds the first policy from the owner who signed it", () => {
  it("is noticed", async () => {
    const w = await withheld();
    expect((await applyPolicy(w.api, w.session)).ok).toBe(false);
  });

  it("does not get a second version 1, without the name, out of the owner's next change", async () => {
    const w = await withheld();
    await saveLockTime(w.api, w.session, 5);
    flush();
    const again = w.saved.filter((p) => p.version === w.first.version && p.name !== w.first.name);
    expect(again).toEqual([]);
    expect(w.session.opened()?.state.companyName).toBe("Fliesen Krüger");
  });
});
