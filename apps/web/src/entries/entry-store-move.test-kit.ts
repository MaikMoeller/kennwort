// Two vaults with entries that move between them (issue 176), on servers a test can take down
import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { type EntryContent, encodeBytes, memoryServer, type SyncServer } from "@kennwort/core";
import { passkeyContent } from "@kennwort/core/webauthn";
import { flush } from "solid-js";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { loginContent } from "./entries.test-kit.ts";

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
export const login = (title: string): EntryContent => ({
  ...loginContent({ title, username: "jonas", password: "Neu-2027!", website: "" }, names), // i18n-ignore: sample data
  tags: ["Bank", "Büro"], // i18n-ignore: sample data
  favorite: true,
  history: [{ fieldId: "password", value: "Alt-2026!", replacedAt: 1_800_000_000 }],
});
export const passkey = passkeyContent({
  rpId: "portal.weber-haustechnik.test",
  rpName: "Großhandel Portal", // i18n-ignore: sample data
  username: "jonas.weber",
  displayName: "Jonas Weber",
  userHandle: new Uint8Array(8).fill(7),
  credentialId: new Uint8Array(16).fill(9),
  key: new Uint8Array(32).fill(3),
});

/** One memory server per vault; `down` names vaults whose server does not answer */
const servers = () => {
  const byVault = new Map<string, ReturnType<typeof memoryServer>>();
  const down = new Set<string>();
  const serverFor: ServerFor = (_token, vaultId) => {
    const key = encodeBytes(vaultId);
    const real = byVault.get(key) ?? memoryServer();
    byVault.set(key, real);
    const failing = () => {
      throw new TypeError("Failed to fetch");
    };
    const server: SyncServer = {
      pull: async () => (down.has(key) ? failing() : real.pull()),
      push: async (record) => (down.has(key) ? failing() : real.push(record)),
      versions: async (entryId) => real.versions(entryId),
    };
    return server;
  };
  /** Holds the next push to the vault, whose server someone asked before; `sent` once it is there */
  const holdNextPush = (vault: string) => {
    const real = byVault.get(vault);
    if (!real) throw new Error("no server");
    const { push } = real;
    const gate = Promise.withResolvers<void>();
    const sent = Promise.withResolvers<void>();
    real.push = (async (record: Parameters<typeof push>[0]) => {
      real.push = push;
      sent.resolve();
      await gate.promise;
      return push(record);
    }) as unknown as typeof push;
    return { sent: sent.promise, release: gate.resolve };
  };
  return { serverFor, byVault, down, holdNextPush };
};

/** Jonas with the vaults Büro and Buchhaltung; Sparkasse, Telekom and a passkey lie in Büro */
export const twoVaults = async () => {
  const w = await jonasWithVaults();
  const buero = await newVault(w.api, w.c.session, "Büro"); // i18n-ignore: sample data
  const books = await newVault(w.api, w.c.session, "Buchhaltung");
  if (!buero.ok || !books.ok) throw new Error("no vaults");
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const s = servers();
  const open = async (vaults = loaded.value.vaults) => {
    const store = createEntryStore(s.serverFor, w.c.session);
    await store.load(vaults, loaded.value.trust);
    flush();
    return store;
  };
  const store = await open();
  const ids: string[] = [];
  for (const content of [login("Sparkasse"), login("Telekom"), passkey]) {
    const saved = await store.save(buero.value, content);
    if (!saved.ok) throw new Error(saved.error);
    ids.push(saved.value);
  }
  const [bank = "", telekom = "", key = ""] = ids;
  /** The entries of a vault as a store shows them, by title */
  const inVault = (of: typeof store, vault: string) => {
    flush();
    return of
      .entries()
      .filter((e) => e.vaultIdText === vault)
      .map((e) => e.content.title)
      .sort();
  };
  const readOnly = (vault: string) =>
    loaded.value.vaults.map((v) => (v.idText === vault ? { ...v, role: "read" as const } : v));
  return {
    ...s,
    store,
    open,
    inVault,
    readOnly,
    buero: buero.value,
    books: books.value,
    bank,
    telekom,
    key,
  };
};
