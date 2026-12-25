/**
 * Attached files in the stand-in (#195, P-29), as apps/server/src/sync/attachment-routes.ts keeps
 * them: an editor announces a file, uploads its chunks in order, and the version of the entry that
 * names it claims it; members read it, and whoever holds a share of the entry. The stand-in has
 * neither limits nor a sweep. The shared contract (sync/test/attachment-contract.ts) holds both
 * alike.
 */
import { ATTACHMENT_CHUNK_LENGTH, ATTACHMENT_CHUNK_OVERHEAD } from "@kennwort/crypto";
import { z } from "zod";
import {
  AttachmentAnnouncement,
  chunkIndex,
  chunkLength,
  chunkTotal,
} from "../sync/attachment-wire.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { parseJson } from "../sync/record.ts";
import { json, notFound } from "./answers.ts";

type Session = { accountId: string; companyId: string };
type Attachment = {
  vaultId: string;
  entryId: string;
  length: number;
  createdBy: string;
  chunks: Uint8Array[];
  state: "open" | "claimed" | "released";
};
type Deps = {
  /** Whether the entry was deleted for good: no file comes to it any more */
  isGone: (vaultId: string, entryId: string) => boolean;
  isSharedWith: (session: Session, vaultId: string, entryId: string) => boolean;
};

const parsedAnnouncement = (body: Uint8Array) =>
  z
    .object({ ok: z.literal(true), value: AttachmentAnnouncement })
    .safeParse(parseJson(new TextDecoder().decode(body)));
const isEntryId = (text: string) => bytes(16).safeParse(text).success;
/** Below a vault: an entry's files, one of them, or one of its chunks */
const IN_VAULT = /^\/entries\/([^/]+)\/attachments(?:\/([^/]+)(?:\/chunks\/([^/]+))?)?$/;
const SHARED = /^\/api\/shared\/([^/]+)\/([^/]+)\/attachments\/([^/]+)\/chunks\/(.+)/;

/** Whether a request is over the size of a chunk: the server answers so before it looks at a vault */
export const isOverChunk = (method: string, path: string, body: Uint8Array) =>
  method === "PUT" &&
  path.match(IN_VAULT)?.[3] !== undefined &&
  body.length > ATTACHMENT_CHUNK_LENGTH + ATTACHMENT_CHUNK_OVERHEAD;

/** A chunk of an open upload: only the next one, or one it has already once more */
const store = (file: Attachment, index: number, chunk: Uint8Array) => {
  if (file.state !== "open") return json({ error: "claimed" }, 409);
  if (chunkLength(file.length, index) !== chunk.length) return json({ error: "invalid" }, 400);
  const next = file.chunks.length;
  if (index > next) return json({ error: "order", next }, 409);
  const stored = file.chunks[index];
  if (stored && encodeBytes(stored) !== encodeBytes(chunk))
    return json({ error: "different" }, 409);
  file.chunks[index] = chunk;
  return json({ next: file.chunks.length });
};

/** A chunk of a file some version of its entry has named */
const serve = (file: Attachment | undefined, index: number) => {
  const chunk = file?.chunks[index];
  if (!chunk || file.state === "open") return notFound();
  return new Response(chunk as Uint8Array<ArrayBuffer>, {
    headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
  });
};

/** The files of all vaults, and what becomes of them */
const attachmentStore = (isGone: Deps["isGone"]) => {
  const files = new Map<string, Attachment>();
  const of = (vaultId: string, entryId: string) =>
    [...files].filter(([, file]) => file.vaultId === vaultId && file.entryId === entryId);
  const inEntry = (vaultId: string, entryId: string, id: string) =>
    of(vaultId, entryId).find(([key]) => key === id)?.[1];

  const announce = (session: Session, vaultId: string, entryId: string, body: Uint8Array) => {
    const parsed = parsedAnnouncement(body);
    if (!parsed.success) return json({ error: "invalid" }, 400);
    const { id: fileId, length } = parsed.data.value;
    const id = encodeBytes(fileId);
    const known = files.get(id);
    if (known) {
      // The same announcement again: its answer got lost, or the upload goes on
      const same =
        known === inEntry(vaultId, entryId, id) &&
        known.length === length &&
        known.createdBy === session.accountId &&
        known.state === "open";
      return same ? json({ next: known.chunks.length }) : json({ error: "taken" }, 409);
    }
    if (isGone(vaultId, entryId)) return json({ error: "deleted" }, 409);
    const createdBy = session.accountId;
    files.set(id, { vaultId, entryId, length, createdBy, chunks: [], state: "open" });
    return json({ next: 0 }, 201);
  };

  const drop = (entries: [string, Attachment][]) => {
    for (const [id] of entries) files.delete(id);
  };

  /**
   * What a version about to be stored means for its entry's files: those it names are claimed,
   * those it no longer names released, a tombstone drops them all. Gives the files it names that
   * are not there whole, or none for a tombstone that does not speak of files the entry has; then
   * nothing changed, and the version must not be stored
   */
  const settle = (
    vaultId: string,
    entryId: string,
    named: readonly string[] | undefined,
    gone: boolean,
  ): string[] | undefined => {
    const own = of(vaultId, entryId);
    if (gone) {
      if (!named && own.some(([, file]) => file.state === "claimed")) return [];
      drop(own);
      return undefined;
    }
    if (!named) {
      // Perhaps an earlier version brought back, which names a removed file again
      for (const [, file] of own) if (file.state === "released") file.state = "claimed";
      return undefined;
    }
    const whole = new Set(
      own.filter(([, file]) => file.chunks.length === chunkTotal(file.length)).map(([id]) => id),
    );
    const missing = [...new Set(named)].filter((id) => !whole.has(id));
    if (missing.length > 0) return missing;
    for (const [id, file] of own)
      if (named.includes(id)) file.state = "claimed";
      else if (file.state === "claimed") file.state = "released";
    return undefined;
  };

  /** Ends an account's own upload, unless a version has named it */
  const cancel = (session: Session, vaultId: string, entryId: string, id: string) => {
    const file = inEntry(vaultId, entryId, id);
    if (file?.createdBy !== session.accountId) return notFound();
    if (file.state !== "open") return json({ error: "claimed" }, 409);
    files.delete(id);
    return json({ cancelled: true });
  };

  /** Drops every file of a vault a manager deleted (P-06) */
  const dropVault = (vaultId: string) =>
    drop([...files].filter(([, file]) => file.vaultId === vaultId));

  return { inEntry, announce, cancel, settle, dropVault };
};

export const standInAttachments = ({ isGone, isSharedWith }: Deps) => {
  const { inEntry, announce, cancel, settle, dropVault } = attachmentStore(isGone);

  /**
   * …/entries/:entryId/attachments… of a vault the session is a current member of, with its role;
   * undefined for any other route
   */
  const inVault = (
    session: Session,
    vaultId: string,
    role: string,
    method: string,
    rest: string,
    body: Uint8Array,
  ) => {
    const match = rest.match(IN_VAULT);
    if (!match) return undefined;
    const [, entryId, id, index] = match as unknown as [string, string, string?, string?];
    const mayWrite = role === "edit" || role === "manage";
    if (id === undefined) {
      if (method !== "POST") return undefined;
      if (!mayWrite) return json({ error: "forbidden" }, 403);
      return isEntryId(entryId) ? announce(session, vaultId, entryId, body) : notFound();
    }
    if (index === undefined)
      return method === "DELETE" ? cancel(session, vaultId, entryId, id) : undefined;
    const file = inEntry(vaultId, entryId, id);
    if (method === "GET") return serve(file, chunkIndex(index));
    if (method !== "PUT") return undefined;
    if (!mayWrite) return json({ error: "forbidden" }, 403);
    // An upload is the announcer's alone
    if (file?.createdBy !== session.accountId) return notFound();
    return store(file, chunkIndex(index), body);
  };

  /** A chunk through a share: only of a file the newest version names; undefined for other routes */
  const shared = (session: Session, method: string, path: string) => {
    const match = path.match(SHARED);
    if (!match || method !== "GET") return undefined;
    const [, vaultId, entryId, id, index] = match as unknown as [
      string,
      string,
      string,
      string,
      string,
    ];
    if (!isSharedWith(session, vaultId, entryId)) return notFound();
    const file = inEntry(vaultId, entryId, id);
    return serve(file?.state === "released" ? undefined : file, chunkIndex(index));
  };

  return { inVault, shared, settle, dropVault };
};
