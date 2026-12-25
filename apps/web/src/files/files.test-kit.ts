// Attached files in the web tests (#195): Jonas with Büro and Buchhaltung, one server in memory for
// records and files that stores no version naming a file it does not have (P-29), and an entry
import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, isTombstone, memoryServer, type SyncServer } from "@kennwort/core";
import { standInAttachments } from "@kennwort/core/testing/attachment-server";
import { loginContent } from "../entries/entries.test-kit.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";

const names = { username: "Benutzername", password: "Passwort", website: "Website" };
export const router = loginContent(
  { title: "Router Lager", username: "admin", password: "Kupfer-17!", website: "" }, // i18n-ignore: sample data
  names,
);

/** Records and files of every vault; `down` ends every answer, `asked` lists the file requests */
export const officeServer = (accountId: Uint8Array) => {
  const records = new Map<string, ReturnType<typeof memoryServer>>();
  const gone = new Set<string>();
  const session = { accountId: encodeBytes(accountId), companyId: "weber" };
  const files = standInAttachments({
    isGone: (vaultId, entryId) => gone.has(`${vaultId}/${entryId}`),
    isSharedWith: () => true,
  });
  const state = {
    down: false,
    asked: [] as string[],
    /** Told before every request, of records and files alike */
    before: undefined as (() => void) | undefined,
    /** What others do before a request, waited for */
    meanwhile: undefined as (() => Promise<void>) | undefined,
    /** Whether the answer to a request the server has carried out gets lost on the way */
    lost: undefined as (() => boolean) | undefined,
    /** What comes back for a tombstone the server has stored, in place of its yes */
    deleted: undefined as (() => ReturnType<SyncServer["push"]>) | undefined,
    /** Uploads no entry names yet: the server takes 20 at a time from an account (P-29) */
    open: new Set<string>(),
    /** What a server that means harm hands out for a chunk instead; nothing for a file it dropped */
    lie: undefined as ((path: string, chunk: Uint8Array) => Uint8Array | undefined) | undefined,
  };
  const lied = async (path: string, answer: Response) => {
    if (!state.lie || !answer.ok) return answer;
    const chunk = state.lie(path, new Uint8Array(await answer.arrayBuffer()));
    return new Response((chunk as BodyInit) ?? null, { status: chunk ? 200 : 404 });
  };
  const answering = async () => {
    await state.meanwhile?.();
    state.before?.();
    if (state.down) throw new TypeError("Failed to fetch");
  };
  const answered = <T>(answer: T): T => {
    if (state.lost?.()) throw new TypeError("Failed to fetch");
    return answer;
  };
  const serverFor: ServerFor = (_token, vaultId) => {
    const key = encodeBytes(vaultId);
    const memory = records.get(key) ?? memoryServer();
    records.set(key, memory);
    const server: SyncServer = {
      pull: async () => {
        await answering();
        return answered(await memory.pull());
      },
      push: async (record, attachments) => {
        await answering();
        const entryId = encodeBytes(record.entryId);
        // As the server does: a version that comes too late touches no file
        const newest = memory.versions(record.entryId).at(-1)?.version ?? 0;
        if (record.version !== newest + 1) return answered(await memory.push(record));
        const ended = isTombstone(record);
        const missing = files.settle(key, entryId, attachments?.map(encodeBytes), ended);
        for (const id of attachments ?? []) state.open.delete(encodeBytes(id));
        if (missing) return { ok: false, missing: missing.map((m) => Buffer.from(m, "base64url")) };
        if (ended) gone.add(`${key}/${entryId}`);
        const stored = await memory.push(record);
        return ended && state.deleted ? state.deleted() : answered(stored);
      },
      versions: async (entryId) => memory.versions(entryId),
    };
    return server;
  };
  const fetch = (async (input: string, init: RequestInit = {}) => {
    init.signal?.throwIfAborted();
    await answering();
    const method = init.method ?? "GET";
    const path = new URL(input, "https://kennwort.test").pathname;
    state.asked.push(`${method} ${path.replace(/^\/api\/(vaults|shared)\//, "")}`);
    const body = new Uint8Array(await new Response(init.body ?? null).arrayBuffer());
    const upload = path.match(/\/attachments\/([\w-]{22})$/)?.[1];
    if (method === "DELETE" && upload) state.open.delete(upload);
    if (method === "POST") {
      if (state.open.size >= 20)
        return Response.json({ error: "limit", limit: "open-attachments" }, { status: 409 });
      state.open.add((JSON.parse(new TextDecoder().decode(body)) as { id: string }).id);
    }
    const [, vaultId = "", rest = ""] = path.match(/^\/api\/vaults\/([^/]+)(\/.+)/) ?? [];
    const answer =
      files.shared(session, method, path) ??
      files.inVault(session, vaultId, "manage", method, rest, body) ??
      new Response(null, { status: 404 });
    return answered(method === "GET" ? await lied(path, answer) : answer);
  }) as unknown as typeof globalThis.fetch;
  /** Drops an upload nothing names, as the server does after a day */
  const sweep = (vaultId: string, entryId: string, id: string) =>
    files.inVault(
      session,
      vaultId,
      "manage",
      "DELETE",
      `/entries/${entryId}/attachments/${id}`,
      new Uint8Array(),
    );
  return { serverFor, fetch, state, files, sweep };
};

/** Jonas with both vaults open and the router's login in Büro */
export const office = async () => {
  const w = await jonasWithVaults();
  const buero = await newVault(w.api, w.c.session, "Büro"); // i18n-ignore: sample data
  const books = await newVault(w.api, w.c.session, "Buchhaltung");
  if (!buero.ok || !books.ok) throw new Error("no vaults");
  const loaded = await loadVaults(w.api, w.c.session);
  if (!loaded.ok) throw new Error(loaded.error);
  const server = officeServer(w.c.opened.accountId);
  const open = async () => {
    const store = createEntryStore(server.serverFor, w.c.session);
    await store.load(loaded.value.vaults, loaded.value.trust);
    return store;
  };
  const store = await open();
  const saved = await store.save(buero.value, router);
  if (!saved.ok) throw new Error(saved.error);
  return {
    ...server,
    session: w.c.session,
    loaded: loaded.value,
    store,
    open,
    buero: buero.value,
    books: books.value,
    entryId: saved.value,
  };
};
export type Office = Awaited<ReturnType<typeof office>>;
