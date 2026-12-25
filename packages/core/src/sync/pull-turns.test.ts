import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flipByte, lyingServer } from "../adversary/lying-server.ts";
import { edit, emptyDevice, pull, sync } from "./device.ts";
import { memoryServer } from "./memory-server.ts";
import type { EntryRecord } from "./record.ts";
import { bank, contextFor, id, jonas, max, withField } from "./test/fixtures.ts";

// #293: a pull checks its records in turns with the page. Whatever comes in between, no check is
// left out, and a lock ends it

const e1 = id(0xe1);
const e2 = id(0xe2);
const e3 = id(0xe3);
const e4 = id(0xe4);

/** Every record a turn of its own; counts the tasks of the page that ran in between */
beforeEach(() => {
  const at = { ms: 0 };
  vi.spyOn(performance, "now").mockImplementation(() => {
    at.ms += 1000;
    return at.ms;
  });
});
afterEach(() => vi.restoreAllMocks());

/** Jonas's four entries on the server, the first one in two versions */
const filled = async () => {
  const server = memoryServer();
  const ctx = contextFor(jonas);
  const queued = [e1, e2, e3, e4].reduce((d, e) => edit(d, e, bank), emptyDevice());
  const first = await sync(queued, server, ctx);
  const v1 = server.pull();
  const later = edit(first.device, e1, withField(bank, "user", "neu"));
  const { device } = await sync(later, server, ctx);
  return { server, ctx, device, v1 };
};

/** Runs `then` in the first task the page gets while something works in turns */
const inBetween = (then: () => void) => setImmediate(then);

describe("a pull in turns", () => {
  it("lets the page work in between and refuses what a lying server sends, in its order", async () => {
    const { server, ctx, device, v1 } = await filled();
    const byReader = await (async () => {
      const own = memoryServer();
      await sync(edit(emptyDevice(), id(0xe5), bank), own, contextFor(max));
      return own.pull();
    })();
    const lying = lyingServer(server, {
      pull: (records) => [
        ...byReader,
        // e1 rolled back to version 1, e2 changed, e3 as it is, e4 hidden
        v1[0] as EntryRecord,
        { ...(records[1] as EntryRecord), version: 2 },
        records[2] as EntryRecord,
        { ...(records[2] as EntryRecord), entryId: id(0xe6), epoch: 7 },
        {
          ...(records[2] as EntryRecord),
          entryId: id(0xe7),
          signature: flipByte(byReader[0]?.signature as Uint8Array),
        },
      ],
    });
    const page = vi.fn();
    inBetween(page);
    const pulled = await pull(device, lying, ctx);
    expect(page).toHaveBeenCalled();
    expect(pulled.refused).toEqual([
      { entryId: id(0xe5), version: 1, error: "not-editor" },
      { entryId: e1, version: 1, error: "rollback" },
      { entryId: e2, version: 2, error: "bad-signature" },
      { entryId: id(0xe6), version: 1, error: "newer-epoch" },
      { entryId: id(0xe7), version: 1, error: "bad-signature" },
      { entryId: e4, version: 1, error: "missing" },
    ]);
    expect(pulled.device).toEqual(device);
  });

  it("ends with a lock in between and opens nothing more", async () => {
    const { server, ctx } = await filled();
    const asked: boolean[] = [];
    const state = { locked: false };
    inBetween(() => {
      state.locked = true;
    });
    const locked = () => {
      asked.push(state.locked);
      return state.locked;
    };
    await expect(pull(emptyDevice(), server, ctx, locked)).rejects.toThrow("locked");
    // Asked before every record, and not again once it said so
    expect(asked.at(-1)).toBe(true);
    expect(asked.filter(Boolean)).toHaveLength(1);
    expect(asked.length).toBeLessThanOrEqual(4);
  });

  it("gives nothing when the lock came with the last record, or before an empty answer", async () => {
    const { server, ctx } = await filled();
    const state = { asked: 0 };
    const afterLast = () => {
      state.asked += 1;
      return state.asked > 4;
    };
    await expect(pull(emptyDevice(), server, ctx, afterLast)).rejects.toThrow("locked");
    await expect(pull(emptyDevice(), memoryServer(), ctx, () => true)).rejects.toThrow("locked");
  });

  it("goes on while nobody locks", async () => {
    const { server, ctx, device } = await filled();
    const pulled = await pull(emptyDevice(), server, ctx, () => false);
    expect(pulled).toEqual({ device: { ...device, queue: [] }, refused: [] });
  });
});
