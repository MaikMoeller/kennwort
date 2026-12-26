// K-303, part 3b (P-12): who forgot the passphrase signs in with the Recovery Key, opens AK with it
// and replaces the unlock ways; afterwards only the new passphrase and the new Recovery Key work.
// The account state that names the replaced box goes along, all or nothing (issue #248)
import { describe, expect, it } from "bun:test";
import {
  ACCOUNT_RENEWAL_PURPOSE,
  encodeBytes,
  RENEWAL_PURPOSE,
  type RenewalUpload,
  recoveryLoginKeyPair,
  recoveryRenewalFields,
  renewalFields,
  renewUnlock,
  signInWithPassphrase,
  signInWithRecoveryKey,
  unlockToWire,
  unlockWithPassphrase,
  unlockWithRecoveryKey,
} from "@kennwort/core";
import { ed25519KeyPair, sign } from "@kennwort/crypto";
import { putRenewal, putUnlock, renewalOf } from "../testing/forgotten-passphrase.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { NEW, OLD, type Owner, owner, storedOf } from "../testing/passphrase-setup.ts";

const flip = (bytes: Uint8Array) => bytes.map((b, i) => (i === 0 ? b ^ 1 : b));
/** The account as it was: same ciphertexts, and the old passphrase and Recovery Key sign in */
const expectUnchanged = async (o: Owner, before: Awaited<ReturnType<typeof storedOf>>) => {
  const { accountId, secretKey, recoveryKey } = o.owner;
  expect(await storedOf(o, o.token)).toEqual(before);
  expect((await signInWithPassphrase(o.post, accountId, OLD, secretKey, quick)).ok).toBe(true);
  expect((await signInWithRecoveryKey(o.post, accountId, recoveryKey)).ok).toBe(true);
};

describe("recovering an account with the Recovery Key", () => {
  it("signs in and unlocks without the passphrase, then renews: old ways stop, new ways work", async () => {
    const o = await owner();
    const { post } = o;
    const { accountId, recoveryKey, secretKey, accountKey } = o.owner;
    const signedIn = await signInWithRecoveryKey(post, accountId, recoveryKey);
    if (!signedIn.ok) throw new Error(signedIn.error);
    const unlocked = unlockWithRecoveryKey(await storedOf(o, signedIn.token), recoveryKey);
    expect(unlocked.ok && unlocked.value.accountKey).toEqual(accountKey);

    const renewed = await renewalOf(o);
    expect((await putRenewal(o, renewed)).status).toBe(200);

    expect(await signInWithPassphrase(post, accountId, OLD, secretKey, quick)).toEqual({
      ok: false,
      error: "denied",
    });
    expect(await signInWithRecoveryKey(post, accountId, recoveryKey)).toEqual({
      ok: false,
      error: "denied",
    });
    const withNew = await signInWithPassphrase(post, accountId, NEW, secretKey, quick);
    expect(withNew.ok).toBe(true);
    expect((await signInWithRecoveryKey(post, accountId, renewed.recoveryKey)).ok).toBe(true);
    const stored = await storedOf(o, withNew.ok ? withNew.token : "");
    expect(unlockWithRecoveryKey(stored, renewed.recoveryKey).ok).toBe(true);
    expect(unlockWithRecoveryKey(stored, recoveryKey).ok).toBe(false);
    // The account state came along, under the next counter
    expect(stored.stateCounter).toBe(1);
    const opened = unlockWithPassphrase(stored, NEW, secretKey, quick);
    expect(opened.ok && opened.value.state).toEqual(renewed.state);
    expect(renewed.state.retiredUnlock).toHaveLength(1);
  });

  it("refuses the Recovery Key before the account uploaded its key, and a passphrase signature on its way", async () => {
    const early = await ownerWithKeys("setup-code-of-weber-haustechnik", OLD, false);
    expect(
      await signInWithRecoveryKey(early.post, early.owner.accountId, early.owner.recoveryKey),
    ).toEqual({
      ok: false,
      error: "denied",
    });
    // A signature by the passphrase's key, answered on the recovery way, counts for nothing
    const o = await owner();
    const challenge = await o.post("/auth/login-key/challenge", {
      accountId: encodeBytes(o.owner.accountId),
      way: "recovery",
    });
    expect(challenge.status).toBe(200);
    const passphraseWay = await signInWithPassphrase(
      o.post,
      o.owner.accountId,
      OLD,
      o.owner.secretKey,
      quick,
    );
    expect(passphraseWay.ok).toBe(true);
    expect(
      (
        await o.post("/auth/login-key/challenge", {
          accountId: encodeBytes(o.owner.accountId),
          way: "other" as "recovery",
        })
      ).status,
    ).toBe(400);
  });
});

describe("replacing the unlock ways", () => {
  it("takes a session, a proof by the current Recovery Key over every value and boxes of AK's size", async () => {
    const o = await owner();
    const { upload } = await renewalOf(o);
    const before = await storedOf(o, o.token);
    const put = (change: Partial<RenewalUpload>) =>
      putUnlock(o, unlockToWire({ ...upload, ...change }));
    const { proof: _, ...values } = upload;
    const signedBy = (secretKey: Uint8Array) =>
      sign(
        secretKey,
        RENEWAL_PURPOSE,
        ...recoveryRenewalFields(encodeBytes(o.owner.accountId), values),
      );
    expect((await putUnlock(o, unlockToWire(upload), "")).status).toBe(401);
    // Review of K-303: a session alone (a stolen token) cannot replace anything: the thief signs
    // the same values with a key of its own, or changes one the owner signed
    expect((await put({ proof: signedBy(ed25519KeyPair().secretKey) })).status).toBe(403);
    expect((await put({ proof: signedBy(o.owner.keyBlock.ed.secretKey) })).status).toBe(403);
    for (const key of [
      "accountSalt",
      "loginPublicKey",
      "recoveryLoginPublicKey",
      "state",
      "proof",
    ] as const)
      expect((await put({ [key]: flip(upload[key]) })).status).toBe(403);
    for (const way of ["passphrase", "recovery"] as const) {
      const unlock = { ...upload.unlock, [way]: flip(upload.unlock[way]) };
      expect((await put({ unlock })).status).toBe(403);
    }
    expect((await put({ stateCounter: upload.stateCounter + 1 })).status).toBe(403);
    const wire = unlockToWire(upload);
    const empty = { passphrase: "", recovery: "" };
    expect((await putUnlock(o, { ...wire, unlock: empty })).status).toBe(400);
    expect((await putUnlock(o, { ...wire, proof: undefined })).status).toBe(400);
    await expectUnchanged(o, before);
    // With the proof it works, from any session of the account, and once
    expect((await put({})).status).toBe(200);
    expect((await put({})).status).toBe(403);
  });

  it("only on top of the account state it holds, all or nothing", async () => {
    const o = await owner();
    const made = await renewalOf(o);
    // Another device writes the account state first
    const written = await o.setup.request("/api/account/state", {
      method: "PUT",
      token: o.token,
      body: { state: encodeBytes(made.upload.state), stateCounter: 1 },
    });
    expect(written.status).toBe(200);
    const held = await storedOf(o, o.token);
    const stale = await putRenewal(o, made);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({ error: "stale", stateCounter: 1 });
    await expectUnchanged(o, held);
    // Once more on top of it
    expect((await putRenewal(o, await renewalOf(o))).status).toBe(200);
    expect((await storedOf(o, o.token)).stateCounter).toBe(2);
  });

  // Issue #248: a web app or mobile app from before it still sends the ways alone. Taking them
  // would leave the replaced box unnamed, so nothing changes until the app is updated
  it("with the Recovery Key never without the account state, as an older client sends it", async () => {
    const o = await owner();
    const { upload } = await renewalOf(o);
    const before = await storedOf(o, o.token);
    const { proof: signedWithState, state, stateCounter, ...ways } = upload;
    const accountIdText = encodeBytes(o.owner.accountId);
    const { recoveryKey, accountId } = o.owner;
    const spent = recoveryLoginKeyPair(recoveryKey, accountId);
    const older = sign(spent.secretKey, RENEWAL_PURPOSE, ...renewalFields(accountIdText, ways));
    for (const proof of [older, signedWithState]) {
      const answer = await putUnlock(o, unlockToWire({ ...ways, proof }));
      expect(answer.status).toBe(403);
    }
    // ... nor is a state taken on the word of the account's own key, which proves company recovery
    const values = { ...ways, state, stateCounter };
    const byAccount = sign(
      o.owner.keyBlock.ed.secretKey,
      ACCOUNT_RENEWAL_PURPOSE,
      ...recoveryRenewalFields(accountIdText, values),
    );
    expect((await putUnlock(o, unlockToWire({ ...values, proof: byAccount }))).status).toBe(403);
    await expectUnchanged(o, before);
  });

  it("refuses an account state that skips a counter, though the Recovery Key signed it", async () => {
    const o = await owner();
    const { accountKey, accountId, state, secretKey, recoveryKey } = o.owner;
    const before = await storedOf(o, o.token);
    const account = { accountKey, accountId, state, stateCounter: 4, replaced: [] };
    const { upload } = renewUnlock(account, NEW, secretKey, recoveryKey, { derive: quick });
    const answer = await putUnlock(o, unlockToWire(upload));
    expect([answer.status, await answer.json()]).toEqual([
      409,
      { error: "stale", stateCounter: 0 },
    ]);
    await expectUnchanged(o, before);
  });

  it("refuses a renewal for an account without keys or without a recovery sign-in key", async () => {
    const early = await ownerWithKeys("setup-code-of-weber-haustechnik", OLD, false);
    const { accountId, accountKey, state, secretKey, recoveryKey } = early.owner;
    const account = { accountKey, accountId, state, stateCounter: 0, replaced: [] };
    const { upload } = renewUnlock(account, NEW, secretKey, recoveryKey, { derive: quick });
    expect((await putUnlock(early, unlockToWire(upload))).status).toBe(403);
    expect((await signInWithPassphrase(early.post, accountId, OLD, secretKey, quick)).ok).toBe(
      true,
    );
  });
});
