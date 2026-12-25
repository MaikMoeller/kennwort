import type { AccountApi as Api } from "@kennwort/client/session/api.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { emptyState, encodeBytes, openState, type Stored, sealState } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import type { Held } from "../offline/key-value.ts";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { keepAccount } from "./offline-unlock.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";
import { stateServer } from "./state-server.test-kit.ts";

// K-308 part b: the device keeps the wrapped AK and the account state as ciphertext, unlocks with
// passphrase and Secret Key when the server does not answer, and signs in once it does again

/** Every write the session started on the copy done: the memory store answers in microtasks */
const idle = async (copy: ReturnType<typeof createLocalCopy>) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await copy.settled();
};

const unreachable = { ok: false as const, error: "unreachable" as const };

/** An account set up and unlocked once online, so the copy holds what it needs */
const unlockedOnce = async (store = memoryKeyValue()) => {
  const copy = createLocalCopy(store);
  const server = fakeApi();
  let online = true;
  let served: Stored | undefined;
  const api: Api = {
    ...server,
    signIn: async (...args) => (online ? server.signIn(...args) : unreachable),
    signInWithLoginKey: async (...args) =>
      online ? server.signInWithLoginKey(...args) : unreachable,
    keys: async (token) => (online ? (served ?? server.keys(token)) : undefined),
  };
  const session = createSession({ api, storage: memory(), derive, copy });
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  session.lock();
  expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  await idle(copy);
  const goOffline = () => {
    online = false;
  };
  const comeBack = () => {
    online = true;
  };
  /** From now on the server serves these ciphertexts of the account */
  const serve = (stored: Stored) => {
    served = stored;
  };
  return { store, copy, session, server, made: made.value, goOffline, comeBack, serve };
};

describe("unlocking from the offline copy", () => {
  it("keeps only ciphertext: no passphrase, Secret Key, AK or key in the copy", async () => {
    const { store, session, made } = await unlockedOnce();
    const kept = [...store.data.values()].join("\n");
    expect(store.data.has("keys")).toBe(true);
    expect(store.data.has("state")).toBe(true);
    expect(kept).not.toContain(PASSPHRASE);
    const opened = session.opened();
    if (!opened) throw new Error("not open");
    for (const secret of [
      made.secretKey,
      made.recoveryKey,
      opened.accountKey,
      opened.keyBlock.ed.secretKey,
      opened.keyBlock.xwing.secretKey,
    ])
      expect(kept).not.toContain(encodeBytes(secret));
  });

  it("opens with passphrase and Secret Key when the server does not answer", async () => {
    const { session, goOffline } = await unlockedOnce();
    const key = Uint8Array.from(session.opened()?.accountKey ?? []);
    session.lock();
    goOffline();
    expect(await session.unlock("falsch falsch falsch falsch")).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    flush();
    const opened = session.opened();
    expect(opened?.accountKey).toEqual(key);
    expect(opened?.token).toBe("");
    expect(opened?.loginKey).toHaveLength(32);
  });

  it("says the server is unreachable when this device has no copy of the account", async () => {
    const copy = createLocalCopy(memoryKeyValue());
    const api = fakeApi({ signIn: async () => unreachable });
    const session = createSession({ api, storage: memory(), derive, copy });
    expect(await session.unlock(PASSPHRASE, new Uint8Array(16), "A".repeat(22))).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  it("signs in with the kept sign-in key once the server answers, and drops that key", async () => {
    const { session, goOffline, comeBack } = await unlockedOnce();
    session.lock();
    goOffline();
    await session.unlock(PASSPHRASE);
    expect(await session.reconnect()).toBe(false);
    flush();
    const loginKey = session.opened()?.loginKey as Uint8Array;
    comeBack();
    expect(await session.reconnect()).toBe(true);
    flush();
    expect(session.opened()?.token).toMatch(/^signed-in-/);
    expect(session.opened()?.loginKey).toBeUndefined();
    expect(loginKey.every((byte) => byte === 0)).toBe(true);
    // Online already: nothing to do
    expect(await session.reconnect()).toBe(true);
  });

  it("stops signing in with a sign-in key the server denies, so it cannot lock the account", async () => {
    const { session, server, goOffline, comeBack } = await unlockedOnce();
    session.lock();
    goOffline();
    await session.unlock(PASSPHRASE);
    flush();
    const loginKey = session.opened()?.loginKey as Uint8Array;
    // The passphrase changed on another device meanwhile: the kept sign-in key is no longer valid
    const tries = vi
      .spyOn(server, "signInWithLoginKey")
      .mockResolvedValue({ ok: false, error: "denied" });
    comeBack();
    // The app tries every half minute; five denials in 15 minutes lock the account for everyone
    for (let i = 0; i < 6; i++) expect(await session.reconnect()).toBe(false);
    expect(tries).toHaveBeenCalledTimes(1);
    expect(loginKey.every((byte) => byte === 0)).toBe(true);
    expect(session.opened()?.token).toBe("");
  });

  it("overwrites the kept sign-in key on lock", async () => {
    const { session, goOffline } = await unlockedOnce();
    session.lock();
    goOffline();
    await session.unlock(PASSPHRASE);
    flush();
    const loginKey = session.opened()?.loginKey as Uint8Array;
    session.lock();
    expect(loginKey.every((byte) => byte === 0)).toBe(true);
    expect(await session.reconnect()).toBe(false);
  });

  it("keeps the copy at lock and deletes it at logout", async () => {
    const { store, copy, session } = await unlockedOnce();
    session.lock();
    expect(store.data.has("keys")).toBe(true);
    session.forget();
    await idle(copy);
    expect(store.data.size).toBe(0);
  });
});

describe("the highest account state this device saw", () => {
  it("is not rolled back by a server that serves an older account state (E-07)", async () => {
    const { copy, session, server, goOffline } = await unlockedOnce();
    const opened = session.opened();
    if (!opened) throw new Error("not open");
    const upload = await server.keys(opened.token);
    if (!upload) throw new Error("no keys");
    // The device remembers a log head and writes it back; the server then forgets it again
    const states = stateServer(upload);
    const head = { seq: 5, hash: new Uint8Array(32).fill(5) };
    const saved = await session.updateState(states.deps, (s) => ({ ...s, logs: { buero: head } }));
    expect(saved.ok).toBe(true);
    await idle(copy);
    const kept = await copy.state(encodeBytes(opened.accountId));
    expect(kept?.counter).toBe(1);
    const openedKept =
      kept && openState(opened.accountKey, opened.accountId, kept.counter, kept.sealed);
    expect(openedKept?.ok && openedKept.value.logs.buero).toEqual(head);
    session.lock();
    // Online, the server serves the state of counter 0 without the head: the merge keeps it
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    flush();
    expect(session.opened()?.state.logs.buero).toEqual(head);
    // Offline the kept state is what opens
    session.lock();
    goOffline();
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    flush();
    expect(session.opened()?.state.logs.buero).toEqual(head);
  });

  it("is not rolled back by an older account state served while recovering (E-07)", async () => {
    const { copy, session, server, made } = await unlockedOnce();
    const opened = session.opened();
    if (!opened) throw new Error("not open");
    const upload = await server.keys(opened.token);
    if (!upload) throw new Error("no keys");
    const states = stateServer(upload);
    const head = { seq: 5, hash: new Uint8Array(32).fill(5) };
    await session.updateState(states.deps, (s) => ({ ...s, logs: { buero: head } }));
    await idle(copy);
    session.lock();
    // The passphrase is forgotten; the server serves the state of counter 0 without the head
    const recovered = await session.recover(made.recoveryKey, "neue Passphrase für Jonas 2026");
    expect(recovered.ok).toBe(true);
    flush();
    const now = session.opened();
    if (!now) throw new Error("not open");
    expect(now.state.logs.buero).toEqual(head);
    await idle(copy);
    const kept = await copy.state(encodeBytes(now.accountId));
    const openedKept = kept && openState(now.accountKey, now.accountId, kept.counter, kept.sealed);
    expect(openedKept?.ok && openedKept.value.logs.buero).toEqual(head);
  });

  it("is not rolled back when an unlock's own keeping ends after a newer write (E-07)", async () => {
    // IndexedDB answers in milliseconds, not microtasks: a write of the copy can take that long
    const fast = memoryKeyValue();
    let slow = false;
    const set = async (key: string, value: string, held?: Held) => {
      if (slow) await new Promise((resolve) => setTimeout(resolve, 5));
      return fast.set(key, value, held);
    };
    const { copy, session, server } = await unlockedOnce({ ...fast, set });
    const opened = session.opened();
    if (!opened) throw new Error("not open");
    const upload = await server.keys(opened.token);
    if (!upload) throw new Error("no keys");
    const states = stateServer(upload);
    session.lock();
    slow = true;
    // Unlocked, and at once the vaults' checks write a new log head (counter 1) back
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    const head = { seq: 5, hash: new Uint8Array(32).fill(5) };
    const saved = await session.updateState(states.deps, (s) => ({ ...s, logs: { buero: head } }));
    expect(saved.ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    await copy.settled();
    const now = session.opened();
    if (!now) throw new Error("not open");
    const kept = await copy.state(encodeBytes(now.accountId));
    expect(kept?.counter).toBe(1);
    const openedKept = kept && openState(now.accountKey, now.accountId, kept.counter, kept.sealed);
    expect(openedKept?.ok && openedKept.value.logs.buero).toEqual(head);
  });

  it("keeps this device's state when the server's conflicts with it (another hash, E-08)", async () => {
    const { copy, session, server, serve } = await unlockedOnce();
    const opened = session.opened();
    if (!opened) throw new Error("not open");
    const upload = await server.keys(opened.token);
    if (!upload) throw new Error("no keys");
    const states = stateServer(upload);
    const mine = { seq: 2, hash: new Uint8Array(32).fill(2) };
    await session.updateState(states.deps, (s) => ({ ...s, logs: { buero: mine } }));
    await idle(copy);
    // The server shows another hash at the same place, sealed under AK by another device
    states.otherDeviceWrites(opened.accountKey, {
      ...opened.state,
      logs: { buero: { seq: 2, hash: new Uint8Array(32).fill(9) } },
    });
    serve(states.current());
    session.lock();
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    flush();
    expect(session.opened()?.state.logs.buero).toEqual(mine);
  });
});

// Locking overwrites AK with zeros (P-03) while the copy may still be writing: nothing is sealed
// under the overwritten key, and what the device kept stays
describe("the account kept while it locks", () => {
  const accountKey = new Uint8Array(32).fill(5);
  const accountId = new Uint8Array(16).fill(7);
  const id = encodeBytes(accountId);
  const base = emptyState(new Uint8Array(32).fill(1));
  const stored: Stored = {
    accountId,
    accountSalt: new Uint8Array(16).fill(2),
    keyBlock: new Uint8Array([3]),
    state: sealState(accountKey, accountId, 0, base),
    stateCounter: 0,
    unlock: { passphrase: new Uint8Array([4]), recovery: new Uint8Array([6]) },
  };
  const overwritten = new Uint8Array(32);
  /** Keeps the account, locked while its ciphertexts are written */
  const keptWhileLocking = async (copy: ReturnType<typeof createLocalCopy>) => {
    const key = accountKey.slice();
    const locking = {
      ...copy,
      keepKeys: async (account: string, keys: Stored) => {
        await copy.keepKeys(account, keys);
        key.fill(0);
      },
    };
    await keepAccount(locking, stored, { accountKey: key, accountId, state: base } as Opened);
    return copy.state(id);
  };

  it("leaves the kept state as it is", async () => {
    const copy = createLocalCopy(memoryKeyValue());
    await copy.useAccount(id);
    const seen = sealState(accountKey, accountId, 4, { ...base, policy: 9 });
    await copy.keepState(id, () => ({ counter: 4, sealed: seen }));
    const kept = await keptWhileLocking(copy);
    if (!kept) throw new Error("nothing kept");
    expect(openState(overwritten, accountId, kept.counter, kept.sealed).ok).toBe(false);
    const state = openState(accountKey, accountId, kept.counter, kept.sealed);
    expect(state.ok && state.value.policy).toBe(9);
  });

  it("keeps no state when there was none", async () => {
    const copy = createLocalCopy(memoryKeyValue());
    await copy.useAccount(id);
    expect(await keptWhileLocking(copy)).toBeUndefined();
  });
});
