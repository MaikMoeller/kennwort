// Issue #248: AK opened with the Recovery Key for a renewal the server does not
// take is overwritten, on every attempt (P-03, AGENTS.md "Nie")
import { encodeBytes } from "@kennwort/core";
import { describe, expect, it, vi } from "vitest";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";

const seen = vi.hoisted(() => ({ opened: [] as Uint8Array[] }));
vi.mock("@kennwort/core", async (original) => {
  const real = await original<typeof import("@kennwort/core")>();
  return {
    ...real,
    unlockWithRecoveryKey: (...args: Parameters<typeof real.unlockWithRecoveryKey>) => {
      const unlocked = real.unlockWithRecoveryKey(...args);
      if (unlocked.ok) seen.opened.push(unlocked.value.accountKey);
      return unlocked;
    },
  };
});

const zeroed = (key: Uint8Array) => key.length === 32 && key.every((byte) => byte === 0);

const recoverWith = async (answer?: "stale" | "failed" | "unreachable") => {
  const api = fakeApi();
  const first = createSession({ api, storage: memory(), derive });
  const made = await first.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  first.lock();
  seen.opened.length = 0;
  const session = createSession({
    api: { ...api, ...(answer ? { replaceUnlock: async () => answer } : {}) },
    storage: memory(),
    derive,
  });
  const { recoveryKey, accountId } = made.value;
  const result = await session.recover(recoveryKey, "Rohr Zange Ventil", encodeBytes(accountId));
  return { result, wiped: seen.opened.map(zeroed) };
};

describe("AK opened with the Recovery Key", () => {
  it("is overwritten when the server refuses the new ways, and after every stale attempt", async () => {
    const failed = await recoverWith("failed");
    expect(failed.result).toEqual({ ok: false, error: "unconfirmed" });
    expect(failed.wiped).toEqual([true]);
    const lost = await recoverWith("unreachable");
    expect(lost.result).toEqual({ ok: false, error: "unconfirmed" });
    expect(lost.wiped).toEqual([true]);
    const stale = await recoverWith("stale");
    expect(stale.result).toEqual({ ok: false, error: "unexpected" });
    expect(stale.wiped).toEqual([true, true]);
  });

  it("stays the open account's when the server took them", async () => {
    const { result, wiped } = await recoverWith();
    expect(result.ok).toBe(true);
    expect(wiped).toEqual([false]);
  });
});
