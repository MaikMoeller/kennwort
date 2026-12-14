import { bundleFingerprint, ed25519KeyPair, xwingKeyPair } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { certificateFingerprint, certify, isCertified, type Unsigned } from "./certificate.ts";

const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const anna = {
  ed: ed25519KeyPair(new Uint8Array(32).fill(2)),
  xwing: xwingKeyPair(new Uint8Array(32).fill(2)),
};
const unsigned: Unsigned = {
  accountId: new Uint8Array(16).fill(0xa0),
  xwingPublicKey: anna.xwing.publicKey,
  edPublicKey: anna.ed.publicKey,
  companyId: new Uint8Array(16).fill(0xc0),
  role: "admin",
  issuedAt: 1_800_000_000,
};
const certificate = certify(root.secretKey, unsigned);
const named = certify(root.secretKey, { ...unsigned, name: "Anna Weber" });

describe("certificates (F-06)", () => {
  it("are certified by the root that signed them", () => {
    expect(isCertified(root.publicKey, certificate)).toBe(true);
    expect(isCertified(ed25519KeyPair().publicKey, certificate)).toBe(false);
  });

  it.each([
    ["account", { accountId: new Uint8Array(16) }],
    ["X-Wing key", { xwingPublicKey: xwingKeyPair().publicKey }],
    ["Ed25519 key", { edPublicKey: ed25519KeyPair().publicKey }],
    ["company", { companyId: new Uint8Array(16) }],
    ["role", { role: "owner" as const }],
    ["date", { issuedAt: 1_800_000_001 }],
  ])("fail when the server changes the %s", (_name, change) => {
    expect(isCertified(root.publicKey, { ...certificate, ...change })).toBe(false);
    expect(isCertified(root.publicKey, { ...named, ...change })).toBe(false);
  });

  it("have the fingerprint of the bundle they certify", () => {
    expect(certificateFingerprint(certificate)).toEqual(
      bundleFingerprint(anna.xwing.publicKey, anna.ed.publicKey),
    );
  });
});

// #190: v2 signs the member's name with the bundle, so the server cannot give it to another key
describe("certificates with a name (F-06 v2)", () => {
  it("are certified by the root that signed them, with the name they carry", () => {
    expect(named.name).toBe("Anna Weber");
    expect(isCertified(root.publicKey, named)).toBe(true);
    expect(isCertified(ed25519KeyPair().publicKey, named)).toBe(false);
  });

  it("fail when the server changes, adds or drops the name", () => {
    expect(isCertified(root.publicKey, { ...named, name: "Max Weber" })).toBe(false);
    expect(isCertified(root.publicKey, { ...certificate, name: "Anna Weber" })).toBe(false);
    const { name: _, ...dropped } = named;
    expect(isCertified(root.publicKey, dropped)).toBe(false);
  });

  it("take a v1 signature for no v2 certificate and the other way round", () => {
    expect(isCertified(root.publicKey, { ...named, signature: certificate.signature })).toBe(false);
    expect(isCertified(root.publicKey, { ...certificate, signature: named.signature })).toBe(false);
  });

  it("sign only a clean name: the signer cleans, the certificate does not", () => {
    for (const name of ["", " Anna", "Anna‮", "An​na", "Jörg", "a".repeat(65)])
      expect(() => certify(root.secretKey, { ...unsigned, name })).toThrow("bad-name");
  });

  it("fail for a name that is not in its one clean form, though the signed bytes are the same", () => {
    // enc() writes strings in NFC, so the decomposed name has the same signature: refused anyway
    const composed = certify(root.secretKey, { ...unsigned, name: "Jörg" });
    expect(isCertified(root.publicKey, composed)).toBe(true);
    expect(isCertified(root.publicKey, { ...composed, name: "Jörg" })).toBe(false);
  });
});
