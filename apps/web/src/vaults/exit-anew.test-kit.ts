// Leaving, seen by a device that starts anew (#320): Anna wrote entries of Büro last, and Jonas
// opens Kennwort on a device that holds nothing in memory, so every version has to count by the
// log as it now stands.

import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults } from "@kennwort/client/vaults/vaults.ts";
import {
  type EntryContent,
  encodeBytes,
  type LogEntry,
  type SyncServer,
  sealRecord,
} from "@kennwort/core";
import { expect } from "vitest";
import type { LocalCopy } from "../offline/local-copy.ts";
import { sparkasseLogin } from "../shares/shares.test-kit.ts";
import type { annaInBuero } from "./exit.test-kit.ts";
import { catchUp, type ExitDeps } from "./exit.ts";

export type World = Awaited<ReturnType<typeof annaInBuero>>;

const NEW_PASSWORD = "Anna-2026!";
const HER_ENTRY = { ...sparkasseLogin, title: "Lieferant" }; // i18n-ignore: test data
const herEntryId = new Uint8Array(16).fill(0x5a);

const server = (w: World) => w.syncOf(w.vault.ring.vaultId);

/** Anna's client pushes this version, sealed under the first epoch's key, which she still knows */
const annaPushes = async (w: World, id: Uint8Array, version: number, content: EntryContent) => {
  const vault = w.vaultOf();
  const { accountId, keyBlock } = w.anna.account;
  const author = { id: accountId, edSecretKey: keyBlock.ed.secretKey };
  const record = sealRecord(author, vault.ring, id, version, content, vault.log.hash);
  expect((await server(w).push(record)).ok).toBe(true);
};

/** Anna writes the next version of the Sparkasse login with this password */
export const annaChanges = async (w: World, password: string) => {
  const records = await server(w).pull();
  const before = records.find((r) => encodeBytes(r.entryId) === w.entryIdText);
  if (!before) throw new Error("no entry");
  const fields = sparkasseLogin.fields.map((f) =>
    f.kind === "secret" ? { ...f, value: password } : f,
  );
  await annaPushes(w, before.entryId, before.version + 1, { ...sparkasseLogin, fields });
};

/** Anna adds an entry of her own and gives the Sparkasse login a new password */
export const annaWroteLast = async (w: World) => {
  await annaPushes(w, herEntryId, 1, HER_ENTRY);
  await annaChanges(w, NEW_PASSWORD);
};

/** Lets this many writes through, then the device is gone: nothing reaches the server any more */
export const cutAfter = (writes: number) => {
  const sent = { count: 0 };
  return () => ++sent.count <= writes;
};

/** Jonas on a device with nothing in memory; `reaches` says whether a write still goes out */
export const freshDevice = (w: World, reaches = () => true, copy?: LocalCopy) => {
  const store = createEntryStore(
    (_token, vaultId): SyncServer => {
      const real = w.syncOf(vaultId);
      const push: SyncServer["push"] = async (...args) => {
        if (!reaches()) throw new Error("offline");
        return real.push(...args);
      };
      return { ...real, push };
    },
    w.c.session,
    copy,
  );
  const reload = async () => {
    const loaded = await loadVaults(w.api, w.c.session);
    if (!loaded.ok) throw new Error(loaded.error);
    await store.load(loaded.value.vaults, loaded.value.trust);
    return loaded.value;
  };
  const { rotate, behind, resave, restore, restorable } = store;
  const append = w.deps.api.appendLog;
  const deps: ExitDeps = {
    ...w.deps,
    api: {
      ...w.deps.api,
      appendLog: async (token, entry: LogEntry, ...rest) =>
        reaches() ? append(token, entry, ...rest) : "unreachable",
    },
  };
  return { store, reload, deps, exits: { reload, rotate, behind, resave, restore, restorable } };
};
type FreshDevice = ReturnType<typeof freshDevice>;

/** Opens Kennwort a few times, each with its catch-up as the app starts it after a load */
export const openRepeatedly = async (device: FreshDevice) => {
  const tried = new Set<string>();
  for (const _ of [1, 2, 3, 4])
    await catchUp(device.deps, device.exits, await device.reload(), tried);
  return device.reload();
};

/** Both entries are there, each in the version Anna wrote last */
export const expectNothingLost = (store: FreshDevice["store"]) => {
  const shown = store.entries().map(({ content }) => ({
    title: content.title,
    password: content.fields.find((f) => f.kind === "secret")?.value,
  }));
  const before = HER_ENTRY.fields.find((f) => f.kind === "secret")?.value;
  expect(shown.toSorted((a, b) => a.title.localeCompare(b.title))).toEqual([
    { title: HER_ENTRY.title, password: before },
    { title: sparkasseLogin.title, password: NEW_PASSWORD },
  ]);
};
