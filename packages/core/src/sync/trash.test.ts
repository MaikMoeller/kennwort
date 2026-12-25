import { digest, ed25519KeyPair, encode, sign } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { idKey } from "../membership/verify-log.ts";
import { mergeContent } from "./content.ts";
import { type Device, edit, emptyDevice, pull, rotateEntries, sync } from "./device.ts";
import { memoryServer } from "./memory-server.ts";
import {
  EntryRecord,
  isTombstone,
  openRecord,
  recordToWire,
  sealRecord,
  sealTombstone,
} from "./record.ts";
import { resaveBy, restoreRefused } from "./resave.ts";
import {
  anna,
  bank,
  contextFor,
  id,
  jonas,
  log,
  max,
  trust,
  vaultId,
  withField,
} from "./test/fixtures.ts";
import { purge, purgeVersion, restore, trash } from "./trash.ts";

const e1 = id(0xe1);
const T = 1_800_000_150;
const knownOf = (device: Device, entryId = e1) => device.known.get(idKey(entryId));

/** Jonas saved the bank entry; Anna's laptop has pulled it */
const saved = async () => {
  const server = memoryServer();
  const phone = (await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas))).device;
  const laptop = (await pull(emptyDevice(), server, contextFor(anna))).device;
  return { server, phone, laptop };
};

describe("the trash (P-09)", () => {
  it("moves an entry to the trash as its next version and shows that on another device", async () => {
    const { server, phone, laptop } = await saved();
    const trashed = await sync(trash(laptop, e1, T), server, contextFor(anna));
    expect(trashed.device.queue).toEqual([]);
    expect(knownOf(trashed.device)).toMatchObject({
      version: 2,
      content: { ...bank, trashedAt: T },
    });
    const seen = await pull(phone, server, contextFor(jonas));
    expect(seen.refused).toEqual([]);
    expect(knownOf(seen.device)?.content.trashedAt).toBe(T);
  });

  it("restores an entry from the trash with everything it had", async () => {
    const { server, phone, laptop } = await saved();
    const trashed = (await sync(trash(laptop, e1, T), server, contextFor(anna))).device;
    const back = await sync(restore(trashed, e1), server, contextFor(anna));
    expect(knownOf(back.device)).toMatchObject({ version: 3, content: bank });
    expect(knownOf(back.device)?.content).not.toHaveProperty("trashedAt");
    expect(knownOf((await pull(phone, server, contextFor(jonas))).device)?.content).toEqual(bank);
  });

  it("leaves an entry in the trash as it is when it is moved there again", async () => {
    const { server, laptop } = await saved();
    const queued = trash(laptop, e1, T);
    expect(trash(queued, e1, T + 60)).toBe(queued);
    const trashed = (await sync(queued, server, contextFor(anna))).device;
    expect(trash(trashed, e1, T + 60)).toBe(trashed);
    expect(restore(laptop, e1)).toBe(laptop);
  });

  it("deletes for good an entry whose move to the trash still waited, in its place", async () => {
    const { server, laptop } = await saved();
    const other = edit(laptop, id(0xe2), bank);
    const queued = purge(trash(other, e1, T), e1);
    expect(queued.queue.map((op) => [op.entryId[0], op.gone ?? false])).toEqual([
      [0xe2, false],
      [0xe1, true],
    ]);
    expect(queued.queue[1]?.base).toEqual({ version: 1, content: { ...bank, trashedAt: T } });
    const gone = await sync(queued, server, contextFor(anna));
    expect(knownOf(gone.device)).toMatchObject({ version: 2, gone: true });
    expect(server.versions(e1).map((r) => r.version)).toEqual([2]);
  });

  it("leaves a device as it is for an entry it does not know", () => {
    const device = emptyDevice();
    expect(trash(device, e1, T)).toBe(device);
    expect(restore(device, e1)).toBe(device);
    expect(purge(device, e1)).toBe(device);
  });

  it("keeps an edit another device made while this one moved the entry to the trash", async () => {
    const { server, phone, laptop } = await saved();
    const changed = withField(bank, "password", "Neu-2027!");
    await sync(edit(phone, e1, changed), server, contextFor(jonas));
    const trashed = await sync(trash(laptop, e1, T), server, contextFor(anna));
    expect(knownOf(trashed.device)).toMatchObject({
      version: 3,
      content: { ...changed, trashedAt: T },
    });
  });

  it("merges the trash mark like any other value: the side that changed it wins", () => {
    const inTrash = { ...bank, trashedAt: T };
    expect(mergeContent(bank, inTrash, bank, T).trashedAt).toBe(T);
    expect(mergeContent(bank, bank, inTrash, T).trashedAt).toBe(T);
    expect(mergeContent(inTrash, bank, inTrash, T)).not.toHaveProperty("trashedAt");
    expect(mergeContent(inTrash, inTrash, bank, T)).not.toHaveProperty("trashedAt");
    expect(mergeContent(bank, bank, bank, T)).not.toHaveProperty("trashedAt");
  });
});

describe("the tombstone (P-09)", () => {
  /** As saved, and Anna moved the entry to the trash and then deleted it for good */
  const purged = async () => {
    const { server, phone, laptop } = await saved();
    const trashed = (await sync(trash(laptop, e1, T), server, contextFor(anna))).device;
    const gone = await sync(purge(trashed, e1), server, contextFor(anna));
    return { server, phone, laptop: gone.device, gone };
  };

  it("deletes for good with a signed tombstone as the next version, without key or content", async () => {
    const { server, gone } = await purged();
    expect(gone.device.queue).toEqual([]);
    expect(gone.refused).toEqual([]);
    expect(knownOf(gone.device)).toMatchObject({ version: 3, gone: true });
    const [record] = server.pull();
    expect(record).toMatchObject({
      version: 3,
      entryKey: new Uint8Array(),
      content: new Uint8Array(),
    });
    expect(isTombstone(record as EntryRecord)).toBe(true);
    expect(EntryRecord.parse(recordToWire(record as EntryRecord))).toEqual(record);
  });

  it("tells another device, which then knows the entry as gone", async () => {
    const { server, phone } = await purged();
    const seen = await pull(phone, server, contextFor(jonas));
    expect(seen.refused).toEqual([]);
    expect(knownOf(seen.device)).toMatchObject({ version: 3, gone: true });
    // and stays quiet on the next pull: the tombstone is what the server shows from now on
    expect((await pull(seen.device, server, contextFor(jonas))).refused).toEqual([]);
  });

  it("makes the server drop the earlier versions and take no entry above a tombstone", async () => {
    const { server } = await purged();
    expect(server.versions(e1).map((r) => r.version)).toEqual([3]);
    const ctx = contextFor(jonas);
    const above = sealRecord(ctx.author, ctx.ring, e1, 4, bank, ctx.lastSeen);
    expect(server.push(above)).toMatchObject({ ok: false, current: { version: 3 } });
    expect(server.push(sealTombstone(ctx.author, ctx.ring, e1, 4, ctx.lastSeen))).toEqual({
      ok: true,
    });
  });

  it("opens a tombstone as no content", async () => {
    const { server } = await purged();
    const [record] = server.pull() as [EntryRecord];
    expect(openRecord(record, contextFor(anna).ring, log, trust, 0)).toEqual({
      ok: false,
      error: "gone",
    });
  });

  // The literal at the end was checked once against Ed25519 of node:crypto over the same message
  // (enc of "kennwort/sig/v1", "entry" and the fields), apart from this code: the self-check of
  // pull request 236
  it("is signed as an entry whose key and content are empty (test vector)", () => {
    const author = {
      id: id(0x10),
      edSecretKey: ed25519KeyPair(new Uint8Array(32).fill(0x10)).secretKey,
    };
    const record = sealTombstone(
      author,
      { vaultId, epoch: 2, vaultKey: new Uint8Array(32) },
      e1,
      7,
      id(0xaa),
    );
    expect(record).toMatchObject({ vaultId, entryId: e1, version: 7, epoch: 2, author: author.id });
    const empty = digest(encode(new Uint8Array(), new Uint8Array()));
    expect(record.signature).toEqual(
      sign(author.edSecretKey, "entry", vaultId, e1, 7, 2, empty, id(0xaa)),
    );
    expect(Buffer.from(record.signature).toString("hex")).toMatchInlineSnapshot(
      `"01be59fef4ce54195014112833d2e81a120f150aff0dc3d37bc31fe146b9490798be54715cc0c4274c94880dde83a39f3f688bf94ff64d6ceb41ed61ed63d42d0b"`,
    );
  });

  it("drops a change made on a device that had not heard the entry is gone", async () => {
    const { server, phone } = await purged();
    const late = await sync(
      edit(phone, e1, withField(bank, "password", "Zu-spaet!")),
      server,
      contextFor(jonas),
    );
    expect(late.device.queue).toEqual([]);
    expect(knownOf(late.device)).toMatchObject({ version: 3, gone: true });
    expect(server.pull().map((r) => r.version)).toEqual([3]);
  });

  it("does not edit, trash or restore what is gone", async () => {
    const { laptop } = await purged();
    expect(edit(laptop, e1, bank)).toBe(laptop);
    expect(trash(laptop, e1, T)).toBe(laptop);
    expect(restore(laptop, e1)).toBe(laptop);
    expect(purge(laptop, e1)).toBe(laptop);
  });

  it("does not delete for good what another device restored meanwhile", async () => {
    const { server, phone, laptop } = await saved();
    const trashed = (await sync(trash(laptop, e1, T), server, contextFor(anna))).device;
    const onPhone = (await pull(phone, server, contextFor(jonas))).device;
    await sync(restore(onPhone, e1), server, contextFor(jonas));
    const result = await sync(purge(trashed, e1), server, contextFor(anna));
    expect(result.device.queue).toEqual([]);
    expect(knownOf(result.device)).toMatchObject({ version: 3, content: bank });
    expect(knownOf(result.device)?.gone).toBeUndefined();
  });

  it("does not delete for good what another device restored and deleted anew", async () => {
    const { server, phone, laptop } = await saved();
    const trashed = (await sync(trash(laptop, e1, T), server, contextFor(anna))).device;
    let onPhone = (await pull(phone, server, contextFor(jonas))).device;
    onPhone = (await sync(restore(onPhone, e1), server, contextFor(jonas))).device;
    await sync(trash(onPhone, e1, T + 3600), server, contextFor(jonas));
    // The laptop still shows the trash of before: its thirty days are not this entry's any more
    const result = await sync(purge(trashed, e1), server, contextFor(anna));
    expect(result.device.queue).toEqual([]);
    expect(knownOf(result.device)).toMatchObject({
      version: 4,
      content: { ...bank, trashedAt: T + 3600 },
    });
    expect(knownOf(result.device)?.gone).toBeUndefined();
  });

  it("still deletes for good an entry that got a new version in the trash", async () => {
    const { server, phone, laptop } = await saved();
    const trashed = (await sync(trash(laptop, e1, T), server, contextFor(anna))).device;
    const onPhone = (await pull(phone, server, contextFor(jonas))).device;
    // a rotation writes it anew, as it lies there
    await sync(rotateEntries(onPhone), server, contextFor(jonas));
    const gone = await sync(purge(trashed, e1), server, contextFor(anna));
    expect(knownOf(gone.device)).toMatchObject({ version: 4, gone: true });
  });

  it("deletes an entry that is not in the trash for good, whatever was changed meanwhile", async () => {
    const { server, phone, laptop } = await saved();
    await sync(
      edit(phone, e1, withField(bank, "password", "Neu-2027!")),
      server,
      contextFor(jonas),
    );
    const gone = await sync(purge(laptop, e1), server, contextFor(anna));
    expect(knownOf(gone.device)).toEqual({
      entryId: e1,
      version: 3,
      content: { type: "note", title: "", fields: [], tags: [], favorite: false, history: [] },
      key: { entryKey: new Uint8Array(), epoch: 0 },
      gone: true,
    });
  });

  it("deletes for good an entry it saw outside the trash, also once another device moved it there", async () => {
    const { server, phone, laptop } = await saved();
    await sync(trash(phone, e1, T), server, contextFor(jonas));
    const gone = await sync(purge(laptop, e1), server, contextFor(anna));
    expect(knownOf(gone.device)).toMatchObject({ version: 3, gone: true });
  });

  it("writes no second tombstone for an entry another device deleted, in the trash or not", async () => {
    const { server, phone, laptop } = await saved();
    let onPhone = (await sync(trash(phone, e1, T), server, contextFor(jonas))).device;
    onPhone = (await sync(purge(onPhone, e1), server, contextFor(jonas))).device;
    const late = await sync(purge(laptop, e1), server, contextFor(anna));
    expect(late.device.queue).toEqual([]);
    expect(server.pull().map((r) => [r.version, idKey(r.author)])).toEqual([[3, idKey(jonas.id)]]);
  });

  it("takes a deletion that names no version it started from", async () => {
    const { server, laptop } = await saved();
    const op = { entryId: e1, base: undefined, content: bank, gone: true as const };
    // of an entry the device does not know: nothing to write
    const unknown = await sync(
      { ...emptyDevice(), queue: [{ ...op, entryId: id(0xe9) }] },
      server,
      contextFor(anna),
    );
    expect(unknown.device.queue).toEqual([]);
    expect(server.pull().length).toBe(1);
    expect(server.versions(id(0xe9))).toEqual([]);
    const gone = await sync({ ...laptop, queue: [op] }, server, contextFor(anna));
    expect(knownOf(gone.device)).toMatchObject({ version: 2, gone: true });
    // and of one that is gone already: nothing more
    const again = await sync({ ...gone.device, queue: [op] }, server, contextFor(anna));
    expect(again.device.queue).toEqual([]);
    expect(server.pull().map((r) => r.version)).toEqual([2]);
  });

  it("tells a tombstone from a record that lacks only its key or only its content", () => {
    const some = new Uint8Array(1);
    const none = new Uint8Array();
    expect(isTombstone({ entryKey: none, content: none })).toBe(true);
    expect(isTombstone({ entryKey: none, content: some })).toBe(false);
    expect(isTombstone({ entryKey: some, content: none })).toBe(false);
  });

  it("re-saves what already waits for an entry as it waits, and nothing twice", async () => {
    const { server, phone } = await saved();
    const changed = withField(bank, "password", "Wartet-2027!");
    const waiting = edit(phone, e1, changed);
    const other = edit(phone, id(0xe2), bank);
    expect(resaveBy(waiting, server.pull(), jonas.id)).toBe(waiting);
    expect(resaveBy(other, server.pull(), jonas.id).queue.map((op) => op.entryId[0])).toEqual([
      0xe2, 0xe1,
    ]);
  });

  it("restores a tombstone that counts above one a reader wrote, as a tombstone", async () => {
    const { server, phone } = await saved();
    let device = (await sync(trash(phone, e1, T), server, contextFor(jonas))).device;
    device = (await sync(purge(device, e1), server, contextFor(jonas))).device;
    const counts = server.pull()[0] as EntryRecord;
    const ofReader = sealTombstone(
      contextFor(max).author,
      contextFor(max).ring,
      e1,
      4,
      new Uint8Array(),
    );
    const restored = restoreRefused(emptyDevice(), [[counts, ofReader]], contextFor(jonas));
    expect(restored.known.get(idKey(e1))).toMatchObject({ version: 3, gone: true });
    expect(restored.queue.map((op) => [op.gone, op.base?.version])).toEqual([[true, 3]]);
  });

  it("writes one tombstone when two devices delete the same entry for good", async () => {
    const { server, phone, laptop } = await saved();
    const trashed = (await sync(trash(laptop, e1, T), server, contextFor(anna))).device;
    const onPhone = (await pull(phone, server, contextFor(jonas))).device;
    await sync(purge(trashed, e1), server, contextFor(anna));
    const second = await sync(purge(onPhone, e1), server, contextFor(jonas));
    expect(second.device.queue).toEqual([]);
    expect(server.pull().map((r) => [r.version, idKey(r.author)])).toEqual([[3, idKey(anna.id)]]);
  });

  it("writes a tombstone anew in a rotation and when its author is reduced to reading", async () => {
    const { server, phone } = await purged();
    const onPhone = (await pull(phone, server, contextFor(jonas))).device;
    const rotated = await sync(rotateEntries(onPhone), server, contextFor(jonas));
    expect(knownOf(rotated.device)).toMatchObject({ version: 4, gone: true });
    expect(isTombstone(server.pull()[0] as EntryRecord)).toBe(true);
    const annaAgain = (await pull(emptyDevice(), server, contextFor(anna))).device;
    const mine = await sync(purge(annaAgain, e1), server, contextFor(anna));
    expect(knownOf(mine.device)?.version).toBe(4);
    const resaved = await sync(
      resaveBy(rotated.device, server.pull(), jonas.id),
      server,
      contextFor(jonas),
    );
    expect(knownOf(resaved.device)).toMatchObject({ version: 5, gone: true });
    expect(server.pull().map((r) => [r.version, isTombstone(r)])).toEqual([[5, true]]);
  });
});

describe("deleting one version for good", () => {
  it("ends the entry at this version, in place of a change that waits", async () => {
    const { server, laptop } = await saved();
    const other = edit(edit(laptop, id(0xe2), bank), e1, { ...bank, title: "wartet" });
    const queued = purgeVersion(other, e1, 1);
    expect(queued.queue.map((op) => [op.entryId[0], op.gone, op.exact])).toEqual([
      [0xe2, undefined, undefined],
      [0xe1, true, true],
    ]);
    const done = await sync(queued, server, contextFor(anna));
    expect(knownOf(done.device)).toMatchObject({ version: 2, gone: true });
  });

  it("deletes nothing the device knows in another version, or not at all", async () => {
    const { laptop } = await saved();
    expect(purgeVersion(laptop, e1, 2)).toBe(laptop);
    expect(purgeVersion(laptop, id(0xe2), 1)).toBe(laptop);
  });

  it("leaves what someone wrote meanwhile, and keeps nothing waiting", async () => {
    const { server, phone, laptop } = await saved();
    await sync(edit(phone, e1, { ...bank, title: "neu" }), server, contextFor(jonas));
    const done = await sync(purgeVersion(laptop, e1, 1), server, contextFor(anna));
    expect(done.device.queue).toEqual([]);
    expect(knownOf(done.device)).toMatchObject({ version: 2, content: { title: "neu" } });
    expect(await server.pull()).toHaveLength(1);
  });
});

describe("a change that ended without a write", () => {
  const settledOf = (done: Awaited<ReturnType<typeof sync>>) =>
    done.settled?.map((entryId) => entryId[0]);

  it("names no change this device wrote", async () => {
    const { server, laptop } = await saved();
    const done = await sync(purge(laptop, e1), server, contextFor(anna));
    expect(knownOf(done.device)?.gone).toBe(true);
    expect(done).not.toHaveProperty("settled");
  });

  it("names a deletion someone else made before, and not the one this device made", async () => {
    const { server, phone, laptop } = await saved();
    const e2 = id(0xe2);
    const both = (await sync(edit(laptop, e2, bank), server, contextFor(anna))).device;
    await sync(purge(phone, e1), server, contextFor(jonas));
    const done = await sync(purge(purge(both, e1), e2), server, contextFor(anna));
    expect(settledOf(done)).toEqual([0xe1]);
    expect(done.device.queue).toEqual([]);
    expect(knownOf(done.device, e2)?.gone).toBe(true);
  });

  it("names its own deletion too when the server stored it and answered with a conflict", async () => {
    const { server, laptop } = await saved();
    const answersConflict = {
      pull: server.pull,
      push: (record: EntryRecord) => {
        server.push(record);
        return { ok: false as const, current: undefined };
      },
    };
    const done = await sync(purge(laptop, e1), answersConflict, contextFor(anna));
    expect(settledOf(done)).toEqual([0xe1]);
    expect(knownOf(done.device)).toMatchObject({ version: 2, gone: true });
  });
});
