// Attached files on the server (#195, P-29), beyond the contract it shares with the stand-in: how
// much a company and an account may upload, also at the same time, what deletes files and when, and
// what a member who left can still reach
import { describe, expect, it } from "bun:test";
import { encodeBytes, recordToWire, removeAndRotate, toWire } from "@kennwort/core";
import { anna, jonas, log, max, trust, vaultId } from "@kennwort/core/testing";
import {
  bueroWithFiles,
  call,
  chunkAt,
  chunkOf,
  e1,
  e2,
  filesOf,
  forbidden,
  MIB,
  naming,
  notFound,
  read,
  recordOf,
  records,
  type Sealed,
  sealed,
  stored,
  tombstoneOf,
  upload,
  vault,
  version,
} from "@kennwort/core/testing/attachments";
import { attachmentLength } from "@kennwort/crypto";
import { eq } from "drizzle-orm";
import { attachments } from "../db/schema.ts";
import { OPEN_ATTACHMENTS } from "../limits/limits.ts";
import { attachmentSetup } from "../testing/attachment-setup.ts";
import { ids } from "../testing/sync-setup.ts";
import {
  ATTACHMENT_SWEEP_MS,
  RELEASED_MS,
  startAttachmentSweep,
  sweepAttachments,
  UNCLAIMED_MS,
} from "./attachment-sweep.ts";

const HOUR = 3_600_000;
const idOf = (file: Sealed) => encodeBytes(file.id);
const limit = (name: string) => [403, { error: "limit", limit: name }];
const announcement = (byte: number, length = 4096) => ({
  id: encodeBytes(new Uint8Array(16).fill(byte)),
  length,
});

describe("how much is attached (#195)", () => {
  it("takes a file of 25 MiB with its padding, and none larger", async () => {
    const { t, openBuero } = attachmentSetup();
    await openBuero();
    const most = attachmentLength(25 * MIB);
    const next = attachmentLength(most + 1);
    const announce = (byte: number, length: number) =>
      call(t, "t-jonas", "POST", filesOf(), announcement(byte, length));
    expect(await announce(1, next)).toEqual(limit("attachment-size"));
    expect(await announce(1, most)).toEqual([201, { next: 0 }]);
  });

  it("counts the padded length when it is announced, so uploads at the same time share one room", async () => {
    const { t, openBuero, held } = attachmentSetup({
      limits: { companyAttachmentBytes: 3 * 4096 },
    });
    await openBuero();
    const answers = await Promise.all(
      [1, 2, 3, 4, 5].map((byte) =>
        call(t, byte % 2 ? "t-jonas" : "t-anna", "POST", filesOf(), announcement(byte)),
      ),
    );
    expect(answers.filter(([status]) => status === 201)).toHaveLength(3);
    expect(answers.filter(([status]) => status !== 201)).toEqual([
      limit("attachments"),
      limit("attachments"),
    ]);
    expect(held().files).toHaveLength(3);
  });

  it("counts removed files until they are gone, and not what other companies attached", async () => {
    const { t, db, advance } = attachmentSetup({ limits: { companyAttachmentBytes: 4096 } });
    const file = sealed(10);
    await bueroWithFiles(t, file);
    db.$client.exec(
      `INSERT INTO vaults (id, company_id, created_at) VALUES ('lager', 'mueller', 1);
       INSERT INTO attachments (id, vault_id, entry_id, length, created_by, created_at, claimed_at)
         VALUES ('petras', 'lager', 'e', 1048576, '${ids.petra}', 1, 1)`,
    );
    expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, []))).toEqual(stored);
    const again = () => call(t, "t-jonas", "POST", filesOf(), announcement(1));
    expect(await again()).toEqual(limit("attachments"));
    advance(RELEASED_MS + HOUR);
    expect(sweepAttachments(db, 1_800_000_000_000 + RELEASED_MS + HOUR)).toBe(1);
    expect(await again()).toEqual([201, { next: 0 }]);
  });

  it("lets one account keep only so many uploads open; a claimed one no longer counts", async () => {
    const { t } = attachmentSetup();
    const file = sealed(10);
    await bueroWithFiles(t, file);
    const announce = (token: string, byte: number) =>
      call(t, token, "POST", filesOf(), announcement(byte));
    for (const byte of Array.from({ length: OPEN_ATTACHMENTS }, (_, i) => i + 1))
      expect(await announce("t-jonas", byte)).toEqual([201, { next: 0 }]);
    expect(await announce("t-jonas", 99)).toEqual(limit("open-attachments"));
    // An upload under way goes on, and Anna has her own
    expect(await announce("t-jonas", 1)).toEqual([200, { next: 0 }]);
    expect(await announce("t-anna", 99)).toEqual([201, { next: 0 }]);
  });
});

describe("how much one account may hold open (#195)", () => {
  const setup = async (limits: Parameters<typeof attachmentSetup>[0]) => {
    const { t, openBuero } = attachmentSetup(limits);
    await openBuero();
    return (token: string, byte: number, length: number) =>
      call(t, token, "POST", filesOf(), announcement(byte, length));
  };

  it("lets it reserve a quarter of the company's room, so two cannot lock out the others", async () => {
    const announce = await setup({
      limits: { attachmentBytes: MIB, companyAttachmentBytes: 16 * MIB },
    });
    for (const [token, first] of [
      ["t-jonas", 10],
      ["t-anna", 20],
    ] as const) {
      for (const byte of [0, 1, 2, 3])
        expect(await announce(token, first + byte, MIB)).toEqual([201, { next: 0 }]);
      expect(await announce(token, first + 4, 4096)).toEqual(limit("open-attachments"));
    }
  });

  it("always lets it reserve one file of the largest size", async () => {
    const most = attachmentLength(MIB);
    const announce = await setup({
      limits: { attachmentBytes: MIB, companyAttachmentBytes: 2 * MIB },
    });
    expect(await announce("t-jonas", 1, most)).toEqual([201, { next: 0 }]);
    expect(await announce("t-jonas", 2, 4096)).toEqual(limit("open-attachments"));
  });

  it("counts neither named files nor cancelled uploads", async () => {
    const { t } = attachmentSetup({
      limits: { attachmentBytes: MIB, companyAttachmentBytes: 4 * MIB },
    });
    await bueroWithFiles(t, sealed(MIB));
    const announce = (byte: number) =>
      call(t, "t-jonas", "POST", filesOf(), announcement(byte, MIB));
    expect(await announce(1)).toEqual([201, { next: 0 }]);
    expect(await announce(2)).toEqual(limit("open-attachments"));
    const first = `${filesOf()}/${announcement(1).id}`;
    expect(await call(t, "t-jonas", "DELETE", first)).toEqual([200, { cancelled: true }]);
    expect(await announce(2)).toEqual([201, { next: 0 }]);
  });
});

describe("files nobody needs any more (#195)", () => {
  it("deletes an upload 24 hours after its announcement, unless an entry claimed it", async () => {
    const { t, db, held, openBuero } = attachmentSetup();
    await openBuero();
    const [claimed, forgotten] = [sealed(10), sealed(MIB + 5000)];
    await upload(t, "t-jonas", claimed);
    await upload(t, "t-jonas", forgotten);
    expect(await call(t, "t-jonas", "PUT", records, version(jonas, 1, [claimed]))).toEqual(stored);
    const createdAt = db
      .select()
      .from(attachments)
      .where(eq(attachments.id, idOf(forgotten)))
      .get()?.createdAt as number;
    expect(sweepAttachments(db, createdAt + UNCLAIMED_MS - 1)).toBe(0);
    expect(held().chunks).toBe(3);
    expect(sweepAttachments(db, createdAt + UNCLAIMED_MS)).toBe(1);
    expect(held()).toEqual({ files: [idOf(claimed)], chunks: 1 });
  });

  it("deletes a removed file after 30 days, counted from the version that dropped it", async () => {
    const { t, db, held } = attachmentSetup();
    const file = sealed(10);
    await bueroWithFiles(t, file);
    expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, []))).toEqual(stored);
    const releasedAt = db.select().from(attachments).get()?.releasedAt as number;
    // A later version without it does not start the time anew
    expect(await call(t, "t-jonas", "PUT", records, version(jonas, 3, []))).toEqual(stored);
    expect(db.select().from(attachments).get()?.releasedAt).toBe(releasedAt);
    expect(sweepAttachments(db, releasedAt + RELEASED_MS - 1)).toBe(0);
    expect(await read(t, "t-max", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([200, true]);
    expect(sweepAttachments(db, releasedAt + RELEASED_MS)).toBe(1);
    expect(held()).toEqual({ files: [], chunks: 0 });
    // Too late to bring back: the version that names it is refused, so nothing points nowhere
    expect((await call(t, "t-jonas", "PUT", records, version(jonas, 4, [file])))[0]).toBe(409);
  });

  it("keeps a file for good that an old client's version brings back", async () => {
    const { t, db, held } = attachmentSetup();
    const file = sealed(10);
    await bueroWithFiles(t, file);
    expect(await call(t, "t-jonas", "PUT", records, version(jonas, 2, []))).toEqual(stored);
    const old = recordToWire(recordOf(anna, 3, [file]));
    expect(await call(t, "t-anna", "PUT", records, old)).toEqual(stored);
    expect(sweepAttachments(db, 1_800_000_000_000 + 2 * RELEASED_MS)).toBe(0);
    expect(held()).toEqual({ files: [idOf(file)], chunks: 1 });
  });

  it("claims a file or finds it gone, whichever of saving and sweeping comes first", async () => {
    const late = 1_800_000_000_000 + UNCLAIMED_MS + HOUR;
    const first = attachmentSetup();
    await first.openBuero();
    const file = sealed(10);
    await upload(first.t, "t-jonas", file);
    const save = (t: typeof first.t) =>
      call(t, "t-jonas", "PUT", records, version(jonas, 1, [file]));
    expect(await save(first.t)).toEqual(stored);
    expect(sweepAttachments(first.db, late)).toBe(0);
    const second = attachmentSetup();
    await second.openBuero();
    await upload(second.t, "t-jonas", file);
    // The sweep runs while the version is on its way
    const [answer] = await Promise.all([save(second.t), sweepAttachments(second.db, late)]);
    expect(answer).toEqual([409, { error: "attachments", missing: [idOf(file)], current: null }]);
    expect(await call(second.t, "t-jonas", "GET", records)).toEqual([200, []]);
    // Nor does a chunk come to an upload that is gone
    const chunk = chunkOf(file.id, 0);
    expect(await call(second.t, "t-jonas", "PUT", chunk, chunkAt(file, 0))).toEqual(notFound);
  });

  it("sweeps at the start and every hour", async () => {
    const { t, db, held, openBuero } = attachmentSetup();
    await openBuero();
    await upload(t, "t-jonas", sealed(10));
    const started: { ms: number; run: () => void }[] = [];
    const clock = { now: 1_800_000_000_000 };
    const timers = {
      after: () => {},
      every: (ms: number, run: () => void) => void started.push({ ms, run }),
    };
    startAttachmentSweep({ db, now: () => clock.now }, timers);
    expect(held().files).toHaveLength(1);
    expect(started.map(({ ms }) => ms)).toEqual([ATTACHMENT_SWEEP_MS]);
    clock.now += UNCLAIMED_MS + HOUR;
    started[0]?.run();
    expect(held()).toEqual({ files: [], chunks: 0 });
    await upload(t, "t-jonas", sealed(10));
    startAttachmentSweep({ db, now: () => clock.now + UNCLAIMED_MS }, timers);
    expect(held().files).toEqual([]);
  });
});

describe("files and who is gone (#195)", () => {
  it("serves nothing to a member removed from the vault, and takes nothing", async () => {
    const { t } = attachmentSetup();
    const [file, open] = [sealed(MIB + 5000), sealed(MIB + 5000)];
    await bueroWithFiles(t, file);
    const mine = { id: idOf(open), length: open.length };
    expect((await call(t, "t-anna", "POST", filesOf(), mine))[0]).toBe(201);
    const signer = { accountId: jonas.id, edSecretKey: jonas.ed.secretKey };
    const exit = removeAndRotate(signer, log, vaultId, anna.id, trust, 1_800_000_030);
    if (!exit.ok) throw new Error(exit.error);
    const removal = { entry: toWire(exit.value.entries[0]) };
    expect((await call(t, "t-jonas", "POST", `/api/vaults/${vault}/log`, removal))[0]).toBe(201);
    // Between two chunks: she has read the first one and gets no second
    expect(await call(t, "t-anna", "GET", chunkOf(file.id, 1))).toEqual(notFound);
    expect(await call(t, "t-anna", "PUT", chunkOf(open.id, 0), chunkAt(open, 0))).toEqual(notFound);
    expect(await call(t, "t-anna", "POST", filesOf(), mine)).toEqual(notFound);
    expect((await call(t, "t-max", "PUT", chunkOf(open.id, 0), chunkAt(open, 0)))[0]).toBe(403);
  });

  it("drops the open uploads of an account that leaves the company, not what entries name", async () => {
    const { t, held } = attachmentSetup();
    const file = sealed(10);
    await bueroWithFiles(t);
    await upload(t, "t-anna", file);
    expect(await call(t, "t-anna", "PUT", records, version(anna, 2, [file]))).toEqual(stored);
    await upload(t, "t-anna", sealed(10));
    await upload(t, "t-jonas", sealed(10));
    expect(held().files).toHaveLength(3);
    expect((await call(t, "t-jonas", "DELETE", `/api/members/${ids.anna}`))[0]).toBe(200);
    expect(held().files).toHaveLength(2);
    expect(await read(t, "t-max", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([200, true]);
  });

  it("deletes with a tombstone the files of that entry only", async () => {
    const { t, held } = attachmentSetup();
    const file = sealed(10);
    await bueroWithFiles(t, file);
    const other = sealed(10, { vaultId, entryId: e2 });
    await upload(t, "t-anna", other, { vaultId, entryId: e2 });
    expect(await call(t, "t-jonas", "PUT", records, naming(tombstoneOf(jonas, 2), []))).toEqual(
      stored,
    );
    expect(held()).toEqual({ files: [idOf(other)], chunks: 1 });
  });

  it("stores no version when another device was faster, and leaves the files alone", async () => {
    const { t, db } = attachmentSetup();
    const [first, second] = [sealed(10), sealed(10)];
    await bueroWithFiles(t, first);
    await upload(t, "t-anna", second);
    // Anna still works on version 1, which is there already
    const [status, body] = await call(t, "t-anna", "PUT", records, version(anna, 1, [second]));
    expect([status, Object.keys(body)]).toEqual([409, ["current"]]);
    const state = (file: Sealed) => {
      const row = db
        .select()
        .from(attachments)
        .where(eq(attachments.id, idOf(file)))
        .get();
      return [row?.claimedAt != null, row?.releasedAt];
    };
    expect([state(first), state(second)]).toEqual([
      [true, null],
      [false, null],
    ]);
  });
});

describe("a reader and files (#195)", () => {
  it("neither uploads nor releases", async () => {
    const { t } = attachmentSetup();
    const file = sealed(10, { vaultId, entryId: e1 });
    await bueroWithFiles(t, file);
    expect(await call(t, "t-max", "PUT", records, version(max, 2, []))).toEqual(forbidden);
    expect(await call(t, "t-max", "POST", filesOf(), announcement(1))).toEqual(forbidden);
    expect(await read(t, "t-max", chunkOf(file.id, 0), chunkAt(file, 0))).toEqual([200, true]);
  });
});
