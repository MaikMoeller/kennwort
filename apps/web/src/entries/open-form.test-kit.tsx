import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import {
  type EntryContent,
  type EntryRecord,
  encodeBytes,
  memoryServer,
  type SyncServer,
} from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { expect } from "vitest";
import type { Navigation } from "../navigation.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { createEntries } from "./entries-wiring.tsx";

// Issue #321: the form is open on one device while another one saves the same entry
const end = { dispose: () => {} };
export const closeForm = () => {
  end.dispose();
  document.body.innerHTML = "";
};
const turns = async () => {
  for (const _ of [1, 2]) {
    await new Promise((resolve) => setTimeout(resolve, 30));
    flush();
  }
};

export type Field = EntryContent["fields"][number];
export const TOTP = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
export const router: EntryContent = {
  type: "login",
  title: "Router", // i18n-ignore: test data
  tags: ["Büro"], // i18n-ignore: test data
  favorite: false,
  history: [],
  // Written on a device in English: opening the form in German changes no name
  fields: [
    { id: "username", name: "Username", value: "admin", kind: "text" },
    { id: "password", name: "Password", value: "alt-1", kind: "secret" },
    { id: "website", name: "Website", value: "https://r.example ", kind: "url" },
    { id: "c-note", name: "Hinweis", value: "Keller", kind: "note" }, // i18n-ignore: test data
  ],
};
export const withValues = (values: Record<string, string>, more: Partial<EntryContent> = {}) => ({
  ...router,
  fields: router.fields.map((f) => ({ ...f, value: values[f.id] ?? f.value })),
  ...more,
});
export const added = (content: EntryContent, ...fields: Field[]) => ({
  ...content,
  fields: [...content.fields, ...fields],
});

/** The same servers for this device and the others'; only this one's connection fails */
const servers = (books: string) => {
  const server = memoryServer();
  const booksServer = memoryServer();
  const isBooks = (vaultId: Uint8Array) => encodeBytes(vaultId) === books;
  /**
   * `down`: nothing reaches the server; `lost`: it does, but its answer does not come back; `late`: it
   * does only right before the next one
   */
  const net = { lost: false, down: false, late: false };
  const underway: EntryRecord[] = [];
  const failing: SyncServer = {
    ...server,
    push: async (record) => {
      if (net.down) throw new Error("no connection");
      if (net.late) {
        underway.push(record);
        throw new Error("timeout");
      }
      for (const earlier of underway.splice(0)) await server.push(earlier);
      const answer = await server.push(record);
      if (net.lost) throw new Error("connection lost");
      return answer;
    },
  };
  const others: ServerFor = (_, vaultId) => (isBooks(vaultId) ? booksServer : server);
  const mine: ServerFor = (_, vaultId) => (isBooks(vaultId) ? booksServer : failing);
  return { net, others, mine };
};

/** What the person does in the form, and what the app says to it */
const formIn = (root: HTMLElement) => {
  /** Types into the input or text area that shows this value now */
  const type = (now: string, value: string) => {
    const inputs = [...root.querySelectorAll<HTMLInputElement>("input, textarea")];
    const input = inputs.find((i) => i.value === now);
    if (!input) throw new Error(`no field with ${now}`);
    input.value = value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
  };
  const save = async () => {
    (root.querySelector("form") as HTMLFormElement).requestSubmit();
    await turns();
  };
  const notice = () => root.querySelector("[role=status]")?.textContent ?? "";
  const isOpen = () => root.querySelector("form") !== null;
  const error = () => root.querySelector("[role=alert]")?.textContent ?? "";
  return { type, save, notice, isOpen, error };
};

/** Jonas has the router's form open; `other` is the colleague's device on the same server */
export const formOpen = async (first: EntryContent = router) => {
  setLocale("de", { reload: false });
  const w = await jonasWithVaults();
  const { session } = w.c;
  const vault = await newVault(w.api, session, "Büro"); // i18n-ignore: test data
  const books = await newVault(w.api, session, "Buchhaltung");
  const loaded = await loadVaults(w.api, session);
  if (!vault.ok || !books.ok || !loaded.ok) throw new Error("no vault");
  const { vaults, trust } = loaded.value;
  const { net, others, mine } = servers(books.value);
  const other = createEntryStore(others, session);
  await other.load(vaults, trust);
  const saved = await other.save(vault.value, first);
  if (!saved.ok) throw new Error(saved.error);
  const id = saved.value;
  const gone: string[] = [];
  const nav = {
    route: () => ({ page: "entries", filter: { kind: "all" }, entry: id }),
    go: (to: string) => void gone.push(to),
    setGuard: () => () => {},
  } as unknown as Navigation;
  const shown = { shown: () => ({ state: "ready", vaults }) } as unknown as VaultStore;
  const last = {} as { entries: ReturnType<typeof createEntries> };
  const root = document.createElement("div");
  document.body.append(root);
  end.dispose = render(() => {
    const entries = createEntries(mine, session);
    last.entries = entries;
    const Editor = entries.editor;
    return (
      <>
        <Editor nav={nav} vaults={shown} />
        {entries.conflictNotice()}
      </>
    );
  }, root);
  flush();
  await last.entries.load(vaults, trust);
  flush();
  const [entry] = last.entries.entries();
  if (!entry) throw new Error("no entry");
  last.entries.startChange(entry);
  flush();
  /** What everyone sees now */
  const stored = async () => {
    await other.pullVault(vault.value);
    flush();
    return other.entries().find((e) => e.idText === id)?.content;
  };
  const colleague = async (content: EntryContent) =>
    expect((await other.save(vault.value, content, id)).ok).toBe(true);
  const pullHere = async () => {
    await last.entries.pullVault(vault.value);
    flush();
  };
  /** The vault gets a new key (P-11): the other device writes the entries anew, this one hears of it */
  const rotate = async () => {
    const renewed = vaults.map((v) => {
      const ring = { ...v.ring, epoch: 1, vaultKey: new Uint8Array(32).fill(0x66) };
      return v.idText === vault.value
        ? { ...v, ring, older: [v.ring], log: { ...v.log, epoch: 1 } }
        : v;
    });
    await other.load(renewed, trust);
    expect((await other.rotate(vault.value)).ok).toBe(true);
    await last.entries.load(renewed, trust);
    flush();
  };
  const at = { id, vault: vault.value, books: books.value };
  return {
    ...at,
    ...formIn(root),
    entries: last.entries,
    root,
    net,
    other,
    stored,
    colleague,
    pullHere,
    rotate,
  };
};
export type Open = Awaited<ReturnType<typeof formOpen>>;
export const valueIn = (content: EntryContent | undefined, id: string) =>
  content?.fields.find((f) => f.id === id)?.value;
