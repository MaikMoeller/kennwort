import {
  certify,
  createAccount,
  depositFor,
  emptyState,
  encodeBytes,
  grantRecoveryKey,
  type MemberView,
  newCompanyRecoveryKey,
  type RecoveryBundle,
  recoveryPolicy,
  type Stored,
  sealRecoveryPackage,
  standardPolicy,
} from "@kennwort/core";
import {
  depositAccountKey,
  deviceCode,
  deviceEntryCode,
  deviceFingerprint,
  digest,
  ed25519KeyPair,
  passphraseKeysWith,
  randomBytes,
  rootFingerprint,
  xwingKeyPair,
} from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import type { NewDevicePairing } from "../pairing/pairing.ts";
import { type ApproveDeps, approveMember, confirmRecovery } from "./approve.ts";
import { finishRecovery, pollRecovery } from "./recover-device.ts";

// K-307 part c: Jonas recovers Anna's access for her new device; the lying server is refused
const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
const root = ed25519KeyPair(new Uint8Array(32).fill(1));
const pinned = rootFingerprint(root.publicKey);
const weber = new Uint8Array(16).fill(0xc0);
const account = (passphrase: string) =>
  createAccount(passphrase, emptyState(pinned), { derive: quick });
const jonas = account("Jonas Kessel Rohr");
const anna = account("Anna Heizung Bad");
const cert = (a: ReturnType<typeof account>, role: "owner" | "member") =>
  certify(root.secretKey, {
    accountId: a.accountId,
    xwingPublicKey: a.keyBlock.xwing.publicKey,
    edPublicKey: a.keyBlock.ed.publicKey,
    companyId: weber,
    role,
    issuedAt: 1,
  });
const jonasCert = cert(jonas, "owner");
const annaCert = cert(anna, "member");
const key = newCompanyRecoveryKey();
const policy = recoveryPolicy(root.secretKey, standardPolicy(weber), key.fingerprint);
const deposited = depositFor(policy, key.publicKey, undefined, anna);
if (deposited.kind !== "deposit") throw new Error("Anna deposits");
const storedOf = (a: ReturnType<typeof account>): Stored => ({
  accountId: a.accountId,
  accountSalt: a.upload.accountSalt,
  keyBlock: a.upload.keyBlock,
  state: a.upload.state,
  stateCounter: 0,
  unlock: a.upload.unlock,
});
const bundle: RecoveryBundle = {
  deposit: deposited.deposit,
  keyBlock: anna.upload.keyBlock,
  state: anna.upload.state,
  stateCounter: 0,
};
const annaView: MemberView = {
  accountId: anna.accountId,
  name: "Anna",
  role: "member",
  status: "certified",
  certificate: annaCert,
};
const jonasOpened = {
  accountKey: jonas.accountKey,
  keyBlock: jonas.keyBlock,
  state: { ...jonas.state, policy: 0 },
  accountId: jonas.accountId,
  token: "token-jonas",
};

/** Anna's new device: a one-time key and the pairing secret of its QR code */
const SERVER = "https://kennwort.example";
const device = (server = SERVER) => {
  const keys = xwingKeyPair();
  const secret = randomBytes(32);
  const link = { id: "p1", fingerprint: deviceFingerprint(keys.publicKey), secret, server };
  const pairing: NewDevicePairing = { keys, id: "p1", pollToken: "poll", link };
  return { keys, link, pairing };
};

/** Jonas read the entry code off Anna's device and typed it, with his own passphrase */
const typed = (d: ReturnType<typeof device>) => ({
  code: deviceEntryCode(d.keys.publicKey, d.link.secret, SERVER, "p1"),
  passphrase: "Jonas Kessel Rohr",
  secretKey: jonas.secretKey,
  // Weber Haustechnik is his home: the account on screen is the one he unlocks
  home: jonasOpened,
  derive: quick,
});

/** The server as Jonas's client sees it; each lie replaces one answer */
const server = (d: ReturnType<typeof device>, lies: Partial<ApproveDeps> = {}) => {
  const answered: Uint8Array[] = [];
  const log: string[] = [];
  const api: ApproveDeps = {
    server: SERVER,
    pairingKey: async () => d.keys.publicKey,
    keys: async () => storedOf(jonas),
    confirmPairing: async () => {
      log.push("confirm");
      return true;
    },
    company: async () => ({
      id: encodeBytes(weber),
      rootPublicKey: root.publicKey,
      policy,
      recoveryPublicKey: key.publicKey,
    }),
    recoveryGrant: async () => grantRecoveryKey(key.secretKey, jonasCert),
    memberRecovery: async () => bundle,
    answerRecovery: async (_token, _id, pkg) => {
      answered.push(pkg);
      return true;
    },
    auditAction: async (_token, action) => {
      log.push(action);
      return true;
    },
    ...lies,
  };
  return { api, answered, log };
};

describe("the owner approves (approveMember)", () => {
  it("wraps Anna's AK to her new device, which opens it with its QR secret", async () => {
    const d = device();
    const s = server(d);
    const approved = await approveMember(s.api, jonasOpened, annaView, d.link, typed(d));
    expect(approved).toMatchObject({ ok: true, code: expect.stringMatching(/^\d{6}$/) });
    const pkg = s.answered[0] as Uint8Array;
    const code = deviceCode(d.keys.publicKey, pkg);
    expect(approved).toMatchObject({ code });
    // Before Jonas confirmed, Anna's device hears the code only; the package comes with it
    expect(
      await pollRecovery({ pollPairing: async () => ({ state: "answered", code }) }, d.pairing),
    ).toEqual({ state: "answered", code });
    const polled = await pollRecovery(
      { pollPairing: async () => ({ state: "confirmed", package: pkg, token: "t" }) },
      d.pairing,
    );
    expect(polled.state === "confirmed" && polled.content.accountKey).toEqual(anna.accountKey);
    expect(polled.state === "confirmed" && polled.code).toBe(code);
    expect(await confirmRecovery(s.api, jonasOpened, annaView, d.link)).toBe(true);
    expect(s.log).toEqual(["recovery", "confirm"]);
  });

  it("refuses a device key the server swapped in", async () => {
    const d = device();
    const s = server(d, { pairingKey: async () => xwingKeyPair().publicKey });
    expect(await approveMember(s.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
      ok: false,
      error: "other-key",
    });
  });

  it("refuses a recovery key the server wrapped to Jonas itself", async () => {
    const d = device();
    const servers = newCompanyRecoveryKey();
    const s = server(d, {
      recoveryGrant: async () => grantRecoveryKey(servers.secretKey, jonasCert),
    });
    expect(await approveMember(s.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
      ok: false,
      error: "no-key",
    });
  });

  it("refuses a deposit the server made, or one replayed for an earlier key", async () => {
    const d = device();
    const place = { companyId: weber, accountId: anna.accountId };
    const forged = depositAccountKey(key, randomBytes(32), place, ed25519KeyPair().secretKey);
    const earlier = newCompanyRecoveryKey();
    const old = depositAccountKey(earlier, anna.accountKey, place, anna.keyBlock.ed.secretKey);
    for (const deposit of [forged, old]) {
      const s = server(d, { memberRecovery: async () => ({ ...bundle, deposit }) });
      expect(await approveMember(s.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
        ok: false,
        error: "refused",
      });
      expect(s.answered).toEqual([]);
    }
  });

  it("refuses a member without a certificate, without a deposit, or a pairing gone", async () => {
    const d = device();
    const waiting: MemberView = { ...annaView, status: "waiting" };
    expect(await approveMember(server(d).api, jonasOpened, waiting, d.link, typed(d))).toEqual({
      ok: false,
      error: "refused",
    });
    const none = server(d, { memberRecovery: async () => undefined });
    expect(await approveMember(none.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
      ok: false,
      error: "no-deposit",
    });
    const gone = server(d, { pairingKey: async () => undefined });
    expect(await approveMember(gone.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
      ok: false,
      error: "gone",
    });
  });

  // The foreign server Anna's new device is connected to passes the pairing on to the genuine one
  it("attack: approves no device that is connected to another server (P-04)", async () => {
    const d = device("https://evil.example");
    const s = server(d);
    expect(await approveMember(s.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
      ok: false,
      error: "other-server",
    });
    // Nor one whose link was changed on the way to name this server: its code names its own
    const link = { ...d.link, server: SERVER };
    const shown = deviceEntryCode(d.keys.publicKey, d.link.secret, "https://evil.example", "p1");
    expect(
      await approveMember(s.api, jonasOpened, annaView, link, { ...typed(d), code: shown }),
    ).toEqual({ ok: false, error: "wrong-code" });
    const before = { ...d.link, server: undefined };
    expect(await approveMember(s.api, jonasOpened, annaView, before, typed(d))).toEqual({
      ok: false,
      error: "link-outdated",
    });
    expect(s.answered).toEqual([]);
  });

  // Issue 175: an attacker announces a pairing and sends its link to the owner, who chooses Anna
  // and clicks Connect. Without the code off the device and the owner's own passphrase the
  // recovery key is not even asked for and no AK is wrapped, however the link got into the page.
  it("wraps nothing for a link someone sent without code and passphrase", async () => {
    const eve = device();
    const s = server(eve, {
      recoveryGrant: async () => {
        throw new Error("the recovery key was asked for");
      },
    });
    const mine = { secretKey: jonas.secretKey, home: jonasOpened };
    const approve = (code: string, passphrase: string, more: Partial<typeof mine> = mine) =>
      approveMember(s.api, jonasOpened, annaView, eve.link, {
        code,
        passphrase,
        derive: quick,
        secretKey: more.secretKey,
        home: more.home,
      });
    expect(await approve("", "")).toEqual({ ok: false, error: "wrong-code" });
    const code = deviceEntryCode(eve.keys.publicKey, eve.link.secret, SERVER, "p1");
    // The attacker sent the code along: Jonas's passphrase is still missing
    for (const passphrase of ["", "Anna Heizung Bad"])
      expect(await approve(code, passphrase)).toEqual({ ok: false, error: "wrong-passphrase" });
    // Without this device's Secret Key or the home account the passphrase cannot be checked:
    // nothing either
    for (const missing of [{ home: jonasOpened }, { secretKey: jonas.secretKey }, {}])
      expect(await approve(code, "Jonas Kessel Rohr", missing)).toEqual({
        ok: false,
        error: "unexpected",
      });
    expect(s.answered).toEqual([]);
    expect(s.log).toEqual([]);
  });

  // K-605 (P-27): Jonas owns this company from a further account of his. Its passphrase is one the
  // device made up and he never saw; what he types is the passphrase of his home account, checked
  // with this device's Secret Key against the home's sealed AK.
  it("takes the passphrase of the home account when the company is a further one", async () => {
    const home = account("Heizung Wasser Licht Kupfer");
    const d = device();
    const s = server(d, {
      keys: async (token) => (token === "token-home" ? storedOf(home) : storedOf(jonas)),
    });
    const consent = (passphrase: string) => ({
      code: deviceEntryCode(d.keys.publicKey, d.link.secret, SERVER, "p1"),
      passphrase,
      secretKey: home.secretKey,
      derive: quick,
      home: { accountKey: home.accountKey, token: "token-home" },
    });
    const approve = (passphrase: string) =>
      approveMember(s.api, jonasOpened, annaView, d.link, consent(passphrase));
    // Neither the further account's own passphrase nor a wrong one is the person's consent
    for (const wrong of ["Jonas Kessel Rohr", "Falsche Worte hier drin"])
      expect(await approve(wrong)).toEqual({ ok: false, error: "wrong-passphrase" });
    expect(s.answered).toEqual([]);
    expect(await approve("Heizung Wasser Licht Kupfer")).toMatchObject({ ok: true });
    expect(s.answered).toHaveLength(1);
  });

  it("answers nothing when the owner's own keys cannot be loaded", async () => {
    const d = device();
    const unreachable = server(d, { keys: async () => undefined });
    expect(await approveMember(unreachable.api, jonasOpened, annaView, d.link, typed(d))).toEqual({
      ok: false,
      error: "unexpected",
    });
    expect(unreachable.answered).toEqual([]);
  });

  it("does not confirm when the audit log refuses the signed event", async () => {
    const d = device();
    const s = server(d, { auditAction: async () => false });
    expect(await confirmRecovery(s.api, jonasOpened, annaView, d.link)).toBe(false);
    expect(s.log).toEqual([]);
  });
});

const packageFor = (d: ReturnType<typeof device>) =>
  sealRecoveryPackage(d.keys.publicKey, d.link.secret, {
    accountKey: anna.accountKey,
    accountId: anna.accountId,
    stateHash: new Uint8Array(32),
  });

describe("Anna's new device (pollRecovery, finishRecovery)", () => {
  it("refuses an AK the server wrapped to its one-time key without the QR secret", async () => {
    const d = device();
    const forged = sealRecoveryPackage(d.keys.publicKey, randomBytes(32), {
      accountKey: randomBytes(32),
      accountId: anna.accountId,
      stateHash: new Uint8Array(32),
    });
    const answer = { state: "confirmed" as const, package: forged, token: "t" };
    expect(await pollRecovery({ pollPairing: async () => answer }, d.pairing)).toEqual({
      state: "failed",
    });
    expect(await pollRecovery({ pollPairing: async () => undefined }, d.pairing)).toEqual({
      state: "failed",
    });
    expect(
      await pollRecovery({ pollPairing: async () => ({ state: "waiting" }) }, d.pairing),
    ).toEqual({ state: "waiting" });
    const real = { state: "confirmed" as const, package: packageFor(d), token: "t" };
    expect(await pollRecovery({ pollPairing: async () => real }, d.pairing)).toMatchObject({
      state: "confirmed",
      token: "t",
    });
  });

  const members = (certificate: typeof annaCert | null) => [
    {
      id: anna.accountId,
      role: "member" as const,
      name: "Anna",
      xwingPublicKey: anna.upload.xwingPublicKey,
      edPublicKey: anna.upload.edPublicKey,
      certificate,
      invitation: null,
    },
  ];
  const deps = (lies: Record<string, unknown> = {}) => {
    const replaced: unknown[] = [];
    return {
      replaced,
      deps: {
        derive: quick,
        random: () => new Uint8Array(16).fill(5),
        api: {
          keys: async () => storedOf(anna),
          replaceUnlock: async (_t: string, upload: unknown) => {
            replaced.push(upload);
            return "ok" as const;
          },
          company: async () => ({
            id: encodeBytes(weber),
            rootPublicKey: root.publicKey,
            policy,
            recoveryPublicKey: key.publicKey,
          }),
          members: async () => members(annaCert),
          ...lies,
        },
      },
    };
  };

  it("opens Anna's account, checks it is certified and sets new unlock ways", async () => {
    const real = {
      accountKey: anna.accountKey,
      accountId: anna.accountId,
      stateHash: digest(anna.upload.state),
    };
    const d = deps();
    const done = await finishRecovery(d.deps, real, "t", "Neue Passphrase nach Recovery");
    expect(done.ok && done.value.keys.secretKey).toEqual(new Uint8Array(16).fill(5));
    expect(done.ok && done.value.opened.accountKey).toEqual(anna.accountKey);
    expect(d.replaced).toHaveLength(1);
  });

  it("refuses another state, an uncertified account or another root, and sets nothing", async () => {
    const real = () => ({
      accountKey: anna.accountKey.slice(),
      accountId: anna.accountId,
      stateHash: digest(anna.upload.state),
    });
    const otherState = { ...real(), stateHash: new Uint8Array(32) };
    const a = deps();
    expect(await finishRecovery(a.deps, otherState, "t", "x")).toEqual({
      ok: false,
      error: "other-account",
    });
    const uncertified = deps({ members: async () => members(null) });
    expect(await finishRecovery(uncertified.deps, real(), "t", "x")).toEqual({
      ok: false,
      error: "uncertified",
    });
    const otherRoot = deps({
      company: async () => ({
        id: "w",
        rootPublicKey: ed25519KeyPair().publicKey,
        policy: null,
        recoveryPublicKey: null,
      }),
    });
    expect(await finishRecovery(otherRoot.deps, real(), "t", "x")).toEqual({
      ok: false,
      error: "uncertified",
    });
    const away = deps({ keys: async () => undefined });
    expect(await finishRecovery(away.deps, real(), "t", "x")).toEqual({
      ok: false,
      error: "unreachable",
    });
    const refused = deps({ replaceUnlock: async () => "failed" });
    expect(await finishRecovery(refused.deps, real(), "t", "x")).toEqual({
      ok: false,
      error: "failed",
    });
    for (const d of [a, uncertified, otherRoot, away]) expect(d.replaced).toEqual([]);
  });
});
