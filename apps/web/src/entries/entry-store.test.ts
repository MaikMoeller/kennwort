import { loginOf, shown } from "@kennwort/client/entries/entries.ts";
import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
const sparkasse = {
  title: " Sparkasse ",
  username: "jonas@weber-haustechnik.de",
  password: "Rohr-Ventil-2026!",
  website: " https://sparkasse.de ",
};

/** One memory server per vault, shared by every store: as two devices share the real server */
const servers = () => {
  const byVault = new Map<string, SyncServer>();
  const serverFor: ServerFor = (_token, vaultId) => {
    const key = encodeBytes(vaultId);
    const server = byVault.get(key) ?? memoryServer();
    byVault.set(key, server);
    return server;
  };
  return { serverFor, byVault };
};

// K-306 part 1: Jonas saves the Sparkasse login in Büro; another device of his reads it back
const buero = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro");
  if (!made.ok) throw new Error(made.error);
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  return { ...w, loaded: loaded.value, vaultIdText: made.value };
};

describe("entry store", () => {
  // #181: the server's limits reach the page as errors of their own, not as "unreachable"
  it.each(["too-large", "versions", "storage"] as const)(
    "says that the server refused an entry as %s, and keeps it queued",
    async (refused) => {
      const w = await buero();
      const full: ServerFor = () => ({
        ...memoryServer(),
        push: () => ({ ok: false, refused }),
      });
      const store = createEntryStore(full, w.c.session);
      await store.load(w.loaded.vaults, w.loaded.trust);
      const saved = await store.save(w.vaultIdText, loginContent(sparkasse, names));
      expect(saved).toEqual({ ok: false, error: refused });
    },
  );

  it("saves a login and shows it, trimmed, to a second device of the same account", async () => {
    const w = await buero();
    const { serverFor } = servers();
    const phone = createEntryStore(serverFor, w.c.session);
    await phone.load(w.loaded.vaults, w.loaded.trust);
    const saved = await phone.save(w.vaultIdText, loginContent(sparkasse, names));
    if (!saved.ok) throw new Error(saved.error);
    const laptop = createEntryStore(serverFor, w.c.session);
    await laptop.load(w.loaded.vaults, w.loaded.trust);
    flush();
    const [entry] = laptop.entries();
    expect(entry && shown(entry)).toMatchObject({
      id: saved.value,
      title: "Sparkasse",
      username: "jonas@weber-haustechnik.de",
      password: "Rohr-Ventil-2026!",
      website: "https://sparkasse.de",
      vault: w.vaultIdText,
    });
  });

  it("changes an entry as its next version and keeps fields it does not know", async () => {
    const w = await buero();
    const { serverFor } = servers();
    const store = createEntryStore(serverFor, w.c.session);
    await store.load(w.loaded.vaults, w.loaded.trust);
    const extra = { id: "pin", name: "PIN", value: "4711", kind: "secret" as const };
    const first = loginContent(sparkasse, names);
    const saved = await store.save(w.vaultIdText, { ...first, fields: [...first.fields, extra] });
    if (!saved.ok) throw new Error(saved.error);
    flush();
    const [entry] = store.entries();
    if (!entry) throw new Error("no entry");
    const changed = loginContent(
      { ...loginOf(entry.content), password: "Neu-2027!" },
      names,
      entry.content,
    );
    expect(await store.save(w.vaultIdText, changed, saved.value)).toEqual({
      ok: true,
      value: saved.value,
      content: changed,
    });
    flush();
    const [after] = store.entries();
    expect(after?.version).toBe(2);
    expect(after && loginOf(after.content).password).toBe("Neu-2027!");
    expect(after?.content.fields.find((f) => f.id === "pin")?.value).toBe("4711");
  });

  it("refuses a record whose content the server swapped, and saves nothing for a reader", async () => {
    const w = await buero();
    const { serverFor, byVault } = servers();
    const store = createEntryStore(serverFor, w.c.session);
    await store.load(w.loaded.vaults, w.loaded.trust);
    await store.save(w.vaultIdText, loginContent(sparkasse, names));
    const server = byVault.get(w.vaultIdText);
    if (!server) throw new Error("no server");
    const lying: SyncServer = {
      push: server.push,
      pull: async () => (await server.pull()).map((r) => ({ ...r, version: r.version + 1 })),
    };
    const other = createEntryStore(() => lying, w.c.session);
    await other.load(w.loaded.vaults, w.loaded.trust);
    flush();
    expect(other.entries()).toEqual([]);
    expect(other.refused().map((r) => r.error)).toEqual(["bad-signature"]);
    expect([...other.gaps.unread().values()]).toEqual([1]);
    const reader = w.loaded.vaults.map((v) => ({ ...v, role: "read" as const }));
    const readOnly = createEntryStore(serverFor, w.c.session);
    await readOnly.load(reader, w.loaded.trust);
    expect(await readOnly.save(w.vaultIdText, loginContent(sparkasse, names))).toEqual({
      ok: false,
      error: "read-only",
    });
  });

  it("keeps a change queued when the server does not answer", async () => {
    const w = await buero();
    const down: SyncServer = {
      push: async () => {
        throw new Error("offline");
      },
      pull: async () => {
        throw new Error("offline");
      },
    };
    const store = createEntryStore(() => down, w.c.session);
    await store.load(w.loaded.vaults, w.loaded.trust);
    expect(await store.save(w.vaultIdText, loginContent(sparkasse, names))).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(await store.save("unknown", loginContent(sparkasse, names))).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  // Review of #273: an empty list may only say „nothing to do“ where every vault answered
  it("tells a vault that gave no answer from an empty one, until it answers", async () => {
    const w = await buero();
    const inner = memoryServer();
    const net = { down: true };
    const server: SyncServer = {
      push: (record) => inner.push(record),
      pull: async () => {
        if (net.down) throw new TypeError("Failed to fetch");
        return inner.pull();
      },
    };
    const store = createEntryStore(() => server, w.c.session);
    expect(store.incomplete()).toBe(false);
    await store.load(w.loaded.vaults, w.loaded.trust);
    flush();
    expect(store.incomplete()).toBe(true);
    net.down = false;
    await store.load(w.loaded.vaults, w.loaded.trust);
    flush();
    expect(store.incomplete()).toBe(false);
    // What it answered once stays known: a later pull that fails leaves nothing out
    await store.save(w.vaultIdText, loginContent(sparkasse, names));
    net.down = true;
    await store.load(w.loaded.vaults, w.loaded.trust);
    flush();
    expect(store.entries()).toHaveLength(1);
    expect(store.incomplete()).toBe(false);
  });

  // Issue 199: the form says „nicht gespeichert“ and keeps what was typed, so the change must not
  // go out later with another save, behind the back of whoever then pressed „Verwerfen“
  it("leaves nothing queued when the form's save does not reach the server", async () => {
    const w = await buero();
    const inner = memoryServer();
    let down = false;
    const server: SyncServer = {
      pull: async () => {
        if (down) throw new TypeError("Failed to fetch");
        return inner.pull();
      },
      push: async (record) => {
        if (down) throw new TypeError("Failed to fetch");
        return inner.push(record);
      },
    };
    const store = createEntryStore(() => server, w.c.session);
    await store.load(w.loaded.vaults, w.loaded.trust);
    const first = await store.save(w.vaultIdText, loginContent(sparkasse, names));
    if (!first.ok) throw new Error(first.error);
    down = true;
    const changed = loginContent({ ...sparkasse, password: "verworfen" }, names);
    expect(await store.save(w.vaultIdText, changed, first.value)).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(await store.save(w.vaultIdText, loginContent(sparkasse, names))).toEqual({
      ok: false,
      error: "unreachable",
    });
    down = false;
    // Back online, another entry is saved: neither the change nor the new entry rides along
    const datev = await store.save(
      w.vaultIdText,
      loginContent({ ...sparkasse, title: "DATEV" }, names),
    );
    expect(datev.ok).toBe(true);
    const laptop = createEntryStore(() => server, w.c.session);
    await laptop.load(w.loaded.vaults, w.loaded.trust);
    flush();
    expect(
      laptop
        .entries()
        .map((e) => [e.content.title, loginOf(e.content).password])
        .sort(),
    ).toEqual([
      ["DATEV", "Rohr-Ventil-2026!"],
      ["Sparkasse", "Rohr-Ventil-2026!"],
    ]);
  });

  it("keeps a change that is on its way while the form's save fails", async () => {
    const w = await buero();
    const inner = memoryServer();
    let down = false;
    let hold: Promise<void> | undefined;
    const server: SyncServer = {
      pull: async () => {
        if (down) throw new TypeError("Failed to fetch");
        return inner.pull();
      },
      push: async (record) => {
        await hold;
        if (down) throw new TypeError("Failed to fetch");
        return inner.push(record);
      },
    };
    const store = createEntryStore(() => server, w.c.session);
    await store.load(w.loaded.vaults, w.loaded.trust);
    const first = await store.save(w.vaultIdText, loginContent(sparkasse, names));
    if (!first.ok) throw new Error(first.error);
    const starred = { ...loginContent(sparkasse, names), favorite: true };
    const { promise, resolve } = Promise.withResolvers<void>();
    hold = promise;
    const favorite = store.save(w.vaultIdText, starred, first.value);
    await new Promise((r) => setTimeout(r, 0));
    down = true;
    const changed = { ...starred, title: "Verworfen" };
    expect((await store.save(w.vaultIdText, changed, first.value)).ok).toBe(false);
    down = false;
    resolve();
    expect((await favorite).ok).toBe(true);
    expect(
      (await store.save(w.vaultIdText, loginContent({ ...sparkasse, title: "DATEV" }, names))).ok,
    ).toBe(true);
    const laptop = createEntryStore(() => server, w.c.session);
    await laptop.load(w.loaded.vaults, w.loaded.trust);
    flush();
    const entry = laptop.entries().find((e) => e.idText === first.value);
    expect([entry?.content.title, entry?.content.favorite]).toEqual(["Sparkasse", true]);
  });

  // Self-check of issue 199: „now or not at all“ also when the server answers and refuses
  it("leaves nothing queued when the server answers the form's save with a refusal", async () => {
    const w = await buero();
    const inner = memoryServer();
    let refusing = true;
    const server: SyncServer = {
      pull: () => inner.pull(),
      push: (record) => (refusing ? { ok: false, current: undefined } : inner.push(record)),
    };
    const store = createEntryStore(() => server, w.c.session);
    await store.load(w.loaded.vaults, w.loaded.trust);
    const refused = loginContent({ ...sparkasse, title: "Abgelehnt" }, names);
    expect(await store.save(w.vaultIdText, refused)).toEqual({ ok: false, error: "not-saved" });
    expect(await store.save(w.vaultIdText, refused)).toEqual({ ok: false, error: "not-saved" });
    refusing = false;
    expect(
      (await store.save(w.vaultIdText, loginContent({ ...sparkasse, title: "DATEV" }, names))).ok,
    ).toBe(true);
    const laptop = createEntryStore(() => server, w.c.session);
    await laptop.load(w.loaded.vaults, w.loaded.trust);
    flush();
    expect(laptop.entries().map((e) => e.content.title)).toEqual(["DATEV"]);
  });
});
