/**
 * The server stand-in (K-207): the sync API of apps/server as a fetch that keeps everything in
 * memory, so client code runs without a server, in tests and later in the demo (K-706). A
 * contract suite (sync/test/contract.ts) runs against both, so the stand-in cannot drift from
 * the real server. Like the server it checks only what it can without keys; for the vaults' logs it
 * runs the client's own check (verifyLog) with the company it is given, as the server does.
 */
import { z } from "zod";
import type { Certificate } from "../membership/certificate.ts";
import { entryHash, GENESIS_HASH, isLifeAction, type LogEntry } from "../membership/log-entry.ts";
import { nameCommitment } from "../membership/vault-life.ts";
import { idKey, type LogError, verifyLog } from "../membership/verify-log.ts";
import { PushedRecord } from "../sync/attachment-wire.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import {
  type EntryRecord,
  isSignedBy,
  isTombstone,
  parseJson,
  recordToWire,
} from "../sync/record.ts";
import { LogEntryWire } from "../sync/wire.ts";
import { json, notFound } from "./answers.ts";
import { isOverChunk, standInAttachments } from "./stand-in-attachments.ts";
import { standInShares } from "./stand-in-shares.ts";

export type StandInSession = { accountId: string; companyId: string };
/** The company the stand-in serves: its root and certificates for the logs, and its clock (ms) */
export type StandInCompany = {
  rootPublicKey: Uint8Array;
  certificates: ReadonlyMap<string, Certificate>;
  /** Earlier certificates of accounts that renewed their keys (P-12) */
  history?: ReadonlyMap<string, Certificate[]>;
  now: () => number;
};
type Change = { entryId: string; version: number };
type Vault = {
  companyId: string;
  /** Only who created the vault writes the genesis of its log, as on the server */
  createdBy: string;
  entries: Map<string, EntryRecord[]>;
  /** When each entry's newest version came, by the stand-in's clock */
  storedAt: Map<string, number>;
  listeners: Set<(change: Change) => void>;
  log: LogEntry[];
};

/** A request body as the schema reads it; a body that is no JSON fails like a wrong one */
const parsedBody = <T extends z.ZodType>(schema: T, body: string) =>
  z.object({ ok: z.literal(true), value: schema }).safeParse(parseJson(body));
/** As the server's body limit on records (apps/server/src/sync/routes.ts) */
const MAX_RECORD_BYTES = 1024 * 1024;
const VaultRequest = z.object({ id: bytes(16) });
const WRAPPED_KEY_LENGTH = 1194;
const Append = z.object({
  entry: LogEntryWire,
  /** A rename's sealed name (P-05); the stand-in lists no vaults, so it only checks it */
  name: bytes()
    .refine((b) => b.length >= 42 && b.length <= 441)
    .optional(),
  wrappedKey: bytes(WRAPPED_KEY_LENGTH).optional(),
  /** A rotation's new vault key, wrapped to each member (P-11) */
  wrappedKeys: z
    .array(z.object({ accountId: bytes(16), wrapped: bytes(WRAPPED_KEY_LENGTH) }))
    .optional(),
});

/**
 * The role of a current member by the vault's log, as the server reads its stored entries; none
 * in a vault a manager deleted
 */
const roleOf = (vault: Vault, accountId: string, now: number) => {
  let member: { role: string; validUntil: number } | undefined;
  for (const e of vault.log)
    if (e.action === "delete") return undefined;
    else if (encodeBytes(e.accountId) !== accountId) continue;
    else if (e.action === "rotate" || isLifeAction(e.action)) continue;
    else if (e.action === "remove") member = undefined;
    else member = { role: e.role, validUntil: e.validUntil };
  if (!member) return undefined;
  return member.validUntil === 0 || member.validUntil * 1000 > now ? member.role : undefined;
};

const newest = (vault: Vault) =>
  [...vault.entries.keys()]
    .sort()
    .map((entryId) =>
      recordToWire((vault.entries.get(entryId) as EntryRecord[]).at(-1) as EntryRecord),
    );

/** The age of every entry's newest version by this clock, in seconds */
const agesIn = (vault: Vault, now: number) =>
  [...vault.entries].map(([entryId, versions]) => ({
    entryId,
    version: versions.at(-1)?.version,
    seconds: Math.floor((now - (vault.storedAt.get(entryId) ?? now)) / 1000),
  }));

/**
 * The live stream (SSE): "ready", then "record" for every new version, until either side stops or
 * the listener is no member any more, which it checks before every change (as the server does)
 */
const events = (vault: Vault, signal: AbortSignal | null | undefined, isMember: () => boolean) => {
  let controller: ReadableStreamDefaultController<Uint8Array>;
  const send = (event: string, data: string) =>
    controller.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${data}\n\n`));
  const stop = () => {
    vault.listeners.delete(listener);
  };
  const listener = (change: Change) => {
    if (isMember()) return send("record", JSON.stringify(change));
    stop();
    controller.close();
  };
  const source: UnderlyingDefaultSource<Uint8Array> = {
    start: (started) => {
      controller = started;
      vault.listeners.add(listener);
      send("ready", "");
    },
    cancel: stop,
  };
  const stream = new ReadableStream(source);
  signal?.addEventListener("abort", () => {
    stop();
    controller.error(signal.reason);
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream" } });
};

/** A rotation carries the new key for exactly the members the log names after it, once each */
const keysFitMembers = (
  members: ReadonlyMap<string, unknown>,
  keys: { accountId: Uint8Array }[],
) => {
  const ids = new Set(keys.map((key) => idKey(key.accountId)));
  return (
    ids.size === keys.length && ids.size === members.size && [...ids].every((i) => members.has(i))
  );
};

/**
 * The next link of the chain, as the server takes it: well formed for this vault, signed as the
 * session, the next number on the last hash, after the genesis only from a current manager, accepted
 * by verifyLog under the company's root and certificates, and a rotation with a key for each member
 */
const appendLog = (
  company: StandInCompany,
  session: StandInSession,
  vaultId: string,
  vault: Vault,
  body: string,
  onDeleted: () => void,
) => {
  const parsed = parsedBody(Append, body);
  if (!parsed.success) return json({ error: "invalid" }, 400);
  const { entry, wrappedKey, wrappedKeys, name } = parsed.data.value;
  const takesKey = entry.action === "create" || entry.action === "add";
  // A rename comes with exactly the sealed name its entry commits to, nothing else with a name
  const named =
    entry.action === "rename"
      ? name !== undefined &&
        encodeBytes(nameCommitment(name)) === encodeBytes(entry.nameCommitment ?? new Uint8Array())
      : name === undefined;
  const wellFormed =
    named &&
    takesKey === (wrappedKey !== undefined) &&
    (entry.action === "rotate") === (wrappedKeys !== undefined) &&
    encodeBytes(entry.vaultId) === vaultId;
  if (!wellFormed) return json({ error: "invalid" }, 400);
  if (encodeBytes(entry.signerId) !== session.accountId) return json({ error: "forbidden" }, 403);
  const last = vault.log.at(-1);
  const prev = encodeBytes(last ? entryHash(last) : GENESIS_HASH);
  if (entry.seq !== vault.log.length || encodeBytes(entry.prevHash) !== prev)
    return json({ error: "stale", seq: vault.log.length }, 409);
  const now = company.now();
  // After the genesis only a current member by the stand-in's own clock, so no one whose time ran
  // out appends with a backdated entry; what each may sign verifyLog decides: a manager anything,
  // any member her own rekey with her renewed keys (P-12)
  const allowed = last
    ? roleOf(vault, session.accountId, now) !== undefined
    : vault.createdBy === session.accountId;
  if (!allowed) return json({ error: "forbidden" }, 403);
  const trust = {
    ...company,
    certificates: new Map(company.certificates),
    history: new Map(company.history),
    now: Math.floor(now / 1000),
  };
  const checked = verifyLog(entry.vaultId, [...vault.log, entry], trust);
  if (!checked.ok) return refused(checked.error);
  if (wrappedKeys && !keysFitMembers(checked.value.members, wrappedKeys))
    return json({ error: "invalid" }, 400);
  vault.log.push(entry);
  // After a deletion nobody is a member (roleOf); with the shares gone too, nobody reads an entry
  if (entry.action === "delete") onDeleted();
  return json({ seq: entry.seq }, 201);
};

/** As the server answers what verifyLog refuses: a signer without rights is forbidden */
const refused = (error: LogError) =>
  error === "not-manager" || error === "uncertified-signer"
    ? json({ error: "forbidden" }, 403)
    : json({ error: "invalid" }, 400);

/** Whether the record carries its author's signature, by the certificate the company holds */
const signedByAuthor = (company: StandInCompany, record: EntryRecord) =>
  [...company.certificates.values()].some(
    (certificate) =>
      idKey(certificate.accountId) === idKey(record.author) && isSignedBy(certificate, record),
  );

/** What hangs on a vault's entries besides their records */
type Hanging = {
  shares: ReturnType<typeof standInShares>;
  files: ReturnType<typeof standInAttachments>;
};

const pushRecord = (
  company: StandInCompany,
  session: StandInSession,
  vaultId: string,
  vault: Vault,
  body: string,
  { shares, files }: Hanging,
) => {
  const role = roleOf(vault, session.accountId, company.now());
  if (role !== "edit" && role !== "manage") return json({ error: "forbidden" }, 403);
  const parsed = parsedBody(PushedRecord, body);
  if (!parsed.success || encodeBytes(parsed.data.value.vaultId) !== vaultId)
    return json({ error: "invalid" }, 400);
  const { attachments, ...record } = parsed.data.value;
  const named = attachments?.map(encodeBytes);
  if (encodeBytes(record.author) !== session.accountId) return json({ error: "forbidden" }, 403);
  const gone = isTombstone(record);
  if (gone && named?.length) return json({ error: "invalid" }, 400);
  // A tombstone makes the stand-in delete, as the server, and so may the files a version names:
  // only with its author's signature
  if ((gone || named) && !signedByAuthor(company, record)) return json({ error: "forbidden" }, 403);
  const entryId = encodeBytes(record.entryId);
  const versions = vault.entries.get(entryId) ?? [];
  const current = versions.at(-1);
  // Only in the log's current epoch: an older key may be with someone who left (P-11)
  if (record.epoch !== (vault.log.at(-1) as LogEntry).epoch)
    return json({ error: "epoch", current: current ? recordToWire(current) : null }, 409);
  if ((current?.version ?? 0) + 1 !== record.version)
    return json({ current: current ? recordToWire(current) : null }, 409);
  // A tombstone ends the entry (P-09): only another tombstone follows, the versions before it and
  // the entry's shares go
  if (current && isTombstone(current) && !gone)
    return json({ error: "deleted", current: recordToWire(current) }, 409);
  const missing = files.settle(vaultId, entryId, named, gone);
  if (missing)
    return json(
      { error: "attachments", missing, current: current ? recordToWire(current) : null },
      409,
    );
  if (gone) shares.drop(vaultId, entryId);
  vault.entries.set(entryId, gone ? [record] : [...versions, record]);
  vault.storedAt.set(entryId, company.now());
  for (const listener of vault.listeners) listener({ entryId, version: record.version });
  return json({ stored: true });
};

const createVault = (vaults: Map<string, Vault>, session: StandInSession, body: string) => {
  const parsed = parsedBody(VaultRequest, body);
  if (!parsed.success) return json({ error: "invalid" }, 400);
  const id = encodeBytes(parsed.data.value.id);
  if (vaults.has(id)) return json({ error: "taken" }, 409);
  vaults.set(id, {
    companyId: session.companyId,
    createdBy: session.accountId,
    entries: new Map(),
    listeners: new Set(),
    storedAt: new Map(),
    log: [],
  });
  return json({ id }, 201);
};

export const standIn = (
  sessions: Readonly<Record<string, StandInSession>>,
  company: StandInCompany,
) => {
  const vaults = new Map<string, Vault>();
  // Asked only for a vault the session is a member of, or holds a share in
  const newestOf = (vaultId: string, entryId: string) =>
    (vaults.get(vaultId) as Vault).entries.get(entryId)?.at(-1);
  const shares = standInShares({ sessions, now: company.now, newest: newestOf });
  const files = standInAttachments({
    isGone: (vaultId, entryId) => {
      const record = newestOf(vaultId, entryId);
      return record !== undefined && isTombstone(record);
    },
    isSharedWith: shares.isSharedWith,
  });
  const dropVault = (vaultId: string) => {
    shares.dropVault(vaultId);
    files.dropVault(vaultId);
  };

  const inVault = (
    session: StandInSession,
    method: string,
    path: string,
    raw: Uint8Array,
    signal: AbortSignal | null | undefined,
  ) => {
    const match = path.match(/^\/api\/vaults\/([^/]+)(\/.+)/);
    if (!match) return notFound();
    const [, vaultId, rest] = match as unknown as [string, string, string];
    // The server's body limits are middleware: they answer before any vault is looked up
    const tooLarge = method === "PUT" && rest === "/records" && raw.length > MAX_RECORD_BYTES;
    if (tooLarge || isOverChunk(method, rest, raw)) return json({ error: "too-large" }, 413);
    const body = new TextDecoder().decode(raw);
    const vault = vaults.get(vaultId);
    if (vault?.companyId !== session.companyId) return notFound();
    if (`${method} ${rest}` === "POST /log")
      return appendLog(company, session, vaultId, vault, body, () => dropVault(vaultId));
    // Records and changes only for the vault's current members (K-305)
    const isMember = () => roleOf(vault, session.accountId, company.now()) !== undefined;
    const role = roleOf(vault, session.accountId, company.now());
    if (role === undefined) return notFound();
    const hanging =
      shares.inVault(session, vaultId, role, method, rest, body) ??
      files.inVault(session, vaultId, role, method, rest, raw);
    if (hanging) return hanging;
    const versions = rest.match(/^\/entries\/([^/]+)\/versions$/);
    const call = `${method} ${versions ? "/versions" : rest}`;
    if (call === "GET /records") return json(newest(vault));
    if (call === "GET /ages") return json(agesIn(vault, company.now()));
    if (call === "GET /versions")
      return json((vault.entries.get(versions?.[1] as string) ?? []).map(recordToWire));
    if (call === "PUT /records")
      return pushRecord(company, session, vaultId, vault, body, { shares, files });
    if (call === "GET /events") return events(vault, signal, isMember);
    return notFound();
  };

  /** Called the way the client calls fetch: a URL and the request's options */
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    // Like fetch: an aborted signal rejects at once, methods are upper case, any body type reads
    // as its bytes (review of K-207)
    init.signal?.throwIfAborted();
    const method = (init.method ?? "GET").toUpperCase();
    if ((method === "GET" || method === "HEAD") && init.body != null)
      throw new TypeError("Request with GET/HEAD method cannot have body"); // i18n-ignore: as fetch says it
    const url = new URL(input);
    const token = new Headers(init.headers).get("authorization")?.replace(/^Bearer /, "") ?? "";
    // Own sessions only: "constructor" and the like are keys of every object, not tokens
    const session = Object.hasOwn(sessions, token) ? sessions[token] : undefined;
    if (!session) return json({ error: "unauthenticated" }, 401);
    const body = new Uint8Array(await new Response(init.body ?? null).arrayBuffer());
    if (`${method} ${url.pathname}` === "POST /api/vaults")
      return createVault(vaults, session, new TextDecoder().decode(body));
    return (
      shares.shared(session, method, url.pathname) ??
      files.shared(session, method, url.pathname) ??
      inVault(session, method, url.pathname, body, init.signal)
    );
  }) as typeof globalThis.fetch;

  return { fetch, listening: (vaultId: string) => vaults.get(vaultId)?.listeners.size ?? 0 };
};
