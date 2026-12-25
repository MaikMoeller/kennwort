import type { EntryCopy } from "@kennwort/client/entries/entry-servers.ts";
import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { exportDeps } from "../export/export-wiring.ts";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

// #293: the vaults load side by side, and one that answers late or never must not decide what
// becomes of the others

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const login = (title: string) =>
  loginContent({ title, username: "jonas", password: "Rohr-Ventil-2026!", website: "" }, names);

afterEach(() => vi.restoreAllMocks());

/** Two vaults with one entry each; the second one's answer comes when the test lets it */
const twoVaults = async () => {
  const w = await jonasWithVaults();
  const made = [
    await newVault(w.api, w.c.session, "Büro"),
    await newVault(w.api, w.c.session, "Lager"),
  ];
  const [first, second] = made.map((one) => {
    if (!one.ok) throw new Error(one.error);
    return one.value;
  }) as [string, string];
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const { vaults, trust } = loaded.value;
  const servers = new Map(vaults.map((v) => [v.idText, memoryServer()]));
  const serverOf = (id: Uint8Array) => {
    const idText = vaults.find((v) => v.ring.vaultId.every((b, i) => b === id[i]))?.idText ?? "";
    const server = servers.get(idText) as ReturnType<typeof memoryServer>;
    const plain: SyncServer = {
      pull: async () => server.pull(),
      push: async (r) => server.push(r),
    };
    return { idText, plain };
  };
  const other = createEntryStore((_token, id) => serverOf(id).plain, w.c.session);
  await other.load(vaults, trust);
  expect((await other.save(first, login("Bank"))).ok).toBe(true);
  expect((await other.save(second, login("Router"))).ok).toBe(true);
  const gate = Promise.withResolvers<void>();
  const kept = memoryKeyValue();
  const copy = createLocalCopy(kept);
  await copy.useAccount(encodeBytes(w.c.session.opened()?.accountId as Uint8Array));
  const storeWith = (own: EntryCopy) =>
    createEntryStore(
      (_token, id) => {
        const { idText, plain } = serverOf(id);
        return idText === second
          ? { ...plain, pull: () => gate.promise.then(() => plain.pull()) }
          : plain;
      },
      w.c.session,
      own,
    );
  const store = storeWith(copy);
  const titles = () => {
    flush();
    return store.entries().map((e) => e.content.title);
  };
  return {
    w,
    vaults,
    trust,
    first,
    second,
    kept,
    copy,
    store,
    storeWith,
    titles,
    release: gate.resolve,
  };
};

describe("the offline copy while the vaults load", () => {
  it("keeps a vault although another one's answer never comes", async () => {
    const t = await twoVaults();
    void t.store.load(t.vaults, t.trust);
    await vi.waitFor(async () => expect(await t.copy.records(t.first)).toHaveLength(1));
    expect(t.titles()).toEqual(["Bank"]);
  });

  it("is written once nothing is being checked for the screen any more", async () => {
    const at = { ms: 0 };
    vi.spyOn(performance, "now").mockImplementation(() => {
      at.ms += 1000;
      return at.ms;
    });
    const t = await twoVaults();
    t.release();
    const shownThen: number[] = [];
    const store = t.storeWith({
      ...t.copy,
      keepRecords: (...args) => {
        flush();
        shownThen.push(store.entries().length);
        return t.copy.keepRecords(...args);
      },
    });
    await store.load(t.vaults, t.trust);
    await vi.waitFor(() => expect(shownThen).toEqual([2, 2]));
  });

  it("does not get back a vault that was deleted during the load", async () => {
    const t = await twoVaults();
    const load = t.store.load(t.vaults, t.trust);
    await vi.waitFor(() => expect(t.titles()).toEqual(["Bank"]));
    // app-stores.ts, after the live news of the deletion: forget, then load what is left
    await t.copy.forgetVault(
      encodeBytes(t.w.c.session.opened()?.accountId as Uint8Array),
      t.second,
    );
    const left = t.vaults.filter((v) => v.idText !== t.second);
    const next = t.store.load(left, t.trust);
    t.release();
    await Promise.all([load, next]);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await t.copy.settled();
    expect(t.kept.data.get(`records:${t.second}`)).toBe("[]");
  });
});

describe("the export while the vaults load", () => {
  it("knows which vaults are not all here yet, until they are", async () => {
    const t = await twoVaults();
    const load = t.store.load(t.vaults, t.trust);
    const shown = { state: "ready", vaults: t.vaults, refused: [], people: [] };
    const deps = exportDeps(
      { auditAction: async () => true },
      t.w.c.session,
      { shown: () => shown } as never,
      { stored: t.store.entries, ...t.store.gaps },
    );
    const unready = () => {
      flush();
      return deps.unready?.();
    };
    expect(unready()).toEqual(t.vaults.map((v) => v.idText));
    await vi.waitFor(() => expect(unready()).toEqual([t.second]));
    t.release();
    await load;
    expect(unready()).toEqual([]);
  });
});
