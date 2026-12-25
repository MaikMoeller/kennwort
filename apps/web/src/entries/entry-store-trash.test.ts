import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { TRASH_DAYS } from "@kennwort/client/entries/entry-trash.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import {
  type Age,
  type EntryRecord,
  encodeBytes,
  isTombstone,
  memoryServer,
  type SyncServer,
} from "@kennwort/core";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

// Issue 176: an entry goes to the trash of its vault, comes back from there or is deleted for good
// with a signed tombstone (P-09); every device of the vault shows the same, and a server that hides
// the tombstone or plays the entry back is told against what the device kept (E-13, E-15)

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const login = (title: string) =>
  loginContent({ title, username: "jonas", password: "Rohr-Ventil-2026!", website: "" }, names);
const DAY = 24 * 60 * 60 * 1000;

afterEach(() => {
  vi.useRealTimers();
});

/** The vault's server; `lie` rewrites what a pull returns, `holdNextPull` answers one pull late */
const vaultServer = () => {
  const real = memoryServer();
  let lie: ((records: EntryRecord[]) => EntryRecord[]) | undefined;
  let oldLie: ((ages: Age[]) => Age[]) | undefined;
  let held: Promise<EntryRecord[]> | undefined;
  /** While one is set, the server's answer waits for it */
  const gates: { ages?: Promise<void>; push?: Promise<void> } = {};
  const server: SyncServer = {
    pull: async () => {
      const late = held;
      held = undefined;
      return late ?? (lie ? lie(real.pull()) : real.pull());
    },
    push: async (record) => {
      await gates.push;
      return real.push(record);
    },
    versions: async (entryId) => real.versions(entryId),
    ages: async () => {
      const ages = oldLie ? oldLie(real.ages()) : real.ages();
      await gates.ages;
      return ages;
    },
  };
  const serverFor: ServerFor = () => server;
  return {
    real,
    serverFor,
    gates,
    lieWith: (rewrite: typeof lie) => {
      lie = rewrite;
    },
    lieAboutAges: (rewrite: typeof oldLie) => {
      oldLie = rewrite;
    },
    /** The next pull waits for the answer given to the function this returns */
    holdNextPull: () => {
      const { promise, resolve } = Promise.withResolvers<EntryRecord[]>();
      held = promise;
      return resolve;
    },
  };
};

/** Jonas saved Sparkasse and Telekom in Büro on his phone; a laptop of his opens the same vault */
const buero = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro");
  if (!made.ok) throw new Error(made.error);
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const servers = vaultServer();
  const copy = createLocalCopy(memoryKeyValue());
  await copy.useAccount(encodeBytes(w.c.session.opened()?.accountId as Uint8Array));
  const open = async (vaults = loaded.value.vaults, kept?: typeof copy) => {
    const store = createEntryStore(servers.serverFor, w.c.session, kept);
    await store.load(vaults, loaded.value.trust);
    flush();
    return store;
  };
  const phone = await open();
  const bank = await phone.save(made.value, login("Sparkasse"));
  const telekom = await phone.save(made.value, login("Telekom"));
  if (!bank.ok || !telekom.ok) throw new Error("not saved");
  const titles = (store: Awaited<ReturnType<typeof open>>) => {
    flush();
    return {
      entries: store.entries().map((e) => e.content.title),
      trashed: store.trashed().map((e) => e.content.title),
    };
  };
  const readers = loaded.value.vaults.map((v) => ({ ...v, role: "read" as const }));
  return {
    ...servers,
    loaded: loaded.value,
    session: w.c.session,
    vault: made.value,
    phone,
    bank: bank.value,
    open,
    titles,
    readers,
    copy,
  };
};

describe("the trash of a vault", () => {
  it("takes an entry out of the list on every device and keeps it in the trash", async () => {
    const w = await buero();
    expect(await w.phone.trashEntry(w.vault, w.bank)).toEqual({ ok: true, value: w.bank });
    expect(w.titles(w.phone)).toEqual({ entries: ["Telekom"], trashed: ["Sparkasse"] });
    const laptop = await w.open();
    expect(w.titles(laptop)).toEqual({ entries: ["Telekom"], trashed: ["Sparkasse"] });
    expect(laptop.trashed()[0]?.content.trashedAt).toBeGreaterThan(1_700_000_000);
  });

  it("shows on a device that is open what another one did, once it hears of the vault", async () => {
    const w = await buero();
    const laptop = await w.open();
    await w.phone.trashEntry(w.vault, w.bank);
    expect(w.titles(laptop).trashed).toEqual([]);
    await laptop.pullVault(w.vault);
    expect(w.titles(laptop)).toEqual({ entries: ["Telekom"], trashed: ["Sparkasse"] });
    await w.phone.restoreEntry(w.vault, w.bank);
    await laptop.pullVault();
    expect(w.titles(laptop)).toEqual({ entries: ["Sparkasse", "Telekom"], trashed: [] });
    await w.phone.trashEntry(w.vault, w.bank);
    await w.phone.purgeEntry(w.vault, w.bank);
    // Changes that come in a burst are one pull, and one more for those that came while it ran
    const pull = w.real.pull;
    const pulls = vi.spyOn(w.real, "pull").mockImplementationOnce(() => {
      for (const _ of [1, 2, 3]) void laptop.pullVault(w.vault);
      return pull();
    });
    await Promise.all([1, 2, 3].map(() => laptop.pullVault(w.vault)));
    expect(pulls.mock.calls.length).toBe(2);
    expect(w.titles(laptop)).toEqual({ entries: ["Telekom"], trashed: [] });
    await laptop.pullVault("unknown");
  });

  it("restores an entry with everything it had", async () => {
    const w = await buero();
    await w.phone.trashEntry(w.vault, w.bank);
    const laptop = await w.open();
    expect(await laptop.restoreEntry(w.vault, w.bank)).toEqual({ ok: true, value: w.bank });
    expect(w.titles(laptop)).toEqual({ entries: ["Sparkasse", "Telekom"], trashed: [] });
    const restored = laptop.entries().find((e) => e.idText === w.bank);
    expect(restored?.content).toEqual(login("Sparkasse"));
    expect(restored?.version).toBe(3);
  });

  it("deletes an entry for good: a tombstone on the server, nothing on any device", async () => {
    const w = await buero();
    await w.phone.trashEntry(w.vault, w.bank);
    const laptop = await w.open();
    expect(await w.phone.purgeEntry(w.vault, w.bank)).toEqual({ ok: true, value: w.bank });
    expect(w.titles(w.phone)).toEqual({ entries: ["Telekom"], trashed: [] });
    expect(w.real.pull().map((r) => [r.version, isTombstone(r)])).toEqual([
      [3, true],
      [1, false],
    ]);
    const again = await w.open();
    expect(w.titles(again)).toEqual({ entries: ["Telekom"], trashed: [] });
    expect(again.refused()).toEqual([]);
    // a device that still showed the trash cannot bring the entry back
    expect(await laptop.restoreEntry(w.vault, w.bank)).toEqual({ ok: false, error: "not-saved" });
    expect(w.titles(laptop)).toEqual({ entries: ["Telekom"], trashed: [] });
    // and what is gone is none of what someone who leaves could read
    expect(w.phone.seen()[0]?.entries.map((e) => e.content.title)).toEqual(["Telekom"]);
  });

  it("writes nothing for someone who may only read", async () => {
    const w = await buero();
    const reader = await w.open(w.readers);
    const readOnly = { ok: false, error: "read-only" };
    expect(await reader.trashEntry(w.vault, w.bank)).toEqual(readOnly);
    await w.phone.trashEntry(w.vault, w.bank);
    const later = await w.open(w.readers);
    expect(await later.restoreEntry(w.vault, w.bank)).toEqual(readOnly);
    expect(await later.purgeEntry(w.vault, w.bank)).toEqual(readOnly);
    expect(w.real.pull().map((r) => r.version)).toEqual([2, 1]);
  });

  it("does not send later what the server did not take when the person asked", async () => {
    const w = await buero();
    const offline = () =>
      vi.spyOn(w.real, "pull").mockImplementationOnce(() => {
        throw new Error("offline");
      });
    const unreachable = { ok: false, error: "unreachable" };
    // "Nothing was changed", says the dialog, and the person leaves it: a later write of the
    // vault must not move the entry to the trash after all
    offline();
    expect(await w.phone.trashEntry(w.vault, w.bank)).toEqual(unreachable);
    expect((await w.phone.save(w.vault, login("Stadtwerke"))).ok).toBe(true);
    expect(w.titles(w.phone).trashed).toEqual([]);
    // nor delete it for good, which nothing takes back
    await w.phone.trashEntry(w.vault, w.bank);
    offline();
    expect(await w.phone.purgeEntry(w.vault, w.bank)).toEqual(unreachable);
    expect((await w.phone.save(w.vault, login("Wasserwerk"))).ok).toBe(true);
    expect(w.real.pull().some(isTombstone)).toBe(false);
    expect(w.titles(w.phone).trashed).toEqual(["Sparkasse"]);
    // nor take it out of the trash
    offline();
    expect(await w.phone.restoreEntry(w.vault, w.bank)).toEqual(unreachable);
    expect((await w.phone.save(w.vault, login("Gaswerk"))).ok).toBe(true);
    expect(w.titles(w.phone).trashed).toEqual(["Sparkasse"]);
  });

  it("answers an ID that is none, and an entry the vault does not have", async () => {
    const w = await buero();
    expect(await w.phone.trashEntry(w.vault, "nope")).toEqual({ ok: false, error: "unreachable" });
    expect(await w.phone.purgeEntry(w.vault, "nope")).toEqual({ ok: false, error: "unreachable" });
    expect(await w.phone.restoreEntry(w.vault, "nope")).toEqual({
      ok: false,
      error: "unreachable",
    });
    const unknown = "AAAAAAAAAAAAAAAAAAAAAA";
    expect(await w.phone.trashEntry(w.vault, unknown)).toEqual({ ok: false, error: "not-saved" });
    expect(w.real.pull().length).toBe(2);
  });

  it(`deletes for good what lay in the trash for ${TRASH_DAYS} days, from the device of someone who may edit`, async () => {
    const w = await buero();
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    await w.phone.trashEntry(w.vault, w.bank);
    vi.setSystemTime(start + (TRASH_DAYS - 1) * DAY);
    const early = await w.open();
    await early.purgeExpired();
    expect(w.titles(early)).toEqual({ entries: ["Telekom"], trashed: ["Sparkasse"] });
    vi.setSystemTime(start + TRASH_DAYS * DAY + 1000);
    // a reader's device writes nothing
    const reader = await w.open(w.readers);
    await reader.purgeExpired();
    expect(w.titles(reader)).toEqual({ entries: ["Telekom"], trashed: ["Sparkasse"] });
    expect(w.real.pull().some(isTombstone)).toBe(false);
    const late = await w.open();
    await late.purgeExpired();
    expect(w.titles(late)).toEqual({ entries: ["Telekom"], trashed: [] });
    expect(
      w.real
        .pull()
        .filter(isTombstone)
        .map((r) => r.version),
    ).toEqual([3]);
  });

  it("empties no trash by one wrong clock, and shows the entry until it is gone (#323)", async () => {
    const w = await buero();
    vi.useFakeTimers({ toFake: ["Date"] });
    const start = Date.now();
    const purgedBy = async () => {
      const store = await w.open();
      await store.purgeExpired();
      expect(w.titles(store).trashed).toEqual(["Sparkasse"]);
      return w.real.pull().some(isTombstone);
    };
    // the device that deleted was behind
    vi.setSystemTime(start - 31 * DAY);
    await w.phone.trashEntry(w.vault, w.bank);
    w.lieAboutAges((ages) => ages.map((age) => ({ ...age, seconds: 60 })));
    vi.setSystemTime(start);
    expect(await purgedBy()).toBe(false);
    // or this one is ahead: the server still says the same
    vi.setSystemTime(start + 31 * DAY);
    expect(await purgedBy()).toBe(false);
    // an age of another version, or none at all, deletes nothing either
    w.lieAboutAges((ages) => ages.map((age) => ({ ...age, version: age.version - 1 })));
    expect(await purgedBy()).toBe(false);
    w.lieAboutAges(() => {
      throw new Error("404");
    });
    expect(await purgedBy()).toBe(false);
  });

  it("keeps an entry restored while the server is asked how old it is (#323)", async () => {
    const w = await buero();
    vi.useFakeTimers({ toFake: ["Date"] });
    await w.phone.trashEntry(w.vault, w.bank);
    vi.setSystemTime(Date.now() + 31 * DAY);
    const store = await w.open();
    const asked = Promise.withResolvers<void>();
    w.gates.ages = asked.promise;
    const purging = store.purgeExpired();
    expect((await store.restoreEntry(w.vault, w.bank)).ok).toBe(true);
    asked.resolve();
    await purging;
    expect(w.titles(store)).toMatchObject({ trashed: [] });
    expect(w.titles(store).entries).toContain("Sparkasse");
    expect(w.real.pull().some(isTombstone)).toBe(false);
  });

  it("keeps an entry whose way out of the trash still waits for the server (#323)", async () => {
    const w = await buero();
    vi.useFakeTimers({ toFake: ["Date"] });
    await w.phone.trashEntry(w.vault, w.bank);
    vi.setSystemTime(Date.now() + 31 * DAY);
    const store = await w.open();
    const pushed = Promise.withResolvers<void>();
    w.gates.push = pushed.promise;
    const restoring = store.restoreEntry(w.vault, w.bank);
    const purging = store.purgeExpired();
    // Long enough for the ages to be back while the push still waits
    for (const _ of Array.from({ length: 50 })) await Promise.resolve();
    pushed.resolve();
    expect((await restoring).ok).toBe(true);
    await purging;
    expect(w.titles(store).entries).toContain("Sparkasse");
    expect(w.real.pull().some(isTombstone)).toBe(false);
  });

  it("brings back an entry whose tombstone, by age or by hand, never reached the server (#323)", async () => {
    const w = await buero();
    vi.useFakeTimers({ toFake: ["Date"] });
    await w.phone.trashEntry(w.vault, w.bank);
    vi.setSystemTime(Date.now() + 31 * DAY);
    const store = await w.open();
    const deletions = [store.purgeExpired, () => store.purgeEntry(w.vault, w.bank)];
    for (const deleteForGood of deletions) {
      w.lieWith(() => {
        throw new Error("offline");
      });
      await deleteForGood();
      // Nor does a try to restore while still offline leave a tombstone behind
      expect((await store.restoreEntry(w.vault, w.bank)).ok).toBe(false);
      w.lieWith(undefined);
      expect((await store.restoreEntry(w.vault, w.bank)).ok).toBe(true);
      expect(w.titles(store).entries).toContain("Sparkasse");
      expect(w.real.pull().some(isTombstone)).toBe(false);
      await store.trashEntry(w.vault, w.bank);
    }
  });

  it("brings back an entry while its tombstone by age is still on the way and gets lost (#323)", async () => {
    const w = await buero();
    vi.useFakeTimers({ toFake: ["Date"] });
    await w.phone.trashEntry(w.vault, w.bank);
    vi.setSystemTime(Date.now() + 31 * DAY);
    const store = await w.open();
    const fail = w.holdNextPull();
    const purging = store.purgeExpired();
    // Long enough for the tombstone to be queued and its sync to ask the server
    for (const _ of Array.from({ length: 50 })) await Promise.resolve();
    expect((await store.restoreEntry(w.vault, w.bank)).ok).toBe(true);
    fail(undefined as never);
    await purging;
    expect(w.titles(store).entries).toContain("Sparkasse");
    expect(w.real.pull().some(isTombstone)).toBe(false);
  });

  it("says for an export which entries are here only in an older version (#323)", async () => {
    const w = await buero();
    const laptop = await w.open();
    expect(laptop.gaps.outdated()).toEqual(new Map([[w.vault, 0]]));
    await w.phone.save(w.vault, login("Sparkasse neu"), w.bank);
    const unreadable = (records: EntryRecord[]) =>
      records.map((r) => (r.version > 1 ? { ...r, signature: new Uint8Array(64) } : r));
    w.lieWith(unreadable);
    await laptop.pullVault(w.vault);
    expect(w.titles(laptop).entries).toContain("Sparkasse");
    expect(laptop.gaps.outdated()).toEqual(new Map([[w.vault, 1]]));
    expect(laptop.gaps.unread()).toEqual(new Map([[w.vault, 0]]));
    // hidden or played back, the newest version is still the one this device has
    w.lieWith((records) => records.filter((r) => r.version === 1));
    await w.phone.pullVault(w.vault);
    expect(w.phone.refused()).toHaveLength(1);
    expect(w.phone.gaps.outdated()).toEqual(new Map([[w.vault, 0]]));
  });

  it("counts an entry known only from the trash as missing from an export (#323)", async () => {
    const w = await buero();
    await w.phone.trashEntry(w.vault, w.bank);
    const laptop = await w.open();
    await w.phone.restoreEntry(w.vault, w.bank);
    w.lieWith((records) =>
      records.map((r) => (r.version > 2 ? { ...r, signature: new Uint8Array(64) } : r)),
    );
    await laptop.pullVault(w.vault);
    expect(laptop.gaps.unread()).toEqual(new Map([[w.vault, 1]]));
    expect(laptop.gaps.outdated()).toEqual(new Map([[w.vault, 0]]));
  });

  it("lets a server that lies about the time delete nothing early (#323)", async () => {
    const w = await buero();
    await w.phone.trashEntry(w.vault, w.bank);
    w.lieAboutAges((ages) => ages.map((age) => ({ ...age, seconds: 10 ** 9 })));
    const store = await w.open();
    await store.purgeExpired();
    expect(w.real.pull().some(isTombstone)).toBe(false);
  });
});

/**
 * What a server holds that kept an editor's device from a deletion: her versions of the entry from
 * `before` on, up to version `upTo`, each signed by someone who may edit and none of them a tombstone
 */
const forkOf = async (
  w: Awaited<ReturnType<typeof buero>>,
  before: EntryRecord[],
  upTo: number,
) => {
  const fork = memoryServer();
  for (const record of before) fork.push(record);
  const keptAway = createEntryStore(() => fork, w.session);
  await keptAway.load(w.loaded.vaults, w.loaded.trust);
  for (let version = 2; version <= upTo; version++)
    await keptAway.save(w.vault, login(`Sparkasse ${version}`), w.bank);
  return fork.pull();
};

describe("a deleted entry and a server that lies, against the offline copy", () => {
  const idle = async (copy: ReturnType<typeof createLocalCopy>) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await copy.settled();
  };
  /** The laptop keeps a copy and saw the entry, then its tombstone; `before` is the entry itself */
  const deleted = async () => {
    const w = await buero();
    const laptop = await w.open(undefined, w.copy);
    const before = w.real.pull();
    await w.phone.trashEntry(w.vault, w.bank);
    await w.phone.purgeEntry(w.vault, w.bank);
    await laptop.load(w.loaded.vaults, w.loaded.trust);
    flush();
    await idle(w.copy);
    return { ...w, before };
  };

  it("keeps the tombstone in the copy, without key or content", async () => {
    const w = await deleted();
    const kept = await w.copy.records(w.vault);
    expect(kept.map((r) => [r.version, isTombstone(r)]).sort()).toEqual([
      [1, false],
      [3, true],
    ]);
  });

  it("reports the deleted entry played back as a rollback and does not show it (E-13)", async () => {
    const w = await deleted();
    w.lieWith(() => w.before);
    const store = await w.open(undefined, w.copy);
    expect(store.refused().map((r) => [r.error, r.version])).toEqual([["rollback", 1]]);
    expect(w.titles(store)).toEqual({ entries: ["Telekom"], trashed: [] });
  });

  it("reports the tombstone the server no longer shows as hidden (E-15)", async () => {
    const w = await deleted();
    w.lieWith((records) => records.filter((r) => !isTombstone(r)));
    const store = await w.open(undefined, w.copy);
    expect(store.refused().map((r) => r.error)).toEqual(["missing"]);
    expect(w.titles(store)).toEqual({ entries: ["Telekom"], trashed: [] });
  });

  it("keeps the tombstone in the copy against a version an editor signed above it", async () => {
    const w = await deleted();
    const fork = await forkOf(w, w.before, 4);
    w.lieWith(() => fork);
    const store = await w.open(undefined, w.copy);
    expect(store.refused().map((r) => [r.error, r.version])).toEqual([["deleted", 4]]);
    await idle(w.copy);
    // The copy is what the next start checks the server against: it still holds the tombstone
    const kept = await w.copy.records(w.vault);
    expect(kept.map((r) => [r.version, isTombstone(r)]).sort()).toEqual([
      [1, false],
      [3, true],
    ]);
    const restarted = await w.open(undefined, w.copy);
    expect(restarted.refused().map((r) => [r.error, r.version])).toEqual([["deleted", 4]]);
    expect(w.titles(restarted)).toEqual({ entries: ["Telekom"], trashed: [] });
  });
});

describe("a deleted entry and a server that answers late", () => {
  it("keeps the entry gone against a pull that began before this device deleted it", async () => {
    const w = await buero();
    const before = w.real.pull();
    await w.phone.trashEntry(w.vault, w.bank);
    const laptop = await w.open();
    const fork = await forkOf(w, before, 4);
    const answer = w.holdNextPull();
    const pulling = laptop.pullVault(w.vault);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await laptop.purgeEntry(w.vault, w.bank)).toEqual({ ok: true, value: w.bank });
    answer(fork);
    await pulling;
    expect(w.titles(laptop)).toEqual({ entries: ["Telekom"], trashed: [] });
  });
});
