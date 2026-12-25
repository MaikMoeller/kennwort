import { createEntryStore, httpServerFor } from "@kennwort/client/entries/entry-store.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { createLock } from "../session/lock.ts";
import { fakeClock } from "../session/session.test-kit.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

// P-03, P-21: a save under way when the app locks has two seconds, then it is ended and its key is
// overwritten; no save begins after the lock, whoever unlocks next

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const login = (title: string) =>
  loginContent({ title, username: "jonas", password: "Rohr-Ventil-2026!", website: "" }, names);

/** The account as an unlock of its own gives it: every key a copy of its own */
const unlocked = (opened: Opened): Opened => ({
  ...opened,
  accountKey: opened.accountKey.slice(),
  keyBlock: {
    ...opened.keyBlock,
    ed: { ...opened.keyBlock.ed, secretKey: opened.keyBlock.ed.secretKey.slice() },
  },
});
const isZero = (key: Uint8Array) => key.every((byte) => byte === 0);
const turns = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Jonas's two vaults on a device with a lock; `gate` holds every call to the server back */
const device = async () => {
  const w = await jonasWithVaults();
  const ids: string[] = [];
  for (const name of ["Büro", "Lager"]) {
    const made = await newVault(w.api, w.c.session, name);
    if (!made.ok) throw new Error(made.error);
    ids.push(made.value);
  }
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const { vaults, trust } = loaded.value;
  const real = new Map(vaults.map((v) => [v.idText, memoryServer()]));
  const gate: { pull?: Promise<void>; push?: Promise<void> } = {};
  const calls: string[] = [];
  const serverFor = (_token: string, id: Uint8Array): SyncServer => {
    const server = real.get(encodeBytes(id)) as ReturnType<typeof memoryServer>;
    return {
      pull: async () => {
        calls.push("pull");
        await gate.pull;
        return server.pull();
      },
      push: async (record) => {
        calls.push("push");
        await gate.push;
        return server.push(record);
      },
    };
  };
  const clock = fakeClock();
  const lock = createLock(clock);
  const account = unlocked(w.c.session.opened() as Opened);
  lock.open(account);
  flush();
  const kept = memoryKeyValue();
  const copy = createLocalCopy(kept);
  await copy.useAccount(encodeBytes(account.accountId));
  const store = createEntryStore(serverFor, lock, copy);
  await store.load(vaults, trust);
  await turns();
  calls.length = 0;
  const [vault, other] = ids as [string, string];
  const stored = (id = vault) => real.get(id)?.pull() ?? [];
  const hold = (what: "pull" | "push") => {
    const { promise, resolve } = Promise.withResolvers<void>();
    gate[what] = promise;
    return resolve;
  };
  /** The vault's server as another device reaches it, never held back */
  const direct = (id: string): SyncServer => real.get(id) as ReturnType<typeof memoryServer>;
  const again = () => unlocked(w.c.session.opened() as Opened);
  const signingKey = account.keyBlock.ed.secretKey;
  return {
    ...{ w, vaults, trust, vault, other, clock, lock, account, signingKey, again },
    ...{ store, copy, kept, calls, stored, hold, direct, serverFor },
  };
};

describe("a save under way when the app locks", () => {
  it("may finish within two seconds; the account is gone from the screen at once", async () => {
    const d = await device();
    const release = d.hold("pull");
    const saved = d.store.save(d.vault, login("Eilig"));
    await turns();
    d.lock.lock();
    flush();
    expect(d.lock.opened()).toBeUndefined();
    // Nothing the save needs: gone at once
    expect(isZero(d.account.accountKey)).toBe(true);
    expect(isZero(d.signingKey)).toBe(false);
    d.clock.advance(1999);
    release();
    expect((await saved).ok).toBe(true);
    expect(isZero(d.signingKey)).toBe(true);
    // Signed with the real key: another device takes it
    const other = createEntryStore(d.serverFor, d.w.c.session);
    await other.load(d.vaults, d.trust);
    flush();
    expect(other.entries().map((e) => e.content.title)).toEqual(["Eilig"]);
    expect(other.refused()).toEqual([]);
    // And the account's own offline copy has it
    await turns();
    expect(await d.copy.records(d.vault)).toHaveLength(1);
  });

  it("is ended after two seconds: nothing more is sealed or sent, the key is overwritten", async () => {
    const d = await device();
    const release = d.hold("pull");
    const saved = d.store.save(d.vault, login("Zu spät"));
    await turns();
    d.lock.lock();
    d.clock.advance(2000);
    expect(isZero(d.signingKey)).toBe(true);
    release();
    expect(await saved).toEqual({ ok: false, error: "locked" });
    expect(d.calls).toEqual(["pull"]);
    expect(d.stored()).toEqual([]);
  });

  it("does not seal once more after a conflict that came too late", async () => {
    const d = await device();
    const first = await d.store.save(d.vault, login("Bank"));
    if (!first.ok) throw new Error(first.error);
    const release = d.hold("push");
    const saved = d.store.save(d.vault, login("Bank von hier"), first.value);
    await vi.waitFor(() => expect(d.calls.at(-1)).toBe("push"));
    // Another device was faster: version 2 is taken once the answer comes
    const other = createEntryStore(() => d.direct(d.vault), d.w.c.session);
    await other.load(
      d.vaults.filter((v) => v.idText === d.vault),
      d.trust,
    );
    expect((await other.save(d.vault, login("Bank von dort"), first.value)).ok).toBe(true);
    d.calls.length = 0;
    d.lock.lock();
    d.clock.advance(2000);
    release();
    expect(await saved).toEqual({ ok: false, error: "locked" });
    expect(d.calls.filter((call) => call === "push")).toEqual([]);
    expect(d.stored().map((record) => record.version)).toEqual([2]);
  });

  it("is ended by the clock as well, when the browser held the timer back", async () => {
    const d = await device();
    const release = d.hold("pull");
    const saved = d.store.save(d.vault, login("Eingefroren"));
    await turns();
    d.lock.lock();
    d.clock.freeze(60_000);
    release();
    expect(await saved).toEqual({ ok: false, error: "locked" });
    expect(isZero(d.signingKey)).toBe(true);
    expect(d.calls).toEqual(["pull"]);
  });

  it("is ended at once when the page goes away, which may only be frozen", async () => {
    const d = await device();
    const release = d.hold("pull");
    const saved = d.store.save(d.vault, login("Tab zu"));
    await turns();
    d.lock.lock();
    globalThis.dispatchEvent(new Event("pagehide"));
    expect(isZero(d.signingKey)).toBe(true);
    release();
    expect(await saved).toEqual({ ok: false, error: "locked" });
    expect(d.clock.waiting()).toBe(0);
  });

  it("keeps the key until the last of several saves is through, and no longer", async () => {
    const d = await device();
    const release = d.hold("pull");
    const first = d.store.save(d.vault, login("Eins"));
    await turns();
    const releaseOther = d.hold("pull");
    const second = d.store.save(d.other, login("Zwei"));
    await turns();
    d.lock.lock();
    release();
    expect((await first).ok).toBe(true);
    expect(isZero(d.signingKey)).toBe(false);
    releaseOther();
    expect((await second).ok).toBe(true);
    expect(isZero(d.signingKey)).toBe(true);
    expect(d.clock.waiting()).toBe(0);
  });

  it("has its request cancelled after two seconds", async () => {
    const d = await device();
    const signals: (AbortSignal | null | undefined)[] = [];
    const send = ((_url: string, init?: RequestInit) => {
      signals.push(init?.signal);
      return new Promise((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
      );
    }) as typeof fetch;
    const store = createEntryStore(httpServerFor(send), d.lock);
    void store.load(d.vaults, d.trust);
    signals.length = 0;
    const saved = store.save(d.vault, login("Hängt"));
    await turns();
    d.lock.lock();
    d.clock.advance(1999);
    expect(signals.map((signal) => signal?.aborted)).toEqual([false]);
    d.clock.advance(1);
    expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
    expect(await saved).toEqual({ ok: false, error: "locked" });
  });
});

describe("after the lock", () => {
  it("overwrites the keys at once when no save is under way", async () => {
    const d = await device();
    expect((await d.store.save(d.vault, login("Fertig"))).ok).toBe(true);
    d.lock.lock();
    expect(isZero(d.account.accountKey)).toBe(true);
    expect(isZero(d.signingKey)).toBe(true);
    expect(d.clock.waiting()).toBe(0);
  });

  it("begins no save, not even before the screen has followed", async () => {
    const d = await device();
    d.lock.lock();
    expect(await d.store.save(d.vault, login("Danach"))).toEqual({ ok: false, error: "locked" });
    expect(d.calls).toEqual([]);
  });

  it("begins none in the two seconds another save still has", async () => {
    const d = await device();
    const release = d.hold("pull");
    const saved = d.store.save(d.vault, login("Vorher"));
    await turns();
    d.lock.lock();
    const late = d.store.save(d.other, login("Danach"));
    release();
    expect((await saved).ok).toBe(true);
    expect(await late).toEqual({ ok: false, error: "locked" });
    expect(d.stored(d.other)).toEqual([]);
  });
});

describe("unlocked again within the two seconds", () => {
  it("overwrites the old keys on time and leaves the new ones", async () => {
    const d = await device();
    const release = d.hold("pull");
    const saved = d.store.save(d.vault, login("Alt"));
    await turns();
    d.lock.lock();
    d.clock.advance(500);
    const next = d.again();
    d.lock.open(next);
    flush();
    d.clock.advance(1500);
    expect(isZero(d.signingKey)).toBe(true);
    expect(isZero(next.accountKey)).toBe(false);
    expect(isZero(next.keyBlock.ed.secretKey)).toBe(false);
    release();
    expect(await saved).toEqual({ ok: false, error: "locked" });
    expect(d.lock.opened()).toBe(next);
  });

  it("does not go on under the new keys with what began under the old ones", async () => {
    const d = await device();
    const saved = await d.store.save(d.vault, login("Umzug"));
    if (!saved.ok) throw new Error(saved.error);
    const release = d.hold("push");
    d.calls.length = 0;
    const moved = d.store.moveEntries(d.vault, [saved.value], d.other);
    await vi.waitFor(() => expect(d.calls).toContain("push"));
    d.lock.lock();
    d.lock.open(d.again());
    flush();
    release();
    await moved;
    // The copy in the other vault was under way; the tombstone would have been a new save
    expect(d.stored(d.other)).toHaveLength(1);
    expect(d.stored(d.vault).map((record) => record.version)).toEqual([1]);
    expect(await d.store.save(d.vault, login("Neu"))).toEqual({ ok: false, error: "locked" });
  });
});

describe("a save under way while another account is unlocked", () => {
  it("puts nothing into the other account's offline copy", async () => {
    const d = await device();
    const release = d.hold("push");
    const saved = d.store.save(d.vault, login("Von Jonas"));
    await vi.waitFor(() => expect(d.calls).toContain("push"));
    d.lock.lock();
    await d.copy.useAccount("anna");
    release();
    expect((await saved).ok).toBe(true);
    await turns();
    await d.copy.settled();
    expect([...d.kept.data]).toEqual([["account", "anna"]]);
  });

  it("puts nothing back into the copy of an account that signed out", async () => {
    const d = await device();
    const release = d.hold("push");
    const saved = d.store.save(d.vault, login("Abgemeldet"));
    await vi.waitFor(() => expect(d.calls).toContain("push"));
    d.lock.lock();
    await d.copy.forget();
    release();
    await saved;
    await turns();
    await d.copy.settled();
    expect(d.kept.data.size).toBe(0);
  });
});
