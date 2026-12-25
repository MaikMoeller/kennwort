import { describe, expect, it } from "vitest";
import { idKey } from "../membership/verify-log.ts";
import { type Device, edit, emptyDevice, type Known, pull, sync } from "./device.ts";
import { memoryServer } from "./memory-server.ts";
import { leaving, moveIn, moveOn } from "./move.ts";
import { anna, bank, contextFor, id, jonas } from "./test/fixtures.ts";
import { purge, restore } from "./trash.ts";

const e1 = id(0xe1);
const marked = {
  ...bank,
  toChange: [{ account: "AAAAAAAAAAAAAAAAAAAAAA", at: 1_800_000_000, fields: ["password"] }],
};

describe("an entry arriving from another vault", () => {
  it("is a new entry with what it had, change marks included, and out of the trash", async () => {
    const server = memoryServer();
    const queued = moveIn(emptyDevice(), e1, { ...marked, trashedAt: 1_800_000_100 });
    expect(queued.queue).toEqual([{ entryId: e1, base: undefined, content: marked }]);
    await sync(queued, server, contextFor(jonas));
    const laptop = await pull(emptyDevice(), server, contextFor(anna));
    expect(laptop.device.known.get(idKey(e1))).toMatchObject({ version: 1, content: marked });
    // a change made in a dialog would have dropped the marks of an entry it does not know
    expect(edit(emptyDevice(), e1, marked).queue[0]?.content).toEqual(bank);
  });

  it("takes no ID the vault already has, waiting or known", async () => {
    const server = memoryServer();
    const waiting = edit(emptyDevice(), e1, bank);
    expect(moveIn(waiting, e1, marked)).toBe(waiting);
    expect(moveIn(waiting, id(0xe2), marked).queue.map((op) => op.entryId[0])).toEqual([
      0xe1, 0xe2,
    ]);
    const known = (await sync(waiting, server, contextFor(jonas))).device;
    expect(moveIn(known, e1, marked)).toBe(known);
    expect(moveIn(known, id(0xe2), marked).queue.length).toBe(1);
  });
});

describe("an entry arriving in steps (#195)", () => {
  const trashed = { ...marked, trashedAt: 1_800_000_100 };

  it("is built up in the trash with its marks, and comes out of it with the last step", async () => {
    const server = memoryServer();
    const first = moveOn(emptyDevice(), e1, trashed, 0);
    expect(first.queue).toEqual([{ entryId: e1, base: undefined, content: trashed, exact: true }]);
    const stored = (await sync(first, server, contextFor(jonas))).device;
    const other = edit(stored, id(0xe2), bank);
    const step = moveOn(other, e1, { ...trashed, title: "halb" }, 1);
    const last = moveOn(step, e1, marked, 1);
    expect(last.queue).toEqual([
      other.queue[0],
      { entryId: e1, base: { version: 1, content: trashed }, content: marked, exact: true },
    ]);
    await sync(last, server, contextFor(jonas));
    const laptop = await pull(emptyDevice(), server, contextFor(anna));
    expect(laptop.device.known.get(idKey(e1))).toMatchObject({ version: 2, content: marked });
  });

  it("writes only above the version it wrote last", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    const known = (await sync(edit(emptyDevice(), e1, trashed), server, ctx)).device;
    expect(moveOn(known, e1, marked, 0)).toBe(known);
    expect(moveOn(known, e1, marked, 2)).toBe(known);
    expect(moveOn(emptyDevice(), e1, marked, 1).queue).toEqual([]);
    const gone = (await sync(purge(known, e1), server, ctx)).device;
    expect(moveOn(gone, e1, marked, 2)).toBe(gone);
  });

  it("is given up, not merged, once someone else had a hand in it", async () => {
    for (const meddle of [
      (device: Device) => restore(device, e1),
      (device: Device) => purge(device, e1),
    ]) {
      const server = memoryServer();
      const mine = (await sync(moveOn(emptyDevice(), e1, trashed, 0), server, contextFor(jonas)))
        .device;
      const other = (await pull(emptyDevice(), server, contextFor(anna))).device;
      const theirs = (await sync(meddle(other), server, contextFor(anna))).device;
      const done = await sync(moveOn(mine, e1, marked, 1), server, contextFor(jonas));
      expect(done.device.queue).toEqual([]);
      const now = done.device.known.get(idKey(e1));
      expect(now).toMatchObject({ version: 2 });
      expect(now?.content).toEqual(theirs.known.get(idKey(e1))?.content);
    }
    // Someone else's entry under the same new ID
    const server = memoryServer();
    await sync(edit(emptyDevice(), e1, bank), server, contextFor(anna));
    const late = await sync(moveOn(emptyDevice(), e1, marked, 0), server, contextFor(jonas));
    expect(late.device.queue).toEqual([]);
    expect(late.device.known.get(idKey(e1))).toMatchObject({ version: 1, content: bank });
  });
});

describe("an entry leaving its vault", () => {
  const known = (content = bank, epoch = 0): Known => ({
    entryId: e1,
    version: 3,
    content,
    key: { entryKey: new Uint8Array(32), epoch },
  });
  const device = (queue: Device["queue"] = [], entry = known()): Device => ({
    known: new Map([[idKey(e1), entry]]),
    queue,
  });
  const max = { account: "MMMMMMMMMMMMMMMMMMMMMA", at: 1_800_000_300, epochs: [0] };
  const newPassword = {
    ...bank,
    fields: bank.fields.map((f) => (f.id === "password" ? { ...f, value: "Neu-2028!" } : f)),
  };

  it("takes the change that waits on the device over what the server has", () => {
    expect(leaving(device(), e1, [])).toEqual(bank);
    const waiting = edit(device(), e1, newPassword);
    expect(leaving(waiting, e1, [])).toEqual(newPassword);
    // another entry's waiting change is not this entry's content
    expect(leaving(edit(device(), id(0xe2), newPassword), e1, [])).toEqual(bank);
  });

  it("marks what someone who left could read in the epoch of its newest version (P-11)", () => {
    expect(leaving(device(), e1, [max])).toEqual({
      ...bank,
      toChange: [{ account: max.account, at: max.at, fields: ["password"] }],
    });
    // not who held only other epochs' keys, nor a secret the waiting change gives a new value
    expect(leaving(device([], known(bank, 1)), e1, [max])).toEqual(bank);
    expect(leaving(edit(device(), e1, newPassword), e1, [max])).toEqual(newPassword);
    // two who left, both marks
    const sandra = { ...max, account: "SSSSSSSSSSSSSSSSSSSSSA", epochs: [1, 0] };
    expect(leaving(device(), e1, [max, sandra])?.toChange?.map((m) => m.account)).toEqual([
      max.account,
      sandra.account,
    ]);
  });

  it("leaves without new marks when the device holds no key of it, so no epoch either", () => {
    const { key: _, ...keyless } = known();
    expect(leaving(device([], keyless), e1, [max])).toEqual(bank);
  });

  it("is nothing for an entry the device does not know, one that is gone or about to be", () => {
    expect(leaving(emptyDevice(), e1, [])).toBeUndefined();
    expect(leaving(edit(emptyDevice(), e1, bank), e1, [])).toBeUndefined();
    expect(leaving(device([], { ...known(), gone: true }), e1, [])).toBeUndefined();
    expect(leaving(purge(device(), e1), e1, [])).toBeUndefined();
  });
});
