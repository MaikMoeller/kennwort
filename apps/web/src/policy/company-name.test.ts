import {
  applyPolicy,
  type PolicyDeps,
  saveCompanyName,
  saveLockTime,
} from "@kennwort/client/policy/policy.ts";
import {
  type AccountUpload,
  bytes,
  encodeBytes,
  isSignedPolicy,
  type Policy,
  signPolicy,
  type UnsignedPolicy,
} from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { stateServer } from "../session/state-server.test-kit.ts";

// #178: the company's name stands signed in its policy, and every device takes it from there
const COMPANY = "wMDAwMDAwMDAwMDAwMDAwA";

const krueger = async (names?: { company: string; owner: string }) => {
  let upload: AccountUpload | undefined;
  let policy: Policy | null = null;
  const made = fakeApi({
    setup: async (_code, _id, u, _root, first) => {
      upload = u;
      policy = first ?? null;
      return { ok: true, value: "token-1" };
    },
  });
  const session = createSession({ api: made, storage: memory(), derive });
  await session.setUp("richtiger-code", PASSPHRASE, names);
  flush();
  const root = session.opened()?.state.rootSecretKey;
  if (!upload || !root) throw new Error("setup");
  const rootPublicKey = ed25519KeyPair(root).publicKey;
  const server = { policy: policy as Policy | null, accepts: true, writes: 0 };
  const state = stateServer(upload);
  const companyId = server.policy?.companyId ?? bytes(16).parse(COMPANY);
  const api: PolicyDeps = {
    ...state.deps,
    company: async () => ({
      id: encodeBytes(companyId),
      rootPublicKey,
      policy: server.policy,
      recoveryPublicKey: null,
    }),
    savePolicy: async (_token, next) => {
      if (server.accepts) server.policy = next;
      return server.accepts;
    },
  };
  const sign = (part: Partial<UnsignedPolicy>) =>
    signPolicy(root, {
      companyId,
      version: 1,
      lockAfterMinutes: 10,
      companyRecovery: { enabled: false },
      ...part,
    });
  const name = () => {
    flush();
    return session.opened()?.state.companyName;
  };
  return { session, api, server, state, sign, name, rootPublicKey };
};

const NAMES = { company: "Fliesen Krüger", owner: "Mia Krüger" };

describe("the company's name on a device", () => {
  it("is signed and sent at the setup, and there at once", async () => {
    const k = await krueger(NAMES);
    expect(k.name()).toBe("Fliesen Krüger");
    expect(k.server.policy).toMatchObject({ version: 1, name: "Fliesen Krüger" });
    expect(k.server.policy && isSignedPolicy(k.rootPublicKey, k.server.policy)).toBe(true);
    expect((await applyPolicy(k.api, k.session)).ok).toBe(true);
    flush();
    expect(k.session.opened()?.state.policy).toBe(1);
  });

  it("comes from the policy, and goes when a newer one carries none", async () => {
    const k = await krueger();
    expect(k.name()).toBeUndefined();
    k.server.policy = k.sign({ version: 2, name: "Krüger Bäder" });
    await applyPolicy(k.api, k.session);
    expect(k.name()).toBe("Krüger Bäder");
    k.server.policy = k.sign({ version: 3 });
    await applyPolicy(k.api, k.session);
    expect(k.name()).toBeUndefined();
  });

  it("comes back at the same version when an older app wrote the state without it", async () => {
    const k = await krueger();
    k.server.policy = k.sign({ version: 2, name: "Krüger Bäder" });
    await applyPolicy(k.api, k.session);
    await k.session.updateState(k.api, ({ companyName: _, ...rest }) => rest);
    expect(k.name()).toBeUndefined();
    await applyPolicy(k.api, k.session);
    expect(k.name()).toBe("Krüger Bäder");
    const writes = k.state.current().stateCounter;
    await applyPolicy(k.api, k.session);
    expect(k.state.current().stateCounter).toBe(writes);
  });

  it("does not come from a policy whose name was swapped", async () => {
    const k = await krueger(NAMES);
    await applyPolicy(k.api, k.session);
    k.server.policy = { ...k.sign({ version: 2, name: "Fliesen Krüger" }), name: "Fremd GmbH" };
    expect((await applyPolicy(k.api, k.session)).ok).toBe(false);
    expect(k.name()).toBe("Fliesen Krüger");
  });
});

describe("saveCompanyName", () => {
  it("signs the next version with the cleaned name and keeps the rest", async () => {
    const k = await krueger(NAMES);
    expect(await saveLockTime(k.api, k.session, 5)).toBe(true);
    expect(k.server.policy).toMatchObject({ version: 2, name: "Fliesen Krüger" });
    flush();
    expect(await saveCompanyName(k.api, k.session, "  Krüger Bäder ")).toEqual({ ok: true });
    expect(k.server.policy).toMatchObject({
      version: 3,
      lockAfterMinutes: 5,
      name: "Krüger Bäder",
    });
    expect(k.name()).toBe("Krüger Bäder");
  });

  it("says what is wrong and changes nothing", async () => {
    const k = await krueger(NAMES);
    for (const typed of ["", "Krüger\u202eBäder"])
      expect(await saveCompanyName(k.api, k.session, typed)).toEqual({
        ok: false,
        error: "bad-name",
      });
    k.server.accepts = false;
    expect(await saveCompanyName(k.api, k.session, "Krüger Bäder")).toEqual({
      ok: false,
      error: "failed",
    });
    expect(k.name()).toBe("Fliesen Krüger");
  });
});
