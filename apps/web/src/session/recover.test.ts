import {
  encodeBytes,
  loginKeyPair,
  openState,
  recoveryLoginKeyPair,
  retiredBoxId,
  sealState,
} from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { readDevice } from "./device.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { type SessionApi as Api, createSession } from "./session.ts";

// K-303 part 3b (P-12): the passphrase is forgotten, the Recovery Key opens the account
const NEW = "Rohr Zange Ventil Kessel";

const madeAccount = async (api: Api) => {
  const first = createSession({ api, storage: memory(), derive });
  const made = await first.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error("setup");
  first.lock();
  return { first, keys: made.value };
};

describe("recovering with the Recovery Key", () => {
  it("on the known device: keeps the Secret Key, sets the new passphrase and gives a new Recovery Key", async () => {
    const api = fakeApi();
    const { first, keys } = await madeAccount(api);
    const result = await first.recover(keys.recoveryKey, NEW);
    if (!result.ok) throw new Error(result.error);
    expect(first.opened()).toBeDefined();
    expect(result.value.secretKey).toEqual(keys.secretKey);
    expect(result.value.recoveryKey).not.toEqual(keys.recoveryKey);
    first.lock();
    expect(await first.unlock(PASSPHRASE)).toEqual({ ok: false, error: "wrong-passphrase" });
    expect(await first.unlock(NEW)).toEqual({ ok: true, value: true });
    first.lock();
    expect(await first.recover(keys.recoveryKey, NEW)).toEqual({
      ok: false,
      error: "wrong-recovery-key",
    });
    expect((await first.recover(result.value.recoveryKey, PASSPHRASE)).ok).toBe(true);
  });

  it("on a new device: needs the account ID, makes a new Secret Key and remembers it", async () => {
    const api = fakeApi();
    const { first, keys } = await madeAccount(api);
    const storage = memory();
    const other = createSession({ api, storage, derive, random: (n) => new Uint8Array(n).fill(9) });
    expect(await other.recover(keys.recoveryKey, NEW)).toEqual({
      ok: false,
      error: "wrong-recovery-key",
    });
    const id = encodeBytes(keys.accountId);
    const result = await other.recover(keys.recoveryKey, NEW, id);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.secretKey).toEqual(new Uint8Array(16).fill(9));
    expect(readDevice(storage)).toEqual({ accountId: id, secretKey: new Uint8Array(16).fill(9) });
    // The first device's Secret Key no longer goes with the new passphrase
    expect(await first.unlock(NEW)).toEqual({ ok: false, error: "wrong-passphrase" });
    other.lock();
    expect(await other.unlock(NEW)).toEqual({ ok: true, value: true });
  });

  it("uses the device's Secret Key only for the account the device knows", async () => {
    const api = fakeApi();
    const { first } = await madeAccount(api);
    const { keys: another } = await madeAccount(api);
    const known = first.device()?.secretKey;
    const result = await first.recover(another.recoveryKey, NEW, encodeBytes(another.accountId));
    if (!result.ok) throw new Error(result.error);
    expect(known).toHaveLength(16);
    expect(result.value.secretKey).not.toEqual(known);
    expect(result.value.secretKey).not.toEqual(another.secretKey);
    expect(result.value.accountId).toEqual(another.accountId);
  });

  it("names what went wrong and changes nothing then", async () => {
    const api = fakeApi();
    const { first, keys } = await madeAccount(api);
    const id = encodeBytes(keys.accountId);
    expect(await first.recover(keys.recoveryKey, NEW, "kein-konto")).toEqual({
      ok: false,
      error: "wrong-recovery-key",
    });
    const make = (overrides: Partial<Api>) =>
      createSession({ api: { ...api, ...overrides }, storage: memory(), derive });
    expect(
      await make({ signInWithRecovery: async () => ({ ok: false, error: "locked" }) }).recover(
        keys.recoveryKey,
        NEW,
        id,
      ),
    ).toEqual({
      ok: false,
      error: "too-many-requests",
    });
    // Neither is a wrong Recovery Key (P-02)
    for (const error of ["other-address", "server-outdated"] as const)
      expect(
        await make({ signInWithRecovery: async () => ({ ok: false, error }) }).recover(
          keys.recoveryKey,
          NEW,
          id,
        ),
      ).toEqual({ ok: false, error });
    expect(await make({ keys: async () => undefined }).recover(keys.recoveryKey, NEW, id)).toEqual({
      ok: false,
      error: "unexpected",
    });
    expect(
      await make({ replaceUnlock: async () => "failed" }).recover(keys.recoveryKey, NEW, id),
    ).toEqual({
      ok: false,
      error: "unconfirmed",
    });
    // A server that lets anyone sign in still cannot open AK without the right Recovery Key
    const lax = make({ signInWithRecovery: async () => ({ ok: true, token: "signed-in-0" }) });
    expect(await lax.recover(new Uint8Array(32).fill(1), NEW, id)).toEqual({
      ok: false,
      error: "wrong-recovery-key",
    });
    const damaged = make({
      signInWithRecovery: async () => ({ ok: true, token: "x" }),
      keys: async () => ({
        accountId: keys.accountId,
        accountSalt: new Uint8Array(16),
        keyBlock: new Uint8Array(40),
        state: new Uint8Array(40),
        stateCounter: 0,
        unlock: (await api.keys("signed-in-0"))?.unlock ?? {
          passphrase: new Uint8Array(),
          recovery: new Uint8Array(),
        },
      }),
    });
    expect(await damaged.recover(keys.recoveryKey, NEW, id)).toEqual({
      ok: false,
      error: "unexpected",
    });
    expect(await first.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  });

  it("uploads sign-in keys that belong to the new passphrase and Recovery Key", async () => {
    const api = fakeApi();
    const { first, keys } = await madeAccount(api);
    const result = await first.recover(keys.recoveryKey, NEW);
    if (!result.ok) throw new Error(result.error);
    const stored = await api.keys("signed-in-0");
    const upload = stored as unknown as {
      loginPublicKey: Uint8Array;
      recoveryLoginPublicKey: Uint8Array;
      accountSalt: Uint8Array;
    };
    expect(upload.loginPublicKey).toEqual(
      loginKeyPair(NEW, upload.accountSalt, keys.secretKey, keys.accountId, derive).publicKey,
    );
    expect(upload.recoveryLoginPublicKey).toEqual(
      recoveryLoginKeyPair(result.value.recoveryKey, keys.accountId).publicKey,
    );
  });
});

// Issue #248: the account state goes along and names the replaced box; it never overwrites one that
// another device wrote after this one read it
describe("recovering while another device writes the account state", () => {
  /** Before each of the first `times` renewals arrives, the phone has written the next state */
  const interrupted = async (times: number) => {
    const api = fakeApi();
    const { first, keys } = await madeAccount(api);
    const before = await api.keys("signed-in-0");
    if (!before) throw new Error("no keys");
    const box = before.unlock.passphrase;
    const { accountId } = keys;
    // AK for the phone, opened before the laptop forgets it
    expect(await first.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    const opened = first.opened();
    if (!opened) throw new Error("locked");
    const accountKey = opened.accountKey.slice();
    const { state } = opened;
    first.lock();
    const sent: number[] = [];
    const replaceUnlock: Api["replaceUnlock"] = async (token, upload) => {
      const held = await api.keys(token);
      if (held && sent.length < times) {
        const stateCounter = held.stateCounter + 1;
        const neverSave = [`bank-${stateCounter}.example`];
        const sealed = sealState(accountKey, accountId, stateCounter, { ...state, neverSave });
        Object.assign(held, { state: sealed, stateCounter });
      }
      sent.push("stateCounter" in upload ? upload.stateCounter : 0);
      return api.replaceUnlock(token, upload);
    };
    const laptop = createSession({ api: { ...api, replaceUnlock }, storage: memory(), derive });
    const recover = () => laptop.recover(keys.recoveryKey, NEW, encodeBytes(accountId));
    const heldState = async () => {
      const held = await api.keys("signed-in-0");
      if (!held) throw new Error("no keys");
      const read = openState(accountKey, accountId, held.stateCounter, held.state);
      return { counter: held.stateCounter, state: read.ok ? read.value : undefined };
    };
    return { recover, sent, box, laptop, first, heldState };
  };

  it("starts once more on top of the state written meanwhile and keeps what it holds", async () => {
    const { recover, sent, box, laptop, heldState } = await interrupted(1);
    expect((await recover()).ok).toBe(true);
    expect(sent).toEqual([1, 2]);
    const { counter, state } = await heldState();
    expect(counter).toBe(2);
    expect(state?.neverSave).toEqual(["bank-1.example"]);
    expect(state?.retiredUnlock).toEqual([retiredBoxId(box)]);
    expect(laptop.opened()?.state).toEqual(state);
  });

  it("gives up after the second time and changes nothing: the old ways still work", async () => {
    const { recover, sent, laptop, first, heldState } = await interrupted(2);
    expect(await recover()).toEqual({ ok: false, error: "unexpected" });
    expect(sent).toEqual([1, 2]);
    expect(laptop.opened()).toBeUndefined();
    expect((await heldState()).state?.neverSave).toEqual(["bank-2.example"]);
    expect(await first.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  });
});
