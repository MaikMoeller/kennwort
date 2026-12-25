import type { EntryCopy } from "@kennwort/client/entries/entry-servers.ts";
import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { type EntryRecord, encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

// #293: loading checks its records in turns with the page. What a person does in between, and what
// other devices send, must neither be lost nor find a door that a lock left open

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const login = (title: string) =>
  loginContent({ title, username: "jonas", password: "Rohr-Ventil-2026!", website: "" }, names);

/** Every record is a turn of its own, as on a phone where one takes long */
beforeEach(() => {
  const at = { ms: 0 };
  vi.spyOn(performance, "now").mockImplementation(() => {
    at.ms += 1000;
    return at.ms;
  });
});
afterEach(() => vi.restoreAllMocks());

const TITLES = ["Bank", "Router", "Mail", "Shop", "Bahn"];

/** Jonas's vault with five entries on the server, and a device that opens it anew */
const office = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro");
  if (!made.ok) throw new Error(made.error);
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const { vaults, trust } = loaded.value;
  const vaultIdText = made.value;
  const real = memoryServer();
  const server: SyncServer = { pull: async () => real.pull(), push: async (r) => real.push(r) };
  /** What is open on the device under test; the filling device keeps the session's own */
  const screen: { opened: Opened | undefined } = { opened: w.c.session.opened() };
  const session = { opened: () => screen.opened };
  const store = (copy?: EntryCopy, via = server, as: typeof session = session) =>
    createEntryStore(() => via, as, copy);
  const other = store(undefined, server, w.c.session);
  await other.load(vaults, trust);
  for (const title of TITLES) await other.save(vaultIdText, login(title));
  const titles = (s: ReturnType<typeof store>) => {
    flush();
    return s.entries().map((e) => e.content.title);
  };
  const accountIdText = encodeBytes(w.c.session.opened()?.accountId as Uint8Array);
  return { vaults, trust, accountIdText, vaultIdText, server, real, screen, store, other, titles };
};

/** A server whose answers come and then let `then` run while the first records are checked */
const during = (server: SyncServer, then: () => void): SyncServer => ({
  ...server,
  pull: async () => {
    const records = await server.pull();
    setImmediate(then);
    return records;
  },
});

const settled = async (copy: ReturnType<typeof createLocalCopy>) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await copy.settled();
};

describe("a lock while the entries load", () => {
  it("ends the load, and neither the store nor the copy takes anything of it", async () => {
    const o = await office();
    const kept = memoryKeyValue();
    const copy = createLocalCopy(kept);
    await copy.useAccount(o.accountIdText);
    const lock = vi.fn(() => {
      o.screen.opened = undefined;
    });
    const store = o.store(copy, during(o.server, lock));
    await store.load(o.vaults, o.trust);
    await settled(copy);
    expect(lock).toHaveBeenCalled();
    expect(o.titles(store)).toEqual([]);
    expect(store.incomplete()).toBe(true);
    expect(kept.data.has(`records:${o.vaultIdText}`)).toBe(false);
  });

  it("ends a pull the live channel asked for the same way", async () => {
    const o = await office();
    const answers: SyncServer[] = [o.server];
    const store = o.store(undefined, {
      ...o.server,
      pull: () => (answers[0] as SyncServer).pull(),
    });
    await store.load(o.vaults, o.trust);
    await o.other.save(o.vaultIdText, login("Neu"));
    answers[0] = during(o.server, () => {
      o.screen.opened = undefined;
    });
    await store.pullVault(o.vaultIdText);
    expect(o.titles(store)).toEqual(TITLES);
  });
});

describe("what happens while the entries load", () => {
  it("keeps an entry the person saves in between", async () => {
    const o = await office();
    const saved: Promise<unknown>[] = [];
    const once = [() => saved.push(store.save(o.vaultIdText, login("Neu")))];
    const store = o.store(
      undefined,
      during(o.server, () => void once.pop()?.()),
    );
    await store.load(o.vaults, o.trust);
    await Promise.all(saved);
    expect(saved).toHaveLength(1);
    expect(o.titles(store).toSorted()).toEqual([...TITLES, "Neu"].toSorted());
    expect(o.real.pull()).toHaveLength(6);
  });

  it("takes what another device writes in between, once the live channel names the vault", async () => {
    const o = await office();
    const live: Promise<unknown>[] = [];
    const change = async () => {
      await o.other.save(o.vaultIdText, login("Von Anna"));
      await store.pullVault(o.vaultIdText);
    };
    const once = [() => live.push(change())];
    const store = o.store(
      undefined,
      during(o.server, () => void once.pop()?.()),
    );
    await store.load(o.vaults, o.trust);
    await Promise.all(live);
    expect(live).toHaveLength(1);
    expect(o.titles(store).toSorted()).toEqual([...TITLES, "Von Anna"].toSorted());
    expect(store.refused()).toEqual([]);
  });
});

describe("the offline copy, written in turns", () => {
  it("checks for itself only once the load has ended, and not at all when a lock comes then", async () => {
    const o = await office();
    const kept = memoryKeyValue();
    const copy = createLocalCopy(kept);
    await copy.useAccount(o.accountIdText);
    const shownThen: string[][] = [];
    const watched: EntryCopy = {
      ...copy,
      keepRecords: (...args) => {
        shownThen.push(o.titles(store));
        setImmediate(() => {
          o.screen.opened = undefined;
        });
        return copy.keepRecords(...args);
      },
    };
    const store = o.store(watched);
    await store.load(o.vaults, o.trust);
    await settled(copy);
    expect(shownThen).toEqual([TITLES]);
    expect(kept.data.has(`records:${o.vaultIdText}`)).toBe(false);
    expect(await copy.records(o.vaultIdText)).toEqual([]);
  });

  it("does not take back what another tab kept meanwhile", async () => {
    const o = await office();
    const store = memoryKeyValue();
    const tab = async () => {
      const copy = createLocalCopy(store);
      await copy.useAccount(o.accountIdText);
      return copy;
    };
    const [first, second] = [await tab(), await tab()];
    const old = o.real.pull();
    const id = o.other.entries()[0]?.idText;
    await o.other.save(o.vaultIdText, login("Bank neu"), id);
    const [fresh] = o.real.pull() as [EntryRecord];
    const all = () => true;
    const slow = first.keepRecords(o.accountIdText, o.vaultIdText, old, all);
    await second.keepRecords(o.accountIdText, o.vaultIdText, [fresh], all);
    await slow;
    const versions = (await first.records(o.vaultIdText)).map((r) => r.version);
    expect(versions.toSorted()).toEqual([1, 1, 1, 1, 2]);
  });
});

describe("the entries after another load", () => {
  it("are the same objects unless they changed, so nothing is worked out anew", async () => {
    const o = await office();
    const store = o.store();
    await store.load(o.vaults, o.trust);
    flush();
    const before = store.entries();
    await o.other.save(o.vaultIdText, login("Router neu"), before[1]?.idText);
    await store.pullVault(o.vaultIdText);
    flush();
    const after = store.entries();
    expect(after.map((entry, i) => entry === before[i])).toEqual([true, false, true, true, true]);
    expect(after[1]?.content.title).toBe("Router neu");
  });
});
