import { ed25519KeyPair, encode, sign } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import {
  checkPolicy,
  isSignedPolicy,
  type Policy,
  PolicyWire,
  policyMessage,
  policyToWire,
  signPolicy,
  type UnsignedPolicy,
} from "./policy.ts";
import { recoveryPolicy } from "./recovery-key.ts";
import { rotateRoot } from "./root-rotation.ts";

// #178 (F-07 v2): the company's name, signed in the policy; a policy without one stays v1
const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const companyId = new Uint8Array(16).fill(0xc0);
const unnamed: UnsignedPolicy = {
  companyId,
  version: 3,
  lockAfterMinutes: 15,
  companyRecovery: { enabled: false },
};
const named: UnsignedPolicy = { ...unnamed, name: "Weber Haustechnik" };

describe("the company's name in the policy", () => {
  it("leaves the bytes of a policy without a name as v1 signed them", () => {
    expect(policyMessage(unnamed)).toEqual(
      encode("kennwort/policy/v1", companyId, 3, 15, 0, new Uint8Array()),
    );
    expect(policyMessage({ ...unnamed, name: undefined })).toEqual(policyMessage(unnamed));
  });

  it("is signed: another name, none, or one put into a v1 policy fails", () => {
    const signed = signPolicy(root.secretKey, named);
    expect(isSignedPolicy(root.publicKey, signed)).toBe(true);
    expect(isSignedPolicy(root.publicKey, { ...signed, name: "Krause Elektro" })).toBe(false);
    expect(isSignedPolicy(root.publicKey, { ...signed, name: undefined })).toBe(false);
    const v1 = signPolicy(root.secretKey, unnamed);
    expect(isSignedPolicy(root.publicKey, { ...v1, name: "Weber Haustechnik" })).toBe(false);
  });

  it("is signed only in its one clean form", () => {
    for (const name of [
      "",
      " Weber",
      "Weber  Haustechnik",
      "Mu\u0308ller",
      "Weber\u202e",
      "a".repeat(65),
    ])
      expect(() => signPolicy(root.secretKey, { ...unnamed, name })).toThrow("bad-name");
  });

  it("does not count in another form, even under a signature that covers it", () => {
    // enc() writes NFC, so the decomposed name has the same bytes and the same signature
    const signed = signPolicy(root.secretKey, { ...unnamed, name: "Müller" });
    expect(isSignedPolicy(root.publicKey, { ...signed, name: "Mu\u0308ller" })).toBe(false);
    const hidden = { ...unnamed, name: "Weber\u202e" };
    const signature = sign(root.secretKey, "policy", policyMessage(hidden));
    expect(isSignedPolicy(root.publicKey, { ...hidden, signature })).toBe(false);
  });

  it("goes over the wire and out of the check, and an unnamed policy names none", () => {
    const signed = signPolicy(root.secretKey, named);
    const read = PolicyWire.parse(JSON.parse(JSON.stringify(policyToWire(signed))));
    expect(read).toEqual(signed);
    expect(checkPolicy(root.publicKey, companyId, 3, read)).toEqual({ ok: true, value: named });
    expect(Object.keys(policyToWire(signPolicy(root.secretKey, unnamed)))).not.toContain("name");
  });

  it("refuses a name from the wire that is empty or too long", () => {
    const wire = policyToWire(signPolicy(root.secretKey, named));
    expect(PolicyWire.safeParse({ ...wire, name: "" }).success).toBe(false);
    expect(PolicyWire.safeParse({ ...wire, name: "a".repeat(64) }).success).toBe(true);
    expect(PolicyWire.safeParse({ ...wire, name: "a".repeat(65) }).success).toBe(false);
  });
});

describe("every other change of the policy", () => {
  const nameOf = (policy: Policy) => policy.name;

  it("carries the name: company recovery on and off", () => {
    const on = recoveryPolicy(root.secretKey, named, new Uint8Array(32).fill(9));
    expect(nameOf(on)).toBe("Weber Haustechnik");
    expect(nameOf(recoveryPolicy(root.secretKey, on, undefined))).toBe("Weber Haustechnik");
  });

  it("carries the name under a new root", () => {
    const next = ed25519KeyPair(new Uint8Array(32).fill(2));
    const { policy } = rotateRoot({
      rootSecretKey: root.secretKey,
      companyId,
      views: [],
      policy: named,
      now: 1_800_000_000,
      seen: {},
      newRootSecretKey: next.secretKey,
    });
    expect(nameOf(policy)).toBe("Weber Haustechnik");
    expect(isSignedPolicy(next.publicKey, policy)).toBe(true);
  });
});
