// Two changes to the account state at once (K-707: setting up a passkey while the members page
// remembers a bundle): the open account keeps both, not only the one that finished last
import {
  type AccountState,
  addPasskey,
  emptyState,
  encodeBytes,
  openState,
  type Stored,
  sealState,
} from "@kennwort/core";
import { newAccountKey, newKeyBlock } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { type Opened, stateUpdater } from "./open-account.ts";
import type { KeptState, StateDeps } from "./state-sync.ts";

const root = new Uint8Array(32).fill(2);
const accountId = new Uint8Array(16).fill(1);

const fakeServer = (accountKey: Uint8Array) => {
  let counter = 0;
  let sealed = sealState(accountKey, accountId, 0, emptyState(root));
  const api: StateDeps = {
    keys: async () =>
      ({
        accountId,
        accountSalt: new Uint8Array(16),
        keyBlock: new Uint8Array(),
        state: sealed,
        stateCounter: counter,
        unlock: { passphrase: new Uint8Array(), recovery: new Uint8Array() },
      }) satisfies Stored,
    writeState: async (_token, next, nextCounter) => {
      await Promise.resolve();
      if (nextCounter !== counter + 1) return { ok: false, stale: true };
      sealed = next;
      counter = nextCounter;
      return { ok: true };
    },
  };
  const state = () => {
    const read = openState(accountKey, accountId, counter, sealed);
    if (!read.ok) throw new Error(read.error);
    return read.value;
  };
  return { api, state };
};

describe("stateUpdater", () => {
  it("keeps a change that finished while another one replaced the open account", async () => {
    const accountKey = newAccountKey();
    const server = fakeServer(accountKey);
    let current: Opened = {
      accountId,
      accountKey,
      keyBlock: newKeyBlock(root),
      state: emptyState(root),
      token: "t",
    };
    const opened = () => current;
    const update = stateUpdater(opened, (value) => {
      current = value;
    });
    const passkey = (state: AccountState) => ({
      ...state,
      passkeys: addPasskey(state.passkeys, new Uint8Array(20).fill(3), new Uint8Array(32), 1) ?? {},
    });
    const bundle = (state: AccountState) => ({
      ...state,
      bundles: { ...state.bundles, anna: new Uint8Array(32).fill(4) },
    });
    const [first, second] = await Promise.all([
      update(server.api, passkey),
      update(server.api, bundle),
    ]);
    expect(first.ok && second.ok).toBe(true);
    const id = encodeBytes(new Uint8Array(20).fill(3));
    expect(Object.keys(server.state().passkeys)).toEqual([id]);
    expect(Object.keys(server.state().bundles)).toEqual(["anna"]);
    expect(Object.keys(current.state.passkeys)).toEqual([id]);
    expect(Object.keys(current.state.bundles)).toEqual(["anna"]);
  });
});

// #247: a server that plays back certificates also refuses the state that would remember the newer
describe("a write the server refuses", () => {
  /** `meanwhile`: what is open once the server has refused; by default still the same account */
  const refusedWrite = async (
    options?: { seen: boolean },
    meanwhile?: () => Opened | undefined,
  ) => {
    const accountKey = newAccountKey();
    const { api } = fakeServer(accountKey);
    let current: Opened | undefined = {
      accountId,
      accountKey,
      keyBlock: newKeyBlock(root),
      state: emptyState(root),
      token: "t",
    };
    let kept: KeptState | undefined = {
      counter: 7,
      sealed: sealState(accountKey, accountId, 7, { ...emptyState(root), policy: 3 }),
    };
    const refusing: StateDeps = {
      ...api,
      writeState: async () => {
        if (meanwhile) current = meanwhile();
        return { ok: false, stale: false };
      },
    };
    const update = stateUpdater(
      () => current,
      (value) => {
        current = value;
      },
      { keepState: async (_id, merged) => (kept = merged(kept)) },
    );
    const change = (state: AccountState) => ({ ...state, certificates: { anna: 20 } });
    const saved = await update(refusing, change, options);
    const onDisk = openState(accountKey, accountId, kept?.counter ?? 0, kept?.sealed as Uint8Array);
    return { saved, here: current?.state, onDisk: onDisk.ok ? onDisk.value : undefined };
  };

  it("leaves what the device saw on the device, open and kept, beside what was kept", async () => {
    const { saved, here, onDisk } = await refusedWrite({ seen: true });
    expect(saved).toEqual({ ok: false, error: "unreachable" });
    expect(here?.certificates).toEqual({ anna: 20 });
    expect(onDisk).toMatchObject({ certificates: { anna: 20 }, policy: 3 });
  });

  it("drops any other change, such as a certificate to be uploaded after it", async () => {
    const { here, onDisk } = await refusedWrite();
    expect(here?.certificates).toEqual({});
    expect(onDisk?.certificates).toEqual({});
  });

  it("does not open an account anew that locked meanwhile", async () => {
    const { here, onDisk } = await refusedWrite({ seen: true }, () => undefined);
    expect(here).toBeUndefined();
    expect(onDisk?.certificates).toEqual({});
  });

  // K-605: Jonas switches to his other company while the server is still refusing
  it("keeps nothing in another account that was opened meanwhile", async () => {
    const other = new Uint8Array(32).fill(9);
    const { here, onDisk } = await refusedWrite({ seen: true }, () => ({
      accountId: new Uint8Array(16).fill(9),
      accountKey: newAccountKey(),
      keyBlock: newKeyBlock(other),
      state: emptyState(other),
      token: "t9",
    }));
    expect(here).toEqual(emptyState(other));
    expect(onDisk?.certificates).toEqual({});
  });
});
