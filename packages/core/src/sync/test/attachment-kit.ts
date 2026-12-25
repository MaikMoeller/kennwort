// What the contract for attached files (attachment-contract.ts) asks with: sealed files, records that
// name them, and Büro with an entry that has some
import { attachmentLength } from "@kennwort/crypto";
import { expect } from "vitest";
import { createVault } from "../../membership/vault-ops.ts";
import { attachFile } from "../attachment.ts";
import { uploadAttachment } from "../attachment-transfer.ts";
import { encodeBytes } from "../bytes.ts";
import type { EntryContent, Field } from "../content.ts";
import { recordToWire, sealRecord, sealTombstone } from "../record.ts";
import { makeShare, shareToWire } from "../share.ts";
import { toWire } from "../wire.ts";
import { openBuero } from "./buero.ts";
import type { Target } from "./contract.ts";
import {
  bank,
  certificate,
  contextFor,
  id,
  jonas,
  type Person,
  sandra,
  vaultId,
} from "./fixtures.ts";

export const MIB = 1024 * 1024;
export const vault = encodeBytes(vaultId);
export const [e1, e2] = [id(0xe1), id(0xe2)];
export const place: { vaultId: Uint8Array; entryId: Uint8Array } = { vaultId, entryId: e1 };
export const filesOf = (entryId = e1) =>
  `/api/vaults/${vault}/entries/${encodeBytes(entryId)}/attachments`;
export const chunkOf = (fileId: Uint8Array, index: number | string, entryId = e1) =>
  `${filesOf(entryId)}/${encodeBytes(fileId)}/chunks/${index}`;
export const sharedChunk = (fileId: Uint8Array, index: number | string, entryId = e1) =>
  `/api/shared/${vault}/${encodeBytes(entryId)}/attachments/${encodeBytes(fileId)}/chunks/${index}`;
export const records = `/api/vaults/${vault}/records`;
export const notFound = [404, { error: "not-found" }];
export const forbidden = [403, { error: "forbidden" }];
export const invalid = [400, { error: "invalid" }];
export const stored = [200, { stored: true }];

export const ask = (t: Target, token: string, method: string, path: string, body?: unknown) => {
  const c = t.connect(token);
  return c.fetch(`${c.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${c.token}` },
    ...(body === undefined
      ? {}
      : { body: body instanceof Uint8Array ? body.slice() : JSON.stringify(body) }),
  });
};
export const call = async (
  t: Target,
  token: string,
  method: string,
  path: string,
  body?: unknown,
) => {
  const response = await ask(t, token, method, path, body);
  return [response.status, await response.json()];
};
/** Status of a chunk's download, and whether it is byte for byte the one uploaded */
export const read = async (t: Target, token: string, path: string, chunk: Uint8Array) => {
  const response = await ask(t, token, "GET", path);
  const same = encodeBytes(new Uint8Array(await response.arrayBuffer())) === encodeBytes(chunk);
  return [response.status, same];
};

export const sealed = (size: number, at = place) => {
  const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 7) & 0xff);
  const file = attachFile({ name: "Lizenz.pdf", type: "application/pdf", bytes }, at);
  if (!file.ok) throw new Error(file.error);
  return { ...file.value, bytes, length: attachmentLength(size) };
};
export type Sealed = ReturnType<typeof sealed>;
export const chunkAt = (file: Sealed, index: number) => file.chunks[index] as Uint8Array;
export const withFiles = (...fields: Field[]): EntryContent => ({
  ...bank,
  fields: [...bank.fields, ...fields],
});
export const recordOf = (p: Person, version: number, files: Sealed[], entryId = e1) => {
  const { author, ring, lastSeen } = contextFor(p);
  const content = withFiles(...files.map((file) => file.field));
  return sealRecord(author, ring, entryId, version, content, lastSeen);
};
export const tombstoneOf = (p: Person, version: number) => {
  const { author, ring, lastSeen } = contextFor(p);
  return recordToWire(sealTombstone(author, ring, e1, version, lastSeen));
};
/** A version beside the files it names, as a client that knows files sends it */
export const naming = (record: ReturnType<typeof tombstoneOf>, files: Sealed[]) => ({
  ...record,
  attachments: files.map((file) => encodeBytes(file.id)),
});
export const version = (p: Person, n: number, files: Sealed[]) =>
  naming(recordToWire(recordOf(p, n, files)), files);
export const upload = async (t: Target, token: string, file: Sealed, at = place) =>
  expect(await uploadAttachment(t.connect(token), at, file)).toEqual({
    ok: true,
    value: undefined,
  });

/** Büro with the bank entry in version 1, which names these files */
export const bueroWithFiles = async (t: Target, ...files: Sealed[]) => {
  await openBuero(t);
  for (const file of files) await upload(t, "t-jonas", file);
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 1, files))).toEqual(stored);
};

export const shareWithSandra = async (t: Target, validUntil = 0) => {
  // The key in it is not the entry's: the server cannot tell, and the chunks do not depend on it
  const share = makeShare(
    contextFor(jonas).author,
    new Uint8Array(32).fill(7),
    certificate(sandra),
    { vaultId, entryId: e1 },
    { validUntil, time: 1_800_000_050 },
  );
  const path = `/api/vaults/${vault}/entries/${encodeBytes(e1)}/shares`;
  expect(await call(t, "t-jonas", "PUT", path, shareToWire(share))).toEqual(stored);
  return () => call(t, "t-jonas", "DELETE", `${path}/${encodeBytes(sandra.id)}`);
};

/** A second vault of Jonas's with a file for an entry of the same ID as one in Büro */
export const withLager = async (t: Target) => {
  const signer = { accountId: jonas.id, edSecretKey: jonas.ed.secretKey };
  const lager = createVault(signer, certificate(jonas), 1_800_000_010);
  const lagerId = lager.ring.vaultId;
  const path = `/api/vaults/${encodeBytes(lagerId)}`;
  await call(t, "t-jonas", "POST", "/api/vaults", { id: encodeBytes(lagerId) });
  const genesis = { entry: toWire(lager.genesis), wrappedKey: encodeBytes(lager.wrappedKey) };
  expect((await call(t, "t-jonas", "POST", `${path}/log`, genesis))[0]).toBe(201);
  const at = { vaultId: lagerId, entryId: e1 };
  const file = sealed(10, at);
  await upload(t, "t-jonas", file, at);
  return { file, files: `${path}/entries/${encodeBytes(e1)}/attachments` };
};
