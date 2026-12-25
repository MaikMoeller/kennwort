import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";
import { pullingStore } from "./entries-wiring.tsx";

// Issue #339: an import sends several entries at once. If one of its requests gets no answer, the
// whole step is over, and the app then shows all that the server has of it
const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const login = (title: string) =>
  loginContent({ title, username: "jonas", password: "Rohr-Ventil-2026!", website: "" }, names);
const DATEV = "otpauth://totp/DATEV:jonas?secret=JBSWY3DPEHPK3PXP&issuer=DATEV";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

const gone: SyncServer = {
  pull: async () => {
    throw new Error("no connection");
  },
  push: async () => {
    throw new Error("no connection");
  },
};

const setup = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro"); // i18n-ignore: test data
  const loaded = await loadVaults(w.api, w.c.session);
  if (!made.ok || !loaded.ok) throw new Error("no vault");
  const memory = memoryServer();
  const plain: SyncServer = { pull: async () => memory.pull(), push: async (r) => memory.push(r) };
  const anna = createEntryStore(() => plain, w.c.session);
  await anna.load(loaded.value.vaults, loaded.value.trust);
  const x = await anna.save(made.value, login("DATEV"));
  if (!x.ok) throw new Error("x");
  const h = { server: plain };
  const store = pullingStore(
    () => ({ pull: () => h.server.pull(), push: (r, a) => h.server.push(r, a) }),
    w.c.session,
  );
  await store.load(loaded.value.vaults, loaded.value.trust);
  const writes: ImportWrite[] = [
    { kind: "code", entryIdText: x.value, totp: DATEV },
    { kind: "new", content: login("A") },
    { kind: "new", content: login("B") },
    { kind: "new", content: login("C") },
  ];
  const event = () =>
    void (async () => {
      const own = h.server;
      h.server = plain;
      const p = store.pullVault(made.value);
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      h.server = own;
      await p;
    })();
  const versions = () => {
    flush();
    return Object.fromEntries(store.entries().map((e) => [e.idText, e.version]));
  };
  const stored = () =>
    Object.fromEntries(memory.pull().map((r) => [encodeBytes(r.entryId), r.version]));
  return {
    loaded: loaded.value,
    session: w.c.session,
    store,
    anna,
    memory,
    h,
    plain,
    writes,
    vault: made.value,
    x: x.value,
    versions,
    stored,
    event,
  };
};

it("lost answer beside a conflict that is still being merged: the app shows what the server has", async () => {
  const t = await setup();
  let pulls = 0,
    sent = 0;
  t.h.server = {
    pull: async () => {
      const r = t.memory.pull();
      if (++pulls === 2) await wait(60);
      return r;
    },
    push: async (r) => {
      sent++;
      if (encodeBytes(r.entryId) === t.x && r.version === 2 && sent <= 4) {
        expect((await t.anna.save(t.vault, { ...login("DATEV"), favorite: true }, t.x)).ok).toBe(
          true,
        );
        t.event();
      }
      const a = t.memory.push(r);
      if (sent === 2) {
        await wait(20);
        throw new Error("lost");
      }
      return a;
    },
  };
  const saved = await t.store.saveImport(t.vault, t.writes);
  expect(saved.ok).toBe(false);
  t.h.server = t.plain;
  await wait(200);
  expect(t.versions()).toEqual(t.stored());
});
it("the pull after a conflict fails: the app shows what the server has", async () => {
  const t = await setup();
  let pulls = 0;
  t.h.server = {
    pull: async () => {
      if (++pulls === 2) {
        await wait(20);
        throw new Error("503");
      }
      return t.memory.pull();
    },
    push: async (r) => {
      if (encodeBytes(r.entryId) === t.x && r.version === 2)
        await t.anna.save(t.vault, { ...login("DATEV"), favorite: true }, t.x).then(t.event);
      else await wait(10);
      return t.memory.push(r);
    },
  };
  const saved = await t.store.saveImport(t.vault, t.writes);
  expect(saved.ok).toBe(false);
  t.h.server = t.plain;
  await wait(200);
  expect(Object.keys(t.stored())).toHaveLength(4);
  expect(t.versions()).toEqual(t.stored());
});

it("no answer after the import either: the next import asks first, and knows what is there", async () => {
  const t = await setup();
  t.h.server = {
    ...t.plain,
    push: async (r) => {
      t.memory.push(r);
      t.h.server = gone;
      throw new Error("lost");
    },
  };
  expect((await t.store.saveImport(t.vault, t.writes)).ok).toBe(false);
  await wait(50);
  // Nothing tells the app yet what became of it
  expect(t.versions()).not.toEqual(t.stored());
  expect(await t.store.settled(t.vault)).toBe(false);
  t.h.server = t.plain;
  expect(await t.store.settled(t.vault)).toBe(true);
  expect(t.versions()).toEqual(t.stored());
  // Known now, so the next one need not ask
  expect(t.store.settled(t.vault)).toBe(true);
});

it("unlocked anew and not answered since: the next import asks first as well", async () => {
  const t = await setup();
  t.h.server = gone;
  const store = pullingStore(
    () => ({ pull: () => t.h.server.pull(), push: (r) => t.h.server.push(r) }),
    t.session,
  );
  await store.load(t.loaded.vaults, t.loaded.trust);
  expect(await store.settled(t.vault)).toBe(false);
  t.h.server = t.plain;
  expect(await store.settled(t.vault)).toBe(true);
  flush();
  expect(store.entries()).toHaveLength(t.memory.pull().length);
  // A load that is answered needs no question
  await store.load(t.loaded.vaults, t.loaded.trust);
  expect(store.settled(t.vault)).toBe(true);
});
