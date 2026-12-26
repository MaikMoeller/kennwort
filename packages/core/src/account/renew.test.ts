import { createPublicKey, verify as nodeVerify } from "node:crypto";
import { openAccountKey, passphraseKeysWith, verify } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { loginKeyPair, recoveryLoginKeyPair } from "../auth/sign-in.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { createAccount } from "./create.ts";
import {
  ACCOUNT_RENEWAL_PURPOSE,
  RENEWAL_PURPOSE,
  type RecoveredAccount,
  recoveryRenewalFields,
  renewalFields,
  renewUnlock,
  unlockToWire,
} from "./renew.ts";
import { retiredBoxId } from "./retired-unlock.ts";
import { emptyState, openState } from "./state.ts";
import { unlockWithPassphrase, unlockWithRecoveryKey } from "./unlock.ts";

const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
const account = createAccount(
  "Alte Passphrase lang genug",
  emptyState(new Uint8Array(32).fill(1)),
  {
    derive: quick,
  },
);
const stored = (upload: ReturnType<typeof createAccount>["upload"]) => ({
  accountId: account.accountId,
  accountSalt: upload.accountSalt,
  keyBlock: upload.keyBlock,
  state: upload.state,
  stateCounter: 0,
  unlock: upload.unlock,
});
/** The account as the Recovery Key opened it, and the renewal on top of it */
const recovered: RecoveredAccount = {
  accountKey: account.accountKey,
  accountId: account.accountId,
  state: account.state,
  stateCounter: 0,
  replaced: [account.upload.unlock.passphrase],
};
const renew = (from: Partial<RecoveredAccount> = {}) =>
  renewUnlock(
    { ...recovered, ...from },
    "Neue Passphrase lang genug",
    account.secretKey,
    account.recoveryKey,
    { derive: quick },
  );

describe("renewUnlock", () => {
  const renewed = renew();
  const after = { ...stored(account.upload), ...renewed.upload, unlock: renewed.upload.unlock };

  it("opens the same AK with the new passphrase and the new Recovery Key, and not with the old ones", () => {
    const withPassphrase = unlockWithPassphrase(
      after,
      "Neue Passphrase lang genug",
      account.secretKey,
      quick,
    );
    expect(withPassphrase.ok && withPassphrase.value.accountKey).toEqual(account.accountKey);
    const withRecovery = unlockWithRecoveryKey(after, renewed.recoveryKey);
    expect(withRecovery.ok && withRecovery.value.accountKey).toEqual(account.accountKey);
    expect(
      unlockWithPassphrase(after, "Alte Passphrase lang genug", account.secretKey, quick).ok,
    ).toBe(false);
    expect(unlockWithRecoveryKey(after, account.recoveryKey).ok).toBe(false);
  });

  it("gives a new salt, a new Recovery Key and the sign-in keys that belong to them", () => {
    expect(renewed.upload.accountSalt).toHaveLength(16);
    expect(renewed.upload.accountSalt).not.toEqual(account.upload.accountSalt);
    expect(renewed.recoveryKey).toHaveLength(32);
    expect(renewed.recoveryKey).not.toEqual(account.recoveryKey);
    expect(renewed.upload.loginPublicKey).toEqual(
      loginKeyPair(
        "Neue Passphrase lang genug",
        renewed.upload.accountSalt,
        account.secretKey,
        account.accountId,
        quick,
      ).publicKey,
    );
    expect(renewed.upload.recoveryLoginPublicKey).toEqual(
      recoveryLoginKeyPair(renewed.recoveryKey, account.accountId).publicKey,
    );
  });

  it("binds each box to its way", () => {
    expect(
      openAccountKey(renewed.recoveryKey, renewed.upload.unlock.passphrase, account.accountId, {
        kind: "recovery",
      }).ok,
    ).toBe(false);
  });

  it("uses what it is given for salt and Recovery Key", () => {
    const fixed = renewUnlock(recovered, "x y z w", account.secretKey, account.recoveryKey, {
      derive: quick,
      random: (length) => new Uint8Array(length).fill(4),
      newRecovery: () => new Uint8Array(32).fill(6),
    });
    expect(fixed.upload.accountSalt).toEqual(new Uint8Array(16).fill(4));
    expect(fixed.recoveryKey).toEqual(new Uint8Array(32).fill(6));
  });

  it("sends nothing secret", () => {
    const sent = JSON.stringify(renewed.upload, (_, v) =>
      v instanceof Uint8Array ? Array.from(v).join(",") : v,
    );
    for (const secret of [account.accountKey, account.secretKey, renewed.recoveryKey])
      expect(sent.includes(Array.from(secret).join(","))).toBe(false);
  });
});

// Issue #248: the box a server could play back is named in the account state, as after a change of
// the passphrase in the settings (change-passphrase.ts)
describe("the box of the forgotten passphrase", () => {
  const box = account.upload.unlock.passphrase;

  it("is named in the account state, written under the next counter", () => {
    const { upload, state } = renew({ stateCounter: 4 });
    expect(state).toEqual({ ...account.state, retiredUnlock: [retiredBoxId(box)] });
    expect(upload.stateCounter).toBe(5);
    const opened = openState(account.accountKey, account.accountId, 5, upload.state);
    expect(opened.ok && opened.value).toEqual(state);
  });

  it("is refused when it is served again, and the new one opens", () => {
    const { upload } = renew();
    const played = { ...stored(account.upload), state: upload.state, stateCounter: 1 };
    const open = (from: typeof played, passphrase: string) =>
      unlockWithPassphrase(from, passphrase, account.secretKey, quick);
    expect(open(played, "Alte Passphrase lang genug")).toEqual({ ok: false, error: "rolled-back" });
    const honest = { ...played, accountSalt: upload.accountSalt, unlock: upload.unlock };
    expect(open(honest, "Neue Passphrase lang genug").ok).toBe(true);
  });

  it("joins the names the state already holds, with every other box this device knows", () => {
    const earlier = retiredBoxId(new Uint8Array(73).fill(1));
    const kept = new Uint8Array(73).fill(2);
    const state = { ...account.state, neverSave: ["bank.example"], retiredUnlock: [earlier] };
    const made = renew({ state, replaced: [box, kept] }).state;
    expect(made.retiredUnlock).toEqual([earlier, retiredBoxId(box), retiredBoxId(kept)].sort());
    expect(made.neverSave).toEqual(["bank.example"]);
  });
});

/** enc of F-04, written out by hand: each part as 4 bytes of length (big endian) and its bytes */
const part = (bytes: Uint8Array) => {
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, bytes.length);
  return [...length, ...bytes];
};
const text = (value: string) => new TextEncoder().encode(value);

describe("the renewal proof", () => {
  const renewed = renew();
  const { proof, ...values } = renewed.upload;
  const spent = recoveryLoginKeyPair(account.recoveryKey, account.accountId).publicKey;
  const id = encodeBytes(account.accountId);

  it("is signed by the spent Recovery Key's sign-in key over the account and every new value", () => {
    expect(verify(spent, proof, RENEWAL_PURPOSE, ...recoveryRenewalFields(id, values))).toBe(true);
    expect(RENEWAL_PURPOSE).toBe("unlock-renewal");
  });

  it("signs what F-03 and F-04 say, checked without the code under test", () => {
    const message = Uint8Array.from([
      ...part(text("kennwort/sig/v1")),
      ...part(text("unlock-renewal")),
      ...part(text(id)),
      ...part(values.accountSalt),
      ...part(values.loginPublicKey),
      ...part(values.recoveryLoginPublicKey),
      ...part(values.unlock.passphrase),
      ...part(values.unlock.recovery),
      ...part(values.state),
      // The counter 1 as 8 bytes, big endian
      ...part(Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 1])),
    ]);
    // RFC 8410: an Ed25519 public key as SubjectPublicKeyInfo
    const spki = Uint8Array.from([
      ...[0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00],
      ...spent,
    ]);
    const key = createPublicKey({ key: Buffer.from(spki), format: "der", type: "spki" });
    expect(proof[0]).toBe(0x01);
    expect(nodeVerify(null, message, key, proof.subarray(1))).toBe(true);
  });

  it("does not hold without the account state: nobody strips it off", () => {
    for (const purpose of [RENEWAL_PURPOSE, ACCOUNT_RENEWAL_PURPOSE])
      expect(verify(spent, proof, purpose, ...renewalFields(id, values))).toBe(false);
  });

  it("goes over the wire as base64url, the counter as a number", () => {
    expect(unlockToWire(renewed.upload)).toEqual({
      accountSalt: encodeBytes(values.accountSalt),
      loginPublicKey: encodeBytes(values.loginPublicKey),
      recoveryLoginPublicKey: encodeBytes(values.recoveryLoginPublicKey),
      unlock: {
        passphrase: encodeBytes(values.unlock.passphrase),
        recovery: encodeBytes(values.unlock.recovery),
      },
      state: encodeBytes(values.state),
      stateCounter: 1,
      proof: encodeBytes(proof),
    });
  });

  it("does not hold for other values, another account, another purpose or the new key", () => {
    const changed = [
      { ...values, accountSalt: new Uint8Array(16) },
      { ...values, loginPublicKey: new Uint8Array(32) },
      { ...values, recoveryLoginPublicKey: new Uint8Array(32) },
      { ...values, unlock: { ...values.unlock, passphrase: new Uint8Array(73) } },
      { ...values, unlock: { ...values.unlock, recovery: new Uint8Array(73) } },
      { ...values, state: values.state.map((b, i) => (i === 0 ? b ^ 1 : b)) },
      { ...values, stateCounter: values.stateCounter + 1 },
    ];
    const holds = (key: Uint8Array, purpose: string, account: string, other: typeof values) =>
      verify(key, proof, purpose, ...recoveryRenewalFields(account, other));
    for (const other of changed) expect(holds(spent, RENEWAL_PURPOSE, id, other)).toBe(false);
    expect(holds(spent, RENEWAL_PURPOSE, "jemand", values)).toBe(false);
    expect(holds(spent, "server-login-recovery", id, values)).toBe(false);
    expect(holds(values.recoveryLoginPublicKey, RENEWAL_PURPOSE, id, values)).toBe(false);
  });

  // Review of K-303: AK is not rotated, so the spent key still opens a box that someone kept.
  // The docs say so (P-12); this test keeps them honest until AK rotation exists.
  it("leaves the old recovery box valid for the old key: renewal stops sign-in, not a kept box", () => {
    const before = stored(account.upload);
    const after = {
      ...before,
      ...values,
      unlock: { ...values.unlock, recovery: before.unlock.recovery },
    };
    expect(unlockWithRecoveryKey(after, account.recoveryKey).ok).toBe(true);
  });
});

describe("createAccount", () => {
  it("uploads the Recovery Key's sign-in key", () => {
    expect(account.upload.recoveryLoginPublicKey).toEqual(
      recoveryLoginKeyPair(account.recoveryKey, account.accountId).publicKey,
    );
  });
});
