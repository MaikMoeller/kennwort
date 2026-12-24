import { ed25519KeyPair, rootFingerprint } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { isCertified } from "../membership/certificate.ts";
import { checkPolicy } from "../membership/policy.ts";
import { createCompany } from "./create.ts";
import { type AccountState, emptyState, mergeStates, openState, sealState } from "./state.ts";

// #178: a new company signs its own name and its first owner's; the account state keeps the first
const derive = () => ({ unlock: new Uint8Array(32).fill(3), login: new Uint8Array(32).fill(4) });
const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const state = (own: Partial<AccountState>): AccountState => ({
  ...emptyState(rootFingerprint(root.publicKey)),
  ...own,
});

describe("createCompany with names", () => {
  const made = createCompany(
    "Heizung-Wasser-Licht",
    { derive },
    { company: "Weber Haustechnik", owner: "Jonas Weber" },
  );

  it("signs the owner's name into the certificate", () => {
    expect(made.certificate.name).toBe("Jonas Weber");
    expect(isCertified(made.rootPublicKey, made.certificate)).toBe(true);
  });

  it("signs the company's name into the first policy, the standard one otherwise", () => {
    expect(checkPolicy(made.rootPublicKey, made.companyId, 0, made.policy ?? null)).toEqual({
      ok: true,
      value: {
        companyId: made.companyId,
        version: 1,
        lockAfterMinutes: 10,
        companyRecovery: { enabled: false },
        name: "Weber Haustechnik",
      },
    });
  });

  it("keeps the company's name in the owner's sealed state", () => {
    const { owner } = made;
    expect(owner.state.companyName).toBe("Weber Haustechnik");
    // Its device signed version 1, so no server can say there is none (P-07)
    expect(owner.state.policy).toBe(1);
    const opened = openState(owner.accountKey, owner.accountId, 0, owner.upload.state);
    expect(opened.ok && opened.value.companyName).toBe("Weber Haustechnik");
  });

  it("signs no name and no policy without names", () => {
    const plain = createCompany("Heizung-Wasser-Licht", { derive });
    expect(plain.certificate.name).toBeUndefined();
    expect(plain.policy).toBeUndefined();
    expect(plain.owner.state.policy).toBe(0);
    expect("companyName" in plain.owner.state).toBe(false);
    expect("name" in plain.certificate).toBe(false);
  });
});

describe("the company's name in the account state", () => {
  const name = (mine: Partial<AccountState>, theirs: Partial<AccountState>) => {
    const merged = mergeStates(state(mine), state(theirs));
    return merged.ok ? merged.value : undefined;
  };

  it("comes from the side that saw the newer policy, also when that one names none", () => {
    const old = { policy: 1, companyName: "Weber" };
    const next = { policy: 2, companyName: "Weber Haustechnik" };
    expect(name(old, next)?.companyName).toBe("Weber Haustechnik");
    expect(name(next, old)?.companyName).toBe("Weber Haustechnik");
    expect(name(old, { policy: 2 })?.companyName).toBeUndefined();
    expect("companyName" in (name(old, { policy: 2 }) ?? {})).toBe(false);
  });

  it("comes from the side that has one when both saw the same policy", () => {
    const seen = { policy: 1, companyName: "Weber" };
    expect(name(seen, { policy: 1 })?.companyName).toBe("Weber");
    expect(name({ policy: 1 }, seen)?.companyName).toBe("Weber");
    expect(name(seen, { policy: 1, companyName: "Krause" })?.companyName).toBe("Weber");
  });

  it("is sealed with the state, and an older state without one still opens", () => {
    const key = new Uint8Array(32).fill(7);
    const id = new Uint8Array(16).fill(8);
    const open = (own: Partial<AccountState>) =>
      openState(key, id, 0, sealState(key, id, 0, state(own)));
    const named = open({ companyName: "Weber" });
    expect(named.ok && named.value.companyName).toBe("Weber");
    const unnamed = open({});
    expect(unnamed.ok && unnamed.value.companyName).toBeUndefined();
  });
});
