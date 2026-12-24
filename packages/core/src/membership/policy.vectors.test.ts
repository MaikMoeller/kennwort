import { ed25519KeyPair } from "@kennwort/crypto";
import vectors from "@kennwort/crypto/vectors/policy-v2.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { isSignedPolicy, policyMessage, signPolicy, type UnsignedPolicy } from "./policy.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));

// F-07 v2, computed with libsodium (packages/crypto/vectors/generate-policy.ts)
describe.each(vectors.policies)("F-07 v2 policy vector: $what", (vector) => {
  const root = ed25519KeyPair(fromHex(vector.rootSeed));
  const unsigned: UnsignedPolicy = {
    companyId: fromHex(vector.companyId),
    version: vector.version,
    lockAfterMinutes: vector.lockAfterMinutes,
    companyRecovery: vector.recoveryFingerprint
      ? { enabled: true, fingerprint: fromHex(vector.recoveryFingerprint) }
      : { enabled: false },
    name: vector.name,
  };
  const signature = fromHex(vector.signature);

  it("has the name in NFC as the bytes the vector names", () => {
    expect(hex(new TextEncoder().encode(vector.name.normalize("NFC")))).toBe(vector.nameUtf8);
    expect(hex(root.publicKey)).toBe(vector.rootPublicKey);
  });

  it("encodes the policy to the same bytes", () => {
    expect(hex(policyMessage(unsigned))).toBe(vector.message);
  });

  it("signs to the same signature, which verifies", () => {
    expect(hex(signPolicy(root.secretKey, unsigned).signature)).toBe(vector.signature);
    expect(isSignedPolicy(root.publicKey, { ...unsigned, signature })).toBe(true);
  });

  it("does not verify without the name or with another one", () => {
    const { name: _, ...v1 } = unsigned;
    expect(isSignedPolicy(root.publicKey, { ...v1, signature })).toBe(false);
    expect(isSignedPolicy(root.publicKey, { ...unsigned, name: "Krause", signature })).toBe(false);
  });
});
