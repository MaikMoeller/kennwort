import { beforeEach, describe, expect, it, vi } from "vitest";

// Issue #339: unlocking checked the root's signature on the same few certificates again for every
// entry of every vault's log. Once per load is enough, as long as an answer never counts for
// another root, another certificate or another load.
const count = vi.hoisted(() => ({ certificates: 0 }));
vi.mock("@kennwort/crypto", async (original) => {
  const real = await original<typeof import("@kennwort/crypto")>();
  return {
    ...real,
    verify: (...args: Parameters<typeof real.verify>) => {
      if (args[2] === "certificate") count.certificates += 1;
      return real.verify(...args);
    },
  };
});

const { ed25519KeyPair, keyCommitment, xwingKeyPair } = await import("@kennwort/crypto");
const { certificateFingerprint, certify, isCertifiedIn } = await import("./certificate.ts");
const { entryHash, GENESIS_HASH, signEntry } = await import("./log-entry.ts");
const { idKey, verifyLog } = await import("./verify-log.ts");
type LogEntry = import("./log-entry.ts").LogEntry;

const id = (byte: number) => new Uint8Array(16).fill(byte);
const root = ed25519KeyPair(new Uint8Array(32).fill(0x01));
const otherRoot = ed25519KeyPair(new Uint8Array(32).fill(0x02));
const person = (byte: number) => ({
  id: id(byte),
  ed: ed25519KeyPair(new Uint8Array(32).fill(byte)),
  xwing: xwingKeyPair(new Uint8Array(32).fill(byte)),
});
type Person = ReturnType<typeof person>;
const certificateOf = (p: Person, name?: string) =>
  certify(root.secretKey, {
    accountId: p.id,
    xwingPublicKey: p.xwing.publicKey,
    edPublicKey: p.ed.publicKey,
    companyId: id(0xc0),
    role: "member",
    issuedAt: 1_800_000_000,
    ...(name === undefined ? {} : { name }),
  });
const jonas = person(0x10);
const team = [jonas, ...Array.from({ length: 9 }, (_, i) => person(0x20 + i))];

beforeEach(() => {
  count.certificates = 0;
});

describe("isCertifiedIn", () => {
  it("checks a certificate's signature once per load, and again in the next load", () => {
    const certificate = certificateOf(jonas);
    const load = {};
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(true);
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(true);
    expect(count.certificates).toBe(1);
    expect(isCertifiedIn({}, root.publicKey, certificate)).toBe(true);
    expect(count.certificates).toBe(2);
  });

  it("remembers a refusal as a refusal, also once the account's real certificate was accepted", () => {
    const load = {};
    const certificate = certificateOf(jonas);
    const forged = { ...certificate, signature: certificate.signature.map((b) => b ^ 1) };
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(true);
    expect(isCertifiedIn(load, root.publicKey, forged)).toBe(false);
    expect(isCertifiedIn(load, root.publicKey, forged)).toBe(false);
    expect(count.certificates).toBe(2);
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(true);
  });

  it("gives an answer only for the root it was asked about", () => {
    const load = {};
    const certificate = certificateOf(jonas);
    expect(isCertifiedIn(load, otherRoot.publicKey, certificate)).toBe(false);
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(true);
    expect(isCertifiedIn(load, otherRoot.publicKey, certificate)).toBe(false);
  });

  it.each<[string, (c: ReturnType<typeof certificateOf>) => void]>([
    ["account", (c) => c.accountId.fill(0x99)],
    ["X-Wing key", (c) => c.xwingPublicKey.fill(0x99, 0, 1)],
    ["Ed25519 key", (c) => c.edPublicKey.set(person(0x99).ed.publicKey)],
    ["company", (c) => c.companyId.fill(0x99)],
    ["role", (c) => Object.assign(c, { role: "owner" })],
    ["date", (c) => Object.assign(c, { issuedAt: 1_800_000_001 })],
    ["name", (c) => Object.assign(c, { name: "Max Müller" })],
    ["name, now missing", (c) => Object.assign(c, { name: undefined })],
    // The signature covers the NFC form, so the form must count as another certificate
    ["name's form", (c) => Object.assign(c, { name: "Jürgen Weber".normalize("NFD") })],
    ["signature", (c) => c.signature.fill(0x99, 10, 11)],
  ])("refuses an accepted certificate whose %s changed in place", (_what, change) => {
    const load = {};
    const certificate = structuredClone(certificateOf(jonas, "Jürgen Weber"));
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(true);
    change(certificate);
    expect(isCertifiedIn(load, root.publicKey, certificate)).toBe(false);
  });
});

describe("verifyLog", () => {
  const vaultOf = (byte: number) => {
    const vaultId = id(byte);
    const vkCommitment = keyCommitment(new Uint8Array(32).fill(1), "vault-key", vaultId, 0);
    const entries = team.reduce<LogEntry[]>((all, p, seq) => {
      const prev = all.at(-1);
      const entry = signEntry(jonas.ed.secretKey, {
        vaultId,
        seq,
        prevHash: prev ? entryHash(prev) : GENESIS_HASH,
        epoch: 0,
        action: seq === 0 ? "create" : "add",
        accountId: p.id,
        fingerprint: certificateFingerprint(certificateOf(p)),
        role: "manage",
        validUntil: 0,
        vkCommitment,
        time: 1_800_000_000 + seq,
        signerId: jonas.id,
        lastSeen: prev ? entryHash(prev) : new Uint8Array(),
      });
      all.push(entry);
      return all;
    }, []);
    return { vaultId, entries };
  };
  const trust = () => ({
    rootPublicKey: root.publicKey,
    certificates: new Map(team.map((p) => [idKey(p.id), certificateOf(p)])),
    now: 1_800_000_100,
  });

  it("checks each certificate once for all vaults of a load", () => {
    const load = trust();
    for (const { vaultId, entries } of [vaultOf(0xb0), vaultOf(0xb1), vaultOf(0xb2)])
      expect(verifyLog(vaultId, entries, load).ok).toBe(true);
    expect(count.certificates).toBe(team.length);
  });

  it("refuses the next log once the load's root or a certificate is another one", () => {
    const { vaultId, entries } = vaultOf(0xb0);
    const load = trust();
    expect(verifyLog(vaultId, entries, load).ok).toBe(true);
    const own = load.certificates.get(idKey(jonas.id)) as ReturnType<typeof certificateOf>;
    load.certificates.set(idKey(jonas.id), { ...own, signature: own.signature.map((b) => b ^ 1) });
    expect(verifyLog(vaultId, entries, load)).toEqual({ ok: false, error: "uncertified-signer" });
    load.certificates.set(idKey(jonas.id), own);
    expect(verifyLog(vaultId, entries, load).ok).toBe(true);
    load.rootPublicKey = otherRoot.publicKey;
    expect(verifyLog(vaultId, entries, load)).toEqual({ ok: false, error: "uncertified-signer" });
  });
});
