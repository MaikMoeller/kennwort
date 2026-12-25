import { afterEach, describe, expect, it, vi } from "vitest";
import { inTurns, PORTION_MS } from "./turns.ts";

// #293: long work leaves the page a turn after every portion; the clock is the test's

afterEach(() => vi.restoreAllMocks());

/** A clock that only `work` moves on */
const clock = () => {
  const at = { ms: 1000 };
  vi.spyOn(performance, "now").mockImplementation(() => at.ms);
  return {
    work: (ms: number) => {
      at.ms += ms;
    },
  };
};

/** Notes when the page would have had a turn: a task asked for before the work and after each turn */
const page = (log: unknown[]) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    log.push("page");
    port2.postMessage(undefined);
  };
  port2.postMessage(undefined);
  return () => port1.close();
};

describe("inTurns", () => {
  it("takes the items in their order and gives the page a turn after every portion", async () => {
    const { work } = clock();
    const log: unknown[] = [];
    const close = page(log);
    await inTurns([1, 2, 3, 4, 5], (item) => {
      log.push(item);
      work(PORTION_MS / 2);
    });
    log.push("done");
    close();
    expect(log.filter((x) => x !== "page")).toEqual([1, 2, 3, 4, 5, "done"]);
    const turns = [1, 2, 3, 4, 5].map((item) => log[log.indexOf(item) + 1] === "page");
    // Two items fill a portion; the last turn is before what the caller does next
    expect(turns).toEqual([false, true, false, true, true]);
  });

  it("does not wait at all when the work fits into one portion", async () => {
    const { work } = clock();
    const log: unknown[] = [];
    const done = inTurns([1, 2], (item) => {
      log.push(item);
      work(PORTION_MS - 1);
      if (item === 1) work(-1);
    }).then(() => log.push("done"));
    expect(log).toEqual([1, 2]);
    // Microtasks only: a turn would need a task
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(log).toEqual([1, 2, "done"]);
    await done;
  });

  it("closes the port of every turn, or a command-line program would never end", async () => {
    const { work } = clock();
    const close = vi.spyOn(MessagePort.prototype, "close");
    await inTurns([1, 2], () => work(PORTION_MS));
    // Before the second item and at the end
    expect(close).toHaveBeenCalledTimes(2);
  });

  it("ends with what an item throws, and takes no further one", async () => {
    clock();
    const seen: number[] = [];
    const run = inTurns([1, 2, 3], (item) => {
      seen.push(item);
      if (item === 2) throw new Error("locked");
    });
    await expect(run).rejects.toThrow("locked");
    expect(seen).toEqual([1, 2]);
  });

  it("does nothing with no items", async () => {
    clock();
    await inTurns([], () => expect.unreachable());
  });
});
