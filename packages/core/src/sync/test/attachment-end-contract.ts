// The contract for how attached files end (#195, P-29): an old client, which says nothing of files,
// never makes one go; an open upload goes when its sender cancels it. Run like attachment-contract.ts.
import { describe, expect, it } from "vitest";
import { cancelAttachment } from "../attachment-transfer.ts";
import { encodeBytes } from "../bytes.ts";
import { recordToWire } from "../record.ts";
import {
  bueroWithFiles,
  call,
  chunkAt,
  chunkOf,
  e1,
  e2,
  filesOf,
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
  version,
} from "./attachment-kit.ts";
import { openBuero } from "./buero.ts";
import type { Target } from "./contract.ts";
import { anna, jonas } from "./fixtures.ts";

/** Jonas removes the file; Anna's old client then brings the version back that names it */
const broughtBackByAnOldClient = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t, file);
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, []))).toEqual(stored);
  const old = recordToWire(recordOf(anna, 3, [file]));
  expect(await call(t, "t-anna", "PUT", records, old)).toEqual(stored);
  return file;
};

const oldClientsBringFilesBack = async (t: Target) => {
  const file = await broughtBackByAnOldClient(t);
  // As the newest version names it again, a share opens it again
  await shareWithSandra(t);
  const shared = await read(t, "t-sandra", sharedChunk(file.id, 0), chunkAt(file, 0));
  expect(shared).toEqual([200, true]);
};

const oldClientsMoveNoFileAway = async (t: Target) => {
  const file = await broughtBackByAnOldClient(t);
  expect(await call(t, "t-anna", "PUT", records, tombstoneOf(anna, 4))).toEqual([
    409,
    expect.objectContaining({ error: "attachments", missing: [] }),
  ]);
  expect(await read(t, "t-max", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([200, true]);
  // A client that knows files says it has dealt with them
  const dealtWith = naming(tombstoneOf(anna, 4), []);
  expect(await call(t, "t-anna", "PUT", records, dealtWith)).toEqual(stored);
  expect(await call(t, "t-max", "GET", chunkOf(file.id, 0))).toEqual(notFound);
};

const oldClientsClaimNoUpload = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t);
  await upload(t, "t-jonas", file);
  const old = recordToWire(recordOf(anna, 2, []));
  expect(await call(t, "t-anna", "PUT", records, old)).toEqual(stored);
  expect(await call(t, "t-jonas", "GET", chunkOf(file.id, 0))).toEqual(notFound);
};

const pathOf = (file: Sealed, entryId = e1) => `${filesOf(entryId)}/${encodeBytes(file.id)}`;

const openUploadsCanBeCancelled = async (t: Target) => {
  await openBuero(t);
  const [file, other] = [sealed(10), sealed(10)];
  await upload(t, "t-jonas", file);
  await upload(t, "t-jonas", other);
  expect(await call(t, "t-jonas", "DELETE", pathOf(file))).toEqual([200, { cancelled: true }]);
  expect(await call(t, "t-jonas", "DELETE", pathOf(file))).toEqual(notFound);
  // Nothing of it is left: no version can name it, and the ID is free for a new start
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 1, [file]))).toEqual([
    409,
    expect.objectContaining({ error: "attachments", missing: [encodeBytes(file.id)] }),
  ]);
  const body = { id: encodeBytes(file.id), length: file.length };
  expect(await call(t, "t-jonas", "POST", filesOf(), body)).toEqual([201, { next: 0 }]);
  // The other upload is untouched
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 1, [other]))).toEqual(stored);
};

const onlyTheSenderCancels = async (t: Target) => {
  await openBuero(t);
  const file = sealed(10);
  await upload(t, "t-jonas", file);
  // A manager's upload is no editor's, no reader's and no stranger's to end
  for (const token of ["t-anna", "t-max", "t-sandra", "t-petra"])
    expect(await call(t, token, "DELETE", pathOf(file))).toEqual(notFound);
  expect(await call(t, "t-jonas", "DELETE", pathOf(file, e2))).toEqual(notFound);
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 1, [file]))).toEqual(stored);
};

const namedFilesCannotBeCancelled = async (t: Target) => {
  const file = sealed(10);
  await bueroWithFiles(t, file);
  const claimed = [409, { error: "claimed" }];
  expect(await call(t, "t-jonas", "DELETE", pathOf(file))).toEqual(claimed);
  expect(await cancelAttachment(t.connect("t-jonas"), place, file.id)).toBe(false);
  // A removed one neither: an earlier version names it
  expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, []))).toEqual(stored);
  expect(await call(t, "t-jonas", "DELETE", pathOf(file))).toEqual(claimed);
  expect(await read(t, "t-max", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([200, true]);
};

const clientsCancel = async (t: Target) => {
  await openBuero(t);
  const file = sealed(10);
  await upload(t, "t-jonas", file);
  const cancel = () => cancelAttachment(t.connect("t-jonas"), place, file.id);
  expect(await cancel()).toBe(true);
  // Once more after an answer that got lost
  expect(await cancel()).toBe(true);
  const put = await call(t, "t-jonas", "PUT", chunkOf(file.id, 0), chunkAt(file, 0));
  expect(put).toEqual(notFound);
};

export const attachmentEndContract = (target: () => Promise<Target>) =>
  describe("the end of an attached file (#195, P-29)", () => {
    it("takes a removed file back with a version of an old client", async () =>
      oldClientsBringFilesBack(await target()));
    it("refuses an old client's tombstone after that", async () =>
      oldClientsMoveNoFileAway(await target()));
    it("claims no open upload with a version of an old client", async () =>
      oldClientsClaimNoUpload(await target()));
    it("cancels an open upload", async () => openUploadsCanBeCancelled(await target()));
    it("cancels an upload for its sender only", async () => onlyTheSenderCancels(await target()));
    it("cancels no file a version has named", async () =>
      namedFilesCannotBeCancelled(await target()));
    it("cancels through the client, also twice", async () => clientsCancel(await target()));
  });
