/**
 * The made-up account of the interface's load test: set up, filled and signed by the code the web
 * app runs (session, vaults, entry store), over the server's real API. Every entry is encrypted,
 * signed and sent on its own, as from an import.
 */
import { createEntryStore, httpServerFor } from "@kennwort/client/entries/entry-store.ts";
import { createApi } from "@kennwort/client/session/api.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { createSession } from "../../src/session/session.ts";
import type { VaultPlan } from "./entries.ts";

export const PASSPHRASE = "Pumpe Kessel Rohr Ventil";
/** Where the web app remembers its account (src/session/device.ts) */
export const DEVICE_KEY = "kennwort-device";

const memoryStorage = () => {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
};

const fail = (step: string): never => {
  throw new Error(`seeding failed: ${step}`);
};

/** Fills the server at `baseUrl`; gives what a browser needs in its storage to know the account */
export const seedAccount = async (baseUrl: string, setupCode: string, plans: VaultPlan[]) => {
  const send = ((path: string, init?: RequestInit) =>
    fetch(new URL(path, baseUrl), init)) as typeof fetch;
  const api = createApi(send, new URL(baseUrl).origin);
  const storage = memoryStorage();
  const session = createSession({ api, storage });
  const names = { company: "Weber Haustechnik", owner: "Jonas Weber" };
  const made = await session.setUp(setupCode, PASSPHRASE, names);
  if (!made.ok) return fail(`setup (${made.error})`);
  const targets: { id: string; plan: VaultPlan }[] = [];
  for (const plan of plans) {
    const created = await newVault(api, session, plan.name, plan.personal);
    targets.push({ id: created.ok ? created.value : fail(`vault (${created.error})`), plan });
  }
  const loaded = await loadVaults(api, session);
  if (!loaded.ok) return fail(`vaults (${loaded.error})`);
  const store = createEntryStore(httpServerFor(api.syncFetch), session);
  await store.load(loaded.value.vaults, loaded.value.trust);
  await Promise.all(
    targets.map(async ({ id, plan }) => {
      const writes = plan.entries.map((content) => ({ kind: "new" as const, content }));
      const saved = await store.saveImport(id, writes);
      if (!saved.ok || saved.value.unsaved > 0) fail(`entries of ${plan.name}`);
    }),
  );
  session.lock();
  return storage.getItem(DEVICE_KEY) ?? fail("device");
};
