/**
 * Uploading and downloading the sealed chunks of an attached file (docs/sicherheitsdesign.md, P-29,
 * #195), one after the other. An upload comes before the version of the entry that names the file
 * (SyncServer.push), so no entry ever names chunks the server does not have.
 */
import {
  ATTACHMENT_CHUNK_OVERHEAD,
  type AttachmentPlace,
  type AttachmentSecret,
  attachmentChunks,
} from "@kennwort/crypto";
import type { z } from "zod";
import { err, ok, type Result } from "../result.ts";
import { LimitWire, type WireInput } from "../server/wire.ts";
import { UploadProgressWire } from "./attachment-answers.ts";
import type { AttachmentAnnouncement } from "./attachment-wire.ts";
import { encodeBytes } from "./bytes.ts";
import { authorization, type Connection, unexpected, vaultUrl } from "./http.ts";

/** Which limit of the server keeps the file out */
export type UploadRefusal = z.infer<typeof Limit>["limit"];
const Limit = LimitWire.extend({
  limit: LimitWire.shape.limit.extract(["attachment-size", "attachments", "open-attachments"]),
});

/** What the person sees of a transfer, and how it stops: the fetch then rejects */
export type TransferOptions = {
  signal?: AbortSignal | undefined;
  /** After every chunk: how many are through, of how many; at the start with those already there */
  onProgress?: ((done: number, total: number) => void) | undefined;
};
const stopping = ({ signal }: TransferOptions) => (signal ? { signal } : {});

const attachmentsUrl = (connection: Connection, { vaultId, entryId }: AttachmentPlace) =>
  `${vaultUrl(connection, vaultId)}/entries/${encodeBytes(entryId)}/attachments`;

/**
 * Uploads the chunks of a file sealed for this entry (attachFile). Called again with the same
 * chunks after it broke off, it goes on with the first one the server does not have.
 */
export const uploadAttachment = async (
  connection: Connection,
  place: AttachmentPlace,
  { id, chunks }: { id: Uint8Array; chunks: readonly Uint8Array[] },
  options: TransferOptions = {},
): Promise<Result<undefined, UploadRefusal>> => {
  const url = attachmentsUrl(connection, place);
  const length = chunks.reduce((sum, chunk) => sum + chunk.length - ATTACHMENT_CHUNK_OVERHEAD, 0);
  const announced = await connection.fetch(url, {
    method: "POST",
    headers: { ...authorization(connection), "content-type": "application/json" },
    body: JSON.stringify({ id: encodeBytes(id), length } satisfies WireInput<
      typeof AttachmentAnnouncement
    >),
    ...stopping(options),
  });
  const body: unknown = await announced.json().catch(() => undefined);
  const limit = Limit.safeParse(body);
  if (limit.success) return err(limit.data.limit);
  const progress = UploadProgressWire.safeParse(body);
  if (!announced.ok || !progress.success) throw unexpected("announce", announced.status);
  options.onProgress?.(progress.data.next, chunks.length);
  for (const [index, chunk] of chunks.entries()) {
    if (index < progress.data.next) continue;
    const stored = await connection.fetch(`${url}/${encodeBytes(id)}/chunks/${index}`, {
      method: "PUT",
      headers: { ...authorization(connection), "content-type": "application/octet-stream" },
      body: chunk as Uint8Array<ArrayBuffer>,
      ...stopping(options),
    });
    if (!stored.ok) throw unexpected("upload", stored.status);
    options.onProgress?.(index + 1, chunks.length);
  }
  return ok(undefined);
};

/**
 * Ends one's own upload that no version of the entry names, so that it takes no room any more. True
 * once it is gone, also when it was before; false when a version has named it meanwhile
 */
export const cancelAttachment = async (
  connection: Connection,
  place: AttachmentPlace,
  id: Uint8Array,
): Promise<boolean> => {
  const response = await connection.fetch(
    `${attachmentsUrl(connection, place)}/${encodeBytes(id)}`,
    { method: "DELETE", headers: authorization(connection) },
  );
  if (response.status === 409) return false;
  if (!response.ok && response.status !== 404) throw unexpected("cancel", response.status);
  return true;
};

/**
 * The sealed chunks of a file, for openAttachment to check; undefined when the server has them no
 * more, or not for this account. shared: read through a share of the entry (P-10).
 */
export const downloadAttachment = async (
  connection: Connection,
  place: AttachmentPlace,
  { id, size }: Pick<AttachmentSecret, "id" | "size">,
  shared = false,
  options: TransferOptions = {},
): Promise<Uint8Array[] | undefined> => {
  const total = attachmentChunks(size);
  const base = shared
    ? `${connection.baseUrl}/api/shared/${encodeBytes(place.vaultId)}/${encodeBytes(place.entryId)}/attachments`
    : attachmentsUrl(connection, place);
  const chunks: Uint8Array[] = [];
  while (chunks.length < total) {
    const response = await connection.fetch(`${base}/${encodeBytes(id)}/chunks/${chunks.length}`, {
      headers: authorization(connection),
      ...stopping(options),
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw unexpected("download", response.status);
    chunks.push(new Uint8Array(await response.arrayBuffer()));
    options.onProgress?.(chunks.length, total);
  }
  return chunks;
};
