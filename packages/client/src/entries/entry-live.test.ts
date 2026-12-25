import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gatherChanges } from "./entry-live.ts";

// Issue #339: a colleague's import of 100 entries had every open app load the whole vault 14 times
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A server with a version for each change, and an app that sees the version its pulls began at */
const setup = () => {
  const vault = { version: 0, seen: 0 };
  const pull = vi.fn(async (_vault?: string) => {
    vault.seen = vault.version;
  });
  const named = gatherChanges(pull);
  const change = () => {
    vault.version += 1;
    named("buero");
  };
  return { vault, pull, named, change };
};

describe("gatherChanges", () => {
  it("pulls at once for a change that comes alone", async () => {
    const { vault, pull, change } = setup();
    change();
    expect(vault.seen).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    change();
    expect(vault.seen).toBe(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pull).toHaveBeenCalledTimes(2);
  });

  it.each([30, 90, 190])(
    "pulls at most three times for an import of 100, one each %i ms",
    async (ms) => {
      const { vault, pull, change } = setup();
      for (const _ of Array.from({ length: 100 })) {
        change();
        await vi.advanceTimersByTimeAsync(ms);
      }
      await vi.advanceTimersByTimeAsync(2_000);
      expect(vault.seen).toBe(100);
      expect(pull.mock.calls.length).toBeLessThanOrEqual(3);
    },
  );

  it("takes an import's pauses between its batches for the same burst", async () => {
    const { vault, pull, change } = setup();
    for (const index of Array.from({ length: 100 }, (_, i) => i)) {
      change();
      await vi.advanceTimersByTimeAsync(index % 25 === 24 ? 1_800 : 60);
    }
    await vi.advanceTimersByTimeAsync(2_000);
    expect(vault.seen).toBe(100);
    expect(pull.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("shows the second of two close changes two seconds later at the latest", async () => {
    const { vault, change } = setup();
    change();
    await vi.advanceTimersByTimeAsync(100);
    change();
    expect(vault.seen).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(vault.seen).toBe(2);
  });

  it("does not wait for the end of changes that never pause", async () => {
    const { vault, change } = setup();
    for (const _ of Array.from({ length: 60 })) {
      change();
      await vi.advanceTimersByTimeAsync(500);
      // Never more than ten seconds behind
      expect(vault.version - vault.seen).toBeLessThanOrEqual(21);
    }
  });

  it("keeps vaults apart, and pulls every vault at once when the channel came back", async () => {
    const { pull, named } = setup();
    named("buero");
    named("baustelle");
    named();
    expect(pull.mock.calls).toEqual([["buero"], ["baustelle"], []]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pull).toHaveBeenCalledTimes(3);
  });
});
