// The contract for attached files (#195, P-29): announced, uploaded in order, claimed by the version
// of the entry that names them; read by the vault's members and through a share, by nobody else.
// Run against apps/server and the stand-in by contract.ts.
import { openAttachment } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { deleteVault } from "../../membership/vault-life.ts";
import { readAttachment } from "../attachment.ts";
import { downloadAttachment } from "../attachment-transfer.ts";
import { encodeBytes } from "../bytes.ts";
import type { Field } from "../content.ts";
import { emptyDevice, pull } from "../device.ts";
import { httpServer } from "../http.ts";
import { recordToWire } from "../record.ts";
import { toWire } from "../wire.ts";
import {
  ask,
  bueroWithFiles,
  call,
  chunkAt,
  chunkOf,
  e2,
  filesOf,
  forbidden,
  invalid,
  MIB,
  naming,
  notFound,
  place,
  read,
  recordOf,
  records,
  type Sealed,
  sealed,
  sharedChunk,
  shareWithSandra,
  stored,
  tombstoneOf,
  upload,
  vault,
  version,
  withLager,
} from "./attachment-kit.ts";
import { openBuero } from "./buero.ts";
import type { Target } from "./contract.ts";
import { anna, contextFor, id, jonas, log, vaultId } from "./fixtures.ts";

const fromOneDeviceToAnother = async (t: Target) => {
  await openBuero(t);
  const file = sealed(MIB + 5000);
  expect(file.chunks).toHaveLength(2);
  await upload(t, "t-jonas", file);
  const server = httpServer(t.connect("t-jonas"), vaultId);
  expect(await server.push(recordOf(jonas, 1, [file]), [file.id])).toEqual({ ok: true });
  // Anna's device pulls the entry, finds the file in it, and opens what the server serves
  const annas = t.connect("t-anna");
  const laptop = await pull(emptyDevice(), httpServer(annas, vaultId), contextFor(anna));
  const field = [...laptop.device.known.values()][0]?.content.fields.at(-1) as Field;
  const found = readAttachment(field);
  if (!found?.ok) throw new Error("no attachment"); // i18n-ignore: for developers
  const chunks = await downloadAttachment(annas, place, found.value);
  expect(openAttachment(found.value, place, chunks ?? [])).toEqual({ ok: true, value: file.bytes });
};

const onlyEditorsUpload = async (t: Target) => {
  await openBuero(t);
  const file = sealed(10);
  const body = { id: encodeBytes(file.id), length: file.length };
  const chunk = chunkAt(file, 0);
  expect(await call(t, "t-max", "POST", filesOf(), body)).toEqual(forbidden);
  for (const token of ["t-sandra", "t-petra"])
    expect(await call(t, token, "POST", filesOf(), body)).toEqual(notFound);
  for (const wrong of [
    {},
    { ...body, id: "short" },
    // Not a length a file is padded to, so it says more of its size than the server may know
    { ...body, length: 4095 },
    { ...body, length: 4097 },
    { ...body, length: 0 },
    { ...body, length: 4096.5 },
  ])
    expect(await call(t, "t-jonas", "POST", filesOf(), wrong)).toEqual(invalid);
  // An entry's ID is 16 bytes: nothing else is ever stored under one
  const elsewhere = `/api/vaults/${vault}/entries/x/attachments`;
  expect(await call(t, "t-jonas", "POST", elsewhere, body)).toEqual(notFound);
  expect(await call(t, "t-jonas", "POST", filesOf(), body)).toEqual([201, { next: 0 }]);
  const path = chunkOf(file.id, 0);
  // Anna may edit too, but an upload belongs to who announced it
  for (const token of ["t-anna", "t-sandra", "t-petra"])
    expect(await call(t, token, "PUT", path, chunk)).toEqual(notFound);
  expect(await call(t, "t-max", "PUT", path, chunk)).toEqual(forbidden);
  expect(await call(t, "t-jonas", "PUT", chunkOf(file.id, 0, e2), chunk)).toEqual(notFound);
  expect(await call(t, "t-jonas", "PUT", chunkOf(id(0xf9), 0), chunk)).toEqual(notFound);
  expect(await call(t, "t-jonas", "PUT", path, chunk)).toEqual([200, { next: 1 }]);
};

const chunksInOrderAndSize = async (t: Target) => {
  await openBuero(t);
  const file = sealed(2 * MIB + 5000);
  const [first, second, third] = [0, 1, 2].map((index) => chunkAt(file, index));
  const put = (index: number | string, chunk = first) =>
    call(t, "t-jonas", "PUT", chunkOf(file.id, index), chunk);
  await call(t, "t-jonas", "POST", filesOf(), { id: encodeBytes(file.id), length: file.length });
  expect(await put(1, second)).toEqual([409, { error: "order", next: 0 }]);
  expect(await put(0, first?.subarray(1))).toEqual(invalid);
  expect(await put(0, new Uint8Array())).toEqual(invalid);
  const tooLong = new Uint8Array(MIB + 42);
  expect(await put(0, tooLong)).toEqual([413, { error: "too-large" }]);
  expect(await put(0)).toEqual([200, { next: 1 }]);
  // The same chunk again, after an answer that got lost, is no error; another one in its place is
  expect(await put(0)).toEqual([200, { next: 1 }]);
  expect(await put(0, second)).toEqual([409, { error: "different" }]);
  expect(await put(1, second)).toEqual([200, { next: 2 }]);
  // The last chunk is as long as the padded length leaves it, not a whole one
  expect(await put(2)).toEqual(invalid);
  expect(await put(0)).toEqual([200, { next: 2 }]);
  expect(await put(2, third)).toEqual([200, { next: 3 }]);
  for (const beyond of [3, "03", "-1", "x"]) expect(await put(beyond, third)).toEqual(invalid);
};

const uploadsGoOn = async (t: Target) => {
  await openBuero(t);
  const file = sealed(MIB + 5000);
  const announce = (token: string, body: object, path = filesOf()) =>
    call(t, token, "POST", path, { id: encodeBytes(file.id), length: file.length, ...body });
  expect(await announce("t-jonas", {})).toEqual([201, { next: 0 }]);
  await call(t, "t-jonas", "PUT", chunkOf(file.id, 0), chunkAt(file, 0));
  // Broken off here: the same announcement says where to go on, and the client does
  expect(await announce("t-jonas", {})).toEqual([200, { next: 1 }]);
  // Under the same ID nobody announces anything else
  const taken = [409, { error: "taken" }];
  expect(await announce("t-anna", {})).toEqual(taken);
  expect(await announce("t-jonas", { length: 4096 })).toEqual(taken);
  expect(await announce("t-jonas", {}, filesOf(e2))).toEqual(taken);
  await upload(t, "t-jonas", file);
  expect(await announce("t-jonas", {})).toEqual([200, { next: 2 }]);
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 1, [file]))).toEqual(stored);
  // Claimed: nothing of it changes any more, not even by who uploaded it
  expect(await announce("t-jonas", {})).toEqual(taken);
  expect(await call(t, "t-jonas", "PUT", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([
    409,
    { error: "claimed" },
  ]);
};

const entryNamesOnlyWholeFiles = async (t: Target) => {
  await openBuero(t);
  const [whole, half, other] = [sealed(10), sealed(MIB + 5000), sealed(10)];
  await upload(t, "t-jonas", whole);
  await call(t, "t-jonas", "POST", filesOf(), { id: encodeBytes(half.id), length: half.length });
  await call(t, "t-jonas", "PUT", chunkOf(half.id, 0), chunkAt(half, 0));
  await upload(t, "t-jonas", other, { vaultId, entryId: e2 });
  const never = sealed(10);
  const push = (files: Sealed[]) => call(t, "t-jonas", "PUT", records, version(jonas, 1, files));
  const missing = (...files: Sealed[]) => [
    409,
    { error: "attachments", missing: files.map((f) => encodeBytes(f.id)), current: null },
  ];
  expect(await push([whole, half])).toEqual(missing(half));
  expect(await push([other, never])).toEqual(missing(other, never));
  // Refused as a whole: no version, and the file that was there is still unclaimed
  expect(await call(t, "t-jonas", "GET", records)).toEqual([200, []]);
  expect(await call(t, "t-jonas", "GET", chunkOf(whole.id, 0))).toEqual(notFound);
  await upload(t, "t-jonas", half);
  // Twice in one version, as after two devices renamed it (P-21), is still one file
  expect(await push([whole, half, whole])).toEqual(stored);
  expect(await read(t, "t-max", chunkOf(whole.id, 0), chunkAt(whole, 0))).toEqual([200, true]);
  const named = { ...version(jonas, 2, []), attachments: ["short"] };
  expect(await call(t, "t-jonas", "PUT", records, named)).toEqual(invalid);
};

const removedFilesAreReleased = async (t: Target) => {
  const [kept, dropped] = [sealed(10), sealed(10)];
  await bueroWithFiles(t, kept, dropped);
  const put = (token: string, body: unknown) => call(t, token, "PUT", records, body);
  const readable = async (token: string, path = chunkOf) => [
    await read(t, token, path(kept.id, 0), chunkAt(kept, 0)),
    (await ask(t, token, "GET", path(dropped.id, 0))).status,
  ];
  await shareWithSandra(t);
  // A session alone, without the account's keys, takes no file away: the version must be signed
  const forged = {
    ...version(anna, 2, [kept]),
    signature: encodeBytes(new Uint8Array(65).fill(1)),
  };
  expect(await put("t-anna", forged)).toEqual(forbidden);
  expect(await readable("t-sandra", sharedChunk)).toEqual([[200, true], 200]);
  expect(await put("t-anna", version(anna, 2, [kept]))).toEqual(stored);
  // Members still read it, an earlier version names it; a recipient reads the newest version only
  expect(await readable("t-max")).toEqual([[200, true], 200]);
  expect(await readable("t-sandra", sharedChunk)).toEqual([[200, true], 404]);
  // A merge brings it back, and a client from before files changes nothing about them
  expect(await put("t-jonas", version(jonas, 3, [kept, dropped]))).toEqual(stored);
  expect(await readable("t-sandra", sharedChunk)).toEqual([[200, true], 200]);
  expect(await put("t-anna", recordToWire(recordOf(anna, 4, [])))).toEqual(stored);
  expect(await readable("t-sandra", sharedChunk)).toEqual([[200, true], 200]);
};

const openUploadsStayOpen = async (t: Target) => {
  const [file, open] = [sealed(10), sealed(10)];
  await bueroWithFiles(t, file);
  await upload(t, "t-anna", open);
  // Jonas knows nothing of Anna's upload: his version neither claims nor releases it
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, [file]))).toEqual(stored);
  expect(await call(t, "t-anna", "GET", chunkOf(open.id, 0))).toEqual(notFound);
  const again = { id: encodeBytes(open.id), length: open.length };
  expect(await call(t, "t-anna", "POST", filesOf(), again)).toEqual([200, { next: 1 }]);
  expect(await call(t, "t-anna", "PUT", records, version(anna, 3, [file, open]))).toEqual(stored);
  expect(await read(t, "t-max", chunkOf(open.id, 0), chunkAt(open, 0))).toEqual([200, true]);
};

const tombstoneNamesNoFiles = async (t: Target) => {
  const [file, removed, open] = [sealed(10), sealed(10), sealed(10)];
  await bueroWithFiles(t, file, removed);
  await upload(t, "t-anna", open);
  const put = (body: unknown) => call(t, "t-jonas", "PUT", records, body);
  const v2 = recordToWire(recordOf(jonas, 2, [file]));
  expect(await put(naming(v2, [file]))).toEqual(stored);
  // An old client that moves the entry took the reference along, not the file: nothing goes
  expect(await put(tombstoneOf(jonas, 3))).toEqual([
    409,
    { error: "attachments", missing: [], current: v2 },
  ]);
  expect(await put(naming(tombstoneOf(jonas, 3), [file]))).toEqual(invalid);
  expect(await read(t, "t-max", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([200, true]);
  expect(await put(naming(tombstoneOf(jonas, 3), []))).toEqual(stored);
  for (const { id: gone } of [file, removed, open])
    expect(await call(t, "t-max", "GET", chunkOf(gone, 0))).toEqual(notFound);
  // Nor does a file come to an entry that is gone, the open upload included
  expect(await call(t, "t-anna", "PUT", chunkOf(open.id, 0), chunkAt(open, 0))).toEqual(notFound);
  const late = { id: encodeBytes(open.id), length: open.length };
  expect(await call(t, "t-anna", "POST", filesOf(), late)).toEqual([409, { error: "deleted" }]);
  // The tombstone signed anew, as after a key change, needs no word about files any more
  expect(await put(tombstoneOf(jonas, 4))).toEqual(stored);
};

const releasedFilesDoNotBlockOldClients = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t, file);
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, []))).toEqual(stored);
  expect(await call(t, "t-jonas", "PUT", records, tombstoneOf(jonas, 3))).toEqual(stored);
  expect(await call(t, "t-max", "GET", chunkOf(file.id, 0))).toEqual(notFound);
};

const sharesOpenTheEntrysFiles = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t, file);
  const [path, chunk] = [sharedChunk(file.id, 0), chunkAt(file, 0)];
  const other = sealed(10, { vaultId, entryId: e2 });
  await upload(t, "t-jonas", other, { vaultId, entryId: e2 });
  const second = naming(recordToWire(recordOf(jonas, 1, [other], e2)), [other]);
  expect(await call(t, "t-jonas", "PUT", records, second)).toEqual(stored);
  expect(await call(t, "t-sandra", "GET", path)).toEqual(notFound);
  const unshare = await shareWithSandra(t);
  expect(await read(t, "t-sandra", path, chunk)).toEqual([200, true]);
  const { bytes, field } = file;
  const found = readAttachment(field);
  if (!found?.ok) throw new Error("no attachment"); // i18n-ignore: for developers
  const mine = await downloadAttachment(t.connect("t-sandra"), place, found.value, true);
  expect(openAttachment(found.value, place, mine ?? [])).toEqual({ ok: true, value: bytes });
  // That one entry's files, through the share only, and by nobody else
  for (const [token, asked] of [
    ["t-sandra", sharedChunk(other.id, 0, e2)],
    ["t-sandra", sharedChunk(other.id, 0)],
    ["t-sandra", chunkOf(file.id, 0)],
    ["t-sandra", sharedChunk(file.id, 1)],
    ["t-sandra", sharedChunk(file.id, "x")],
    ["t-sandra", `${path}/more`],
    ["t-sandra", `/x${path}`],
    ["t-max", path],
    ["t-petra", path],
    ["t-petra", chunkOf(file.id, 0)],
  ] as const)
    expect([token, asked, ...(await call(t, token, "GET", asked))]).toEqual([
      token,
      asked,
      ...notFound,
    ]);
  await unshare();
  expect(await call(t, "t-sandra", "GET", path)).toEqual(notFound);
  expect(await downloadAttachment(t.connect("t-sandra"), place, found.value, true)).toBe(undefined);
  // Both servers' clocks stand at 1_800_000_000 s: a share valid until then has just expired
  await shareWithSandra(t, 1_800_000_000);
  expect(await call(t, "t-sandra", "GET", path)).toEqual(notFound);
};

const chunksAreServedOnce = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t, file);
  const response = await ask(t, "t-max", "GET", chunkOf(file.id, 0));
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type")).toBe("application/octet-stream");
  await response.arrayBuffer();
  for (const [method, path] of [
    ["GET", chunkOf(file.id, 1)],
    ["GET", chunkOf(file.id, "00")],
    ["GET", chunkOf(file.id, 0, e2)],
    ["GET", filesOf()],
    ["DELETE", chunkOf(file.id, 0)],
    ["POST", chunkOf(file.id, 0)],
    ["GET", `${chunkOf(file.id, 0)}/more`],
    ["GET", `${filesOf()}/${encodeBytes(file.id)}`],
    ["PUT", sharedChunk(file.id, 0)],
    ["GET", chunkOf(file.id, 0).replace("/entries", "/x/entries")],
  ] as const)
    expect([method, path, ...(await call(t, "t-jonas", method, path))]).toEqual([
      method,
      path,
      ...notFound,
    ]);
};

const chunkLimitIsForChunks = async (t: Target) => {
  await bueroWithFiles(t);
  await shareWithSandra(t);
  const tooLong = new Uint8Array(MIB + 42);
  const chunk = chunkOf(id(0xf1), 0);
  const send = (token: string, method: string, path: string) =>
    call(t, token, method, path, tooLong);
  // Before any vault is looked up, as the limit of a record; Petra learns nothing from it
  expect(await send("t-petra", "PUT", chunk)).toEqual([413, { error: "too-large" }]);
  expect(await send("t-jonas", "POST", filesOf())).toEqual(invalid);
  expect(await send("t-jonas", "POST", chunk)).toEqual(notFound);
  for (const path of [`${chunk}/more`, chunk.replace("/entries", "/x/entries")])
    expect(await send("t-jonas", "PUT", path)).toEqual(notFound);
  // Through a share nothing is written
  expect(await send("t-sandra", "PUT", sharedChunk(id(0xf1), 0))).toEqual(notFound);
};

const vaultsAreApart = async (t: Target) => {
  const mine = sealed(10);
  await bueroWithFiles(t, mine);
  const { file, files } = await withLager(t);
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, [mine, file]))).toEqual([
    409,
    expect.objectContaining({ missing: [encodeBytes(file.id)] }),
  ]);
  const signer = { accountId: jonas.id, edSecretKey: jonas.ed.secretKey };
  const gone = { entry: toWire(deleteVault(signer, log, vaultId, 1_800_000_030)) };
  expect((await call(t, "t-jonas", "POST", `/api/vaults/${vault}/log`, gone))[0]).toBe(201);
  // The deleted vault's file is gone, ID included; the other vault's is as it was
  const announce = (of: Sealed) =>
    call(t, "t-jonas", "POST", files, { id: encodeBytes(of.id), length: of.length });
  expect(await announce(mine)).toEqual([201, { next: 0 }]);
  expect(await announce(file)).toEqual([200, { next: 1 }]);
};

const deletedVaultKeepsNoFiles = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t, file);
  await shareWithSandra(t);
  // A share reads and does nothing else, however whole the file is
  expect(await call(t, "t-sandra", "PUT", sharedChunk(file.id, 0), chunkAt(file, 0))).toEqual(
    notFound,
  );
  const signer = { accountId: jonas.id, edSecretKey: jonas.ed.secretKey };
  const gone = { entry: toWire(deleteVault(signer, log, vaultId, 1_800_000_030)) };
  expect((await call(t, "t-jonas", "POST", `/api/vaults/${vault}/log`, gone))[0]).toBe(201);
  expect(await call(t, "t-jonas", "GET", chunkOf(file.id, 0))).toEqual(notFound);
  expect(await call(t, "t-sandra", "GET", sharedChunk(file.id, 0))).toEqual(notFound);
  const again = { id: encodeBytes(file.id), length: file.length };
  expect(await call(t, "t-jonas", "POST", filesOf(), again)).toEqual(notFound);
};

export const attachmentContract = (target: () => Promise<Target>) =>
  describe("attached files (#195)", () => {
    it("brings a file from one device to another, chunk by chunk", async () =>
      fromOneDeviceToAnother(await target()));
    it("takes an upload only from an editor, of a padded length, from who announced it", async () =>
      onlyEditorsUpload(await target()));
    it("takes chunks in order, each exactly as long as it must be", async () =>
      chunksInOrderAndSize(await target()));
    it("goes on with an upload that broke off, and changes nothing once it is claimed", async () =>
      uploadsGoOn(await target()));
    it("stores no version that names a file it does not have whole, for this entry", async () =>
      entryNamesOnlyWholeFiles(await target()));
    it("releases a file the next signed version no longer names, and takes it back", async () =>
      removedFilesAreReleased(await target()));
    it("takes a tombstone for an entry with files only from a client that says so", async () =>
      tombstoneNamesNoFiles(await target()));
    it("lets a client from before files delete an entry whose files were removed", async () =>
      releasedFilesDoNotBlockOldClients(await target()));
    it("serves a file through a share of its entry, as long as the share is valid", async () =>
      sharesOpenTheEntrysFiles(await target()));
    it("serves claimed chunks with no-store, and has no other route for them", async () =>
      chunksAreServedOnce(await target()));
    it("neither claims nor releases an upload another member has open", async () =>
      openUploadsStayOpen(await target()));
    it("refuses a body over a chunk's size, on the routes for chunks only", async () =>
      chunkLimitIsForChunks(await target()));
    it("keeps the files of two vaults apart, also when one is deleted", async () =>
      vaultsAreApart(await target()));
    it("drops the files of a vault its manager deleted", async () =>
      deletedVaultKeepsNoFiles(await target()));
  });
