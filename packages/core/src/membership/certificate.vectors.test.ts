import { ed25519KeyPair } from "@kennwort/crypto";
import vectors from "@kennwort/crypto/vectors/certificate-v2.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { type CompanyRole, certificateMessage, certify, isCertified } from "./certificate.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const fromHex = (text: string) => Uint8Array.from(Buffer.from(text, "hex"));

// F-06 v2, computed with libsodium (packages/crypto/vectors/generate-certificate.ts)
describe.each(vectors.certificates)("F-06 v2 certificate vector: $what", (vector) => {
  const root = ed25519KeyPair(fromHex(vector.rootSeed));
  const unsigned = {
    accountId: fromHex(vector.accountId),
    xwingPublicKey: fromHex(vector.xwingPublicKey),
    edPublicKey: fromHex(vector.edPublicKey),
    companyId: fromHex(vector.companyId),
    role: vector.role as CompanyRole,
    issuedAt: vector.issuedAt,
    name: vector.name,
  };

  it("has the name in NFC as the bytes the vector names", () => {
    expect(hex(new TextEncoder().encode(vector.name.normalize("NFC")))).toBe(vector.nameUtf8);
    expect(hex(root.publicKey)).toBe(vector.rootPublicKey);
  });

  it("encodes the certificate to the same bytes", () => {
    expect(hex(certificateMessage(unsigned))).toBe(vector.message);
  });

  it("signs to the same signature, which verifies", () => {
    const certificate = certify(root.secretKey, unsigned);
    expect(hex(certificate.signature)).toBe(vector.signature);
    expect(isCertified(root.publicKey, { ...unsigned, signature: fromHex(vector.signature) })).toBe(
      true,
    );
  });

  it("does not verify without the name: no v1 certificate comes out of a v2 signature", () => {
    const { name: _, ...v1 } = unsigned;
    expect(isCertified(root.publicKey, { ...v1, signature: fromHex(vector.signature) })).toBe(
      false,
    );
  });
});
