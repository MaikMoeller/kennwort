import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { expect, it, vi } from "vitest";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { login } from "./entry-store-move.test-kit.ts";

// P-11 beside a write on its way: the key change writes what is stored, and never what another
// write of this device then reports as not saved

const setup = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro");
  const loaded = await loadVaults(w.api, w.c.session);
  if (!made.ok || !loaded.ok) throw new Error("no vault");
  const { vaults, trust } = loaded.value;
  const inner = memoryServer();
  const net: { hold?: Promise<void> | undefined; epoch: number; held: number } = {
    epoch: 0,
    held: 0,
  };
  // Like the real server it takes no version of an epoch before the vault's current one
  const server: SyncServer = {
    pull: async () => inner.pull(),
    push: async (record) => {
      if (net.hold) {
        net.held += 1;
        await net.hold;
      }
      const id = encodeBytes(record.entryId);
      if (record.epoch < net.epoch)
        return { ok: false, current: inner.pull().find((r) => encodeBytes(r.entryId) === id) };
      return inner.push(record);
    },
  };
  const store = createEntryStore(() => server, w.c.session);
  await store.load(vaults, trust);
  const bank = await store.save(made.value, login("Sparkasse"));
  if (!bank.ok) throw new Error(bank.error);
  const renewed = vaults.map((v) => ({
    ...v,
    ring: { ...v.ring, epoch: 1, vaultKey: new Uint8Array(32).fill(0x66) },
    older: [v.ring],
    log: { ...v.log, epoch: 1 },
  }));
  const titles = async () => {
    const other = createEntryStore(() => inner, w.c.session);
    await other.load(renewed, trust);
    flush();
    return other.entries().map((e) => e.content.title);
  };
  return { vault: made.value, store, net, bank: bank.value, renewed, trust, titles };
};

it("takes along neither a change nor a new entry that is then told as not saved", async () => {
  const s = await setup();
  const { promise, resolve } = Promise.withResolvers<void>();
  s.net.hold = promise;
  const change = s.store.save(s.vault, login("Geändert"), s.bank);
  const added = s.store.save(s.vault, login("Neu"));
  await vi.waitFor(() => expect(s.net.held).toBe(2));
  await s.store.load(s.renewed, s.trust);
  s.net.hold = undefined;
  s.net.epoch = 1;
  expect((await s.store.rotate(s.vault)).ok).toBe(true);
  resolve();
  expect([(await change).ok, (await added).ok]).toEqual([false, false]);
  expect(await s.titles()).toEqual(["Sparkasse"]);
  // Tried again they are saved, under the new key
  expect((await s.store.save(s.vault, login("Geändert"), s.bank)).ok).toBe(true);
  expect(await s.titles()).toEqual(["Geändert"]);
});
