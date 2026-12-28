import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import {
  type EntryContent,
  type EntryRecord,
  encodeBytes,
  idKey,
  memoryServer,
  type StoredVersion,
  type SyncServer,
} from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

// Issue 194: the history of an entry shows every version this device can open, with the server's
// time and who signed it, and restoring one writes it as the next version; what a server makes up
// or changes is not shown (P-09), and a reader sees the history but writes nothing

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const login = (password: string, base?: EntryContent) =>
  loginContent({ title: "Sparkasse", username: "jonas", password, website: "" }, names, base);

/** The vault's server; `lie` rewrites what the history of an entry returns */
const vaultServer = () => {
  const real = memoryServer();
  let lie: ((versions: StoredVersion[]) => StoredVersion[]) | undefined;
  const server: SyncServer = {
    pull: async () => real.pull(),
    push: async (record) => real.push(record),
    versions: async (entryId) => real.versions(entryId),
    history: async (entryId) => (lie ? lie(real.history(entryId)) : real.history(entryId)),
  };
  const serverFor: ServerFor = () => server;
  return {
    real,
    serverFor,
    lieWith: (rewrite: typeof lie) => {
      lie = rewrite;
    },
  };
};

/** Jonas saved Sparkasse three times in Büro; a laptop of his opens the same vault */
const buero = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro");
  if (!made.ok) throw new Error(made.error);
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const servers = vaultServer();
  const open = async (vaults = loaded.value.vaults) => {
    const store = createEntryStore(servers.serverFor, w.c.session);
    await store.load(vaults, loaded.value.trust);
    flush();
    return store;
  };
  const phone = await open();
  const first = login("Rohr-Ventil-2026!");
  const saved = await phone.save(made.value, first);
  if (!saved.ok) throw new Error("not saved");
  const second = login("Neu-2027!", {
    ...first,
    history: [{ fieldId: "password", value: "Rohr-Ventil-2026!", replacedAt: 1_800_000_000 }],
  });
  const changed = await phone.save(made.value, { ...second, favorite: true }, saved.value);
  if (!changed.ok) throw new Error("not changed");
  const readers = loaded.value.vaults.map((v) => ({ ...v, role: "read" as const }));
  return {
    ...servers,
    me: w.c.session.opened()?.accountId as Uint8Array,
    vault: made.value,
    phone,
    entry: saved.value,
    first,
    second,
    open,
    readers,
  };
};

const passwordOf = (content: EntryContent) =>
  content.fields.find((f) => f.id === "password")?.value;

/** The seal of a version as the history shows it: what the screen hands back to restore it */
const sealOf = async (
  store: Awaited<ReturnType<typeof buero>>["phone"],
  vault: string,
  entry: string,
  version: number,
) => {
  const listed = await store.history(vault, entry);
  return (listed.ok && listed.value.versions.find((v) => v.version === version)?.seal) || "none";
};

describe("the history of an entry", () => {
  it("lists every version newest first, with who signed it and the server's time", async () => {
    const w = await buero();
    const listed = await w.phone.history(w.vault, w.entry);
    if (!listed.ok) throw new Error(listed.error);
    expect(listed.value.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(listed.value.versions.map((v) => passwordOf(v.content))).toEqual([
      "Neu-2027!",
      "Rohr-Ventil-2026!",
    ]);
    for (const version of listed.value.versions) {
      expect(idKey(version.author)).toBe(idKey(w.me));
      expect(version.storedAt).toBeGreaterThan(1_700_000_000_000);
    }
    expect(listed.value.withoutKey).toBe(0);
  });

  it("is the same on another device of the account", async () => {
    const w = await buero();
    const laptop = await w.open();
    const listed = await laptop.history(w.vault, w.entry);
    expect(listed.ok && listed.value.versions.map((v) => v.version)).toEqual([2, 1]);
  });

  it("says unreachable for an entry or vault it does not know, and keeps nothing to show", async () => {
    const w = await buero();
    expect(await w.phone.history("unknown", w.entry)).toEqual({ ok: false, error: "unreachable" });
    expect(await w.phone.history(w.vault, "short")).toEqual({ ok: false, error: "unreachable" });
    const none = await w.phone.history(w.vault, encodeBytes(new Uint8Array(16).fill(9)));
    expect(none).toEqual({ ok: true, value: { versions: [], withoutKey: 0 } });
  });

  it("restores nothing in a vault or of an entry it does not know", async () => {
    const w = await buero();
    expect(await w.phone.restoreVersion("unknown", w.entry, 1, "s")).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(await w.phone.restoreVersion(w.vault, "short", 1, "s")).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  it("does not show a version whose signature was changed", async () => {
    const w = await buero();
    w.lieWith((versions) =>
      versions.map(({ record, storedAt }) =>
        record.version === 1
          ? { record: { ...record, signature: record.signature.map((b) => b ^ 1) }, storedAt }
          : { record, storedAt },
      ),
    );
    const listed = await w.phone.history(w.vault, w.entry);
    expect(listed.ok && listed.value.versions.map((v) => v.version)).toEqual([2]);
  });

  it("does not show a version whose content was exchanged for another entry's", async () => {
    const w = await buero();
    const other = await w.phone.save(w.vault, { ...w.first, title: "Telekom" });
    if (!other.ok) throw new Error("not saved");
    const telekom = w.real
      .pull()
      .find((r) => encodeBytes(r.entryId) === other.value) as EntryRecord;
    // Version 2 carries the content of another entry's record, under a signature that no longer fits
    w.lieWith((versions) =>
      versions.map(({ record, storedAt }) =>
        record.version === 2
          ? {
              record: { ...record, content: telekom.content, entryKey: telekom.entryKey },
              storedAt,
            }
          : { record, storedAt },
      ),
    );
    const listed = await w.phone.history(w.vault, w.entry);
    expect(listed.ok && listed.value.versions.map((v) => v.version)).toEqual([1]);
  });

  it("shows nothing of another entry's records or of a repeated version", async () => {
    const w = await buero();
    const other = await w.phone.save(w.vault, { ...w.first, title: "Telekom" });
    if (!other.ok) throw new Error("not saved");
    const alien = w.real.pull().find((r) => encodeBytes(r.entryId) === other.value) as EntryRecord;
    w.lieWith((versions) => [
      { record: alien, storedAt: 5 },
      ...versions,
      ...versions.map(({ record }) => ({ record, storedAt: Number.NaN })),
    ]);
    const listed = await w.phone.history(w.vault, w.entry);
    if (!listed.ok) throw new Error(listed.error);
    expect(listed.value.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(listed.value.versions.every((v) => v.storedAt !== undefined && v.storedAt > 5)).toBe(
      true,
    );
    // The first of a repeated version is the one shown, so the server's order decides nothing here
  });
});

describe("restoring an earlier version", () => {
  it("writes it as the next version, keeps every version before it and shows on other devices", async () => {
    const w = await buero();
    const laptop = await w.open();
    expect(
      await w.phone.restoreVersion(w.vault, w.entry, 1, await sealOf(w.phone, w.vault, w.entry, 1)),
    ).toEqual({ ok: true, value: w.entry });
    const kept = await w.phone.history(w.vault, w.entry);
    if (!kept.ok) throw new Error(kept.error);
    expect(kept.value.versions.map((v) => [v.version, passwordOf(v.content)])).toEqual([
      [3, "Rohr-Ventil-2026!"],
      [2, "Neu-2027!"],
      [1, "Rohr-Ventil-2026!"],
    ]);
    await laptop.pullVault(w.vault);
    flush();
    const seen = laptop.entries().find((e) => e.idText === w.entry);
    expect(seen?.version).toBe(3);
    expect(passwordOf(seen?.content as EntryContent)).toBe("Rohr-Ventil-2026!");
  });

  it("keeps the earlier passwords and adds the one it replaces", async () => {
    const w = await buero();
    await w.phone.restoreVersion(w.vault, w.entry, 1, await sealOf(w.phone, w.vault, w.entry, 1));
    const entry = w.phone.entries().find((e) => e.idText === w.entry);
    expect(entry?.content.history).toEqual([
      { fieldId: "password", value: "Rohr-Ventil-2026!", replacedAt: 1_800_000_000 },
      { fieldId: "password", value: "Neu-2027!", replacedAt: expect.any(Number) },
    ]);
    // In seconds, as the entry's history counts: now, not 0 and not milliseconds
    const replacedAt = entry?.content.history[1]?.replacedAt ?? 0;
    expect(Math.abs(replacedAt - Date.now() / 1000)).toBeLessThan(120);
    // The restored version is the old content otherwise: the favorite star of version 2 is gone
    expect(entry?.content.favorite).toBe(false);
  });

  it("restores the same version again and again, each as a new version", async () => {
    const w = await buero();
    const seal = await sealOf(w.phone, w.vault, w.entry, 1);
    await w.phone.restoreVersion(w.vault, w.entry, 1, seal);
    await w.phone.restoreVersion(w.vault, w.entry, 1, seal);
    const listed = await w.phone.history(w.vault, w.entry);
    expect(listed.ok && listed.value.versions.map((v) => v.version)).toEqual([4, 3, 2, 1]);
  });

  it("writes nothing for a version that does not open", async () => {
    const w = await buero();
    const seal = await sealOf(w.phone, w.vault, w.entry, 1);
    expect(await w.phone.restoreVersion(w.vault, w.entry, 7, seal)).toEqual({
      ok: false,
      error: "not-saved",
    });
    w.lieWith((versions) =>
      versions.map(({ record, storedAt }) => ({
        record: { ...record, signature: record.signature.map((b) => b ^ 1) },
        storedAt,
      })),
    );
    expect(await w.phone.restoreVersion(w.vault, w.entry, 1, seal)).toEqual({
      ok: false,
      error: "not-saved",
    });
    expect(w.real.pull().map((r) => r.version)).toEqual([2]);
  });

  it("writes nothing where the entry moved on and this device has not seen it yet", async () => {
    const w = await buero();
    const laptop = await w.open();
    const seal = await sealOf(laptop, w.vault, w.entry, 1);
    // The phone writes version 3 meanwhile: the laptop still knows version 2, and merging its
    // restore with version 3 would be a write nobody looked at (and could drop change marks)
    const third = login("Dritte-2028!", w.second);
    expect((await w.phone.save(w.vault, third, w.entry)).ok).toBe(true);
    expect(await laptop.restoreVersion(w.vault, w.entry, 1, seal)).toEqual({
      ok: false,
      error: "changed",
    });
    expect(w.real.pull().map((r) => r.version)).toEqual([3]);
  });

  it("writes nothing where the entry is two versions on, with the very fields restored", async () => {
    const w = await buero();
    const laptop = await w.open();
    const seal = await sealOf(laptop, w.vault, w.entry, 1);
    // Another device changes the entry and then back to the old fields: the laptop's restore would
    // say it is done, with the entry as it wants it, but it wrote nothing and is two versions behind
    const third = login("Dritte-2028!", w.second);
    expect((await w.phone.save(w.vault, third, w.entry)).ok).toBe(true);
    expect((await w.phone.save(w.vault, login("Rohr-Ventil-2026!", third), w.entry)).ok).toBe(true);
    expect(await laptop.restoreVersion(w.vault, w.entry, 1, seal)).toEqual({
      ok: false,
      error: "changed",
    });
  });

  it("says nothing is restored where another device wrote the next version with the same fields", async () => {
    const w = await buero();
    const renamed = { ...w.second, favorite: true, title: "Falsch benannt" };
    expect((await w.phone.save(w.vault, renamed, w.entry)).ok).toBe(true);
    const laptop = await w.open();
    const seal = await sealOf(laptop, w.vault, w.entry, 2);
    // The phone writes version 4 meanwhile, fields untouched: the restore of the old title is dropped
    expect((await w.phone.save(w.vault, { ...renamed, favorite: false }, w.entry)).ok).toBe(true);
    expect(await laptop.restoreVersion(w.vault, w.entry, 2, seal)).toEqual({
      ok: false,
      error: "changed",
    });
    expect(w.real.pull().map((r) => r.version)).toEqual([4]);
  });

  it("says gone when the entry is deleted for good between the look and the write", async () => {
    const w = await buero();
    const seal = await sealOf(w.phone, w.vault, w.entry, 1);
    const entryId = w.real.pull()[0]?.entryId as Uint8Array;
    const before = w.real.history(entryId);
    expect((await w.phone.purgeEntry(w.vault, w.entry)).ok).toBe(true);
    // A server that still lists what it listed before the deletion: the device knows better
    w.lieWith(() => before);
    expect(await w.phone.restoreVersion(w.vault, w.entry, 1, seal)).toEqual({
      ok: false,
      error: "gone",
    });
    expect(w.real.pull().map((r) => r.version)).toEqual([3]);
  });

  it("finds nothing to restore once the entry is deleted for good", async () => {
    const w = await buero();
    const seal = await sealOf(w.phone, w.vault, w.entry, 1);
    expect((await w.phone.purgeEntry(w.vault, w.entry)).ok).toBe(true);
    expect(await w.phone.restoreVersion(w.vault, w.entry, 1, seal)).toEqual({
      ok: false,
      error: "not-saved",
    });
  });

  it("lets a reader see the history but not restore", async () => {
    const w = await buero();
    const reader = await w.open(w.readers);
    const listed = await reader.history(w.vault, w.entry);
    expect(listed.ok && listed.value.versions.map((v) => v.version)).toEqual([2, 1]);
    expect(await reader.restoreVersion(w.vault, w.entry, 1, "any")).toEqual({
      ok: false,
      error: "read-only",
    });
    expect(w.real.pull().map((r) => r.version)).toEqual([2]);
  });
});
