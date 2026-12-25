import { describe, expect, it, vi } from "vitest";
import { idKey } from "../membership/verify-log.ts";
import { AT_ONCE } from "./at-once.ts";
import { type Device, edit, emptyDevice, pull, type SyncContext, sync } from "./device.ts";
import { memoryServer, type SyncServer } from "./memory-server.ts";
import type { EntryRecord } from "./record.ts";
import { anna, bank, contextFor, id, jonas, withField } from "./test/fixtures.ts";

// Issue #339: an import of a hundred entries waited for each answer before it sent the next entry.
// Now it sends a few at once, and nothing a sync promised changes with it

const ids = Array.from({ length: 10 }, (_, i) => id(0xa0 + i));
const queued = (entries = ids, from: Device = emptyDevice()) =>
  entries.reduce((d, e) => edit(d, e, bank), from);
const ctx = () => contextFor(jonas);
const syncAtOnce = (d: Device, server: SyncServer, by: SyncContext, locked = () => false) =>
  sync(d, server, by, locked, AT_ONCE);
/** Long enough for everything that can go on without an answer */
const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A server whose answers wait until the test lets them go, in whatever order it likes */
const waiting = (real = memoryServer()) => {
  const open: { record: EntryRecord; answer: () => void; lose: () => void }[] = [];
  const sent: string[] = [];
  const server: SyncServer = {
    pull: async () => real.pull(),
    push: (record) => {
      sent.push(idKey(record.entryId));
      return new Promise((resolve, reject) => {
        open.push({
          record,
          answer: () => resolve(real.push(record)),
          lose: () => reject(new Error("no connection")),
        });
      });
    },
  };
  const takeNext = () => {
    const next = open.shift();
    if (!next) throw new Error("nothing sent");
    return next;
  };
  return { real, server, open, sent, takeNext };
};

describe("a sync with many changes", () => {
  it("sends a few at once, never more, in their order, and knows all of them after", async () => {
    const w = waiting();
    const done = syncAtOnce(queued(), w.server, ctx());
    await turn();
    expect(w.sent).toEqual(ids.slice(0, AT_ONCE).map(idKey));
    // The one sent last is answered first: only one more goes out
    w.open.pop()?.answer();
    await turn();
    expect(w.open).toHaveLength(AT_ONCE);
    while (w.open.length > 0) {
      expect(w.open.length).toBeLessThanOrEqual(AT_ONCE);
      w.takeNext().answer();
      await turn();
    }
    const { device, refused } = await done;
    expect(w.sent).toEqual(ids.map(idKey));
    expect([...device.known.keys()].toSorted()).toEqual(ids.map(idKey).toSorted());
    expect([device.queue, refused]).toEqual([[], []]);
  });

  it("sends one after the other unless asked", async () => {
    const w = waiting();
    const done = sync(queued(ids.slice(0, 2)), w.server, ctx());
    await turn();
    expect(w.open).toHaveLength(1);
    w.takeNext().answer();
    await turn();
    w.takeNext().answer();
    expect((await done).device.queue).toEqual([]);
  });

  it("begins nothing after a lost answer, and ends only when all that was sent has ended", async () => {
    const w = waiting();
    const ends: string[] = [];
    const done = syncAtOnce(queued(), w.server, ctx()).catch((error: Error) =>
      ends.push(error.message),
    );
    await turn();
    w.takeNext().lose();
    await turn();
    // Told now, the person would hear “not saved” while three more entries are on their way
    expect(ends).toEqual([]);
    while (w.open.length > 0) w.takeNext().answer();
    await done;
    expect(ends).toEqual(["no connection"]);
    expect(w.sent).toHaveLength(AT_ONCE);
  });

  it("does not try a conflict again once another answer got lost", async () => {
    const w = waiting();
    const [mine, next] = [id(0xb0), id(0xb1)];
    await sync(queued([mine]), w.real, ctx());
    // This device does not know the entry yet: its first version meets a conflict
    const held: (() => void)[] = [];
    const server: SyncServer = {
      ...w.server,
      pull: async () => {
        if (w.sent.length > 0) await new Promise<void>((resolve) => held.push(resolve));
        return w.sent.length > 0 ? w.real.pull() : [];
      },
    };
    const ended = expect(syncAtOnce(queued([mine, next]), server, ctx())).rejects.toThrow(
      "no connection",
    );
    await vi.waitFor(() => expect(w.open).toHaveLength(2));
    w.takeNext().answer();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    w.takeNext().lose();
    await turn();
    held[0]?.();
    await ended;
    expect(w.sent).toEqual([mine, next].map(idKey));
  });

  it("sends nothing more once the account is locked", async () => {
    const w = waiting();
    const account = { locked: false };
    const done = syncAtOnce(queued(), w.server, ctx(), () => account.locked);
    const ended = expect(done).rejects.toThrow("locked");
    await turn();
    account.locked = true;
    while (w.open.length > 0) w.takeNext().answer();
    await ended;
    expect(w.sent).toHaveLength(AT_ONCE);
  });

  it("names the entries the server did not take in their order, and stores the rest", async () => {
    const real = memoryServer();
    const full = new Set([ids[1], ids[4]].map((e) => idKey(e as Uint8Array)));
    const server: SyncServer = {
      pull: () => real.pull(),
      push: async (r) =>
        full.has(idKey(r.entryId)) ? { ok: false, refused: "storage" } : real.push(r),
    };
    const { device, limit } = await syncAtOnce(queued(), server, ctx());
    expect(device.queue.map((op) => op.entryId)).toEqual([ids[1], ids[4]]);
    expect(limit).toBe("storage");
    expect(real.pull()).toHaveLength(ids.length - 2);
  });
});

describe("a conflict while other changes are under way", () => {
  it("is merged, and what was stored next to its pull stays known", async () => {
    const [mine, next] = [ids[0], ids[1]] as [(typeof ids)[number], (typeof ids)[number]];
    const w = waiting();
    const { device } = await sync(queued([mine]), w.real, ctx());
    const atAnna = (await pull(emptyDevice(), w.real, contextFor(anna))).device;
    const changed = edit(device, mine, withField(bank, "password", "Jonas-2027!"));
    // The answer to the pull after the conflict is older than the entry stored next to it
    const held: (() => void)[] = [];
    const slow: SyncServer = {
      ...w.server,
      pull: async () => {
        const records = w.real.pull();
        if (w.sent.length > 0) await new Promise<void>((resolve) => held.push(resolve));
        return records;
      },
    };
    const done = syncAtOnce(queued([next], changed), slow, ctx());
    await vi.waitFor(() => expect(w.open).toHaveLength(2));
    await sync(edit(atAnna, mine, withField(bank, "user", "anna")), w.real, contextFor(anna));
    w.takeNext().answer();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    w.takeNext().answer();
    await turn();
    held[0]?.();
    await vi.waitFor(() => expect(w.open).toHaveLength(1));
    w.takeNext().answer();
    const after = await done;
    const value = (field: string) =>
      after.device.known.get(idKey(mine))?.content.fields.find((f) => f.id === field)?.value;
    expect([value("user"), value("password")]).toEqual(["anna", "Jonas-2027!"]);
    expect(after.device.known.get(idKey(next))?.version).toBe(1);
    expect([after.refused, after.device.queue]).toEqual([[], []]);
  });
});
