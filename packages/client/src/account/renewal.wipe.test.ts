import { createAccount, emptyState, type Stored } from "@kennwort/core";
import { passphraseKeysWith } from "@kennwort/crypto";
import { describe, expect, it, vi } from "vitest";
import { type RenewalApi, renewKeys } from "./renewal.ts";

// Follow-up to #185: the passphrase check opens a copy of AK from the server's box only to compare
// it with the open account's; that copy is overwritten, as a change of the passphrase does (P-12,
// AGENTS.md "Nie")
const seen = vi.hoisted(() => ({ opened: [] as Uint8Array[] }));
vi.mock("@kennwort/core", async (original) => {
  const real = await original<typeof import("@kennwort/core")>();
  return {
    ...real,
    unlockWithPassphrase: (...args: Parameters<typeof real.unlockWithPassphrase>) => {
      const unlocked = real.unlockWithPassphrase(...args);
      if (unlocked.ok) seen.opened.push(unlocked.value.accountKey);
      return unlocked;
    },
  };
});

const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
const PASSPHRASE = "Annas Passphrase lang genug";
const anna = createAccount(PASSPHRASE, emptyState(new Uint8Array(32).fill(1)), { derive: quick });
const stored: Stored = {
  accountId: anna.accountId,
  accountSalt: anna.upload.accountSalt,
  keyBlock: anna.upload.keyBlock,
  state: anna.upload.state,
  stateCounter: 0,
  unlock: anna.upload.unlock,
};
const api: RenewalApi = {
  keys: async () => stored,
  rekey: async () => "ok",
  auditAction: async () => true,
};
const opened = {
  accountId: anna.accountId,
  accountKey: anna.accountKey,
  keyBlock: anna.keyBlock,
  state: anna.state,
  token: "t-anna",
};
const input = {
  passphrase: PASSPHRASE,
  secretKey: anna.secretKey,
  rings: [],
  derive: quick,
  me: undefined,
  keep: () => true,
};
const zeroed = (bytes: Uint8Array | undefined) =>
  bytes !== undefined && bytes.length === 32 && bytes.every((byte) => byte === 0);
const lastOpened = () => {
  const key = seen.opened.at(-1);
  seen.opened.length = 0;
  return key;
};

describe("AK opened to check the passphrase before a renewal", () => {
  it("is overwritten after a renewal; the open account keeps its own", async () => {
    expect((await renewKeys(api, opened, input)).ok).toBe(true);
    expect(zeroed(lastOpened())).toBe(true);
    expect(anna.accountKey.some((byte) => byte !== 0)).toBe(true);
  });

  it("is overwritten when it is not the open account's key", async () => {
    const other = { ...opened, accountKey: new Uint8Array(32).fill(9) };
    expect(await renewKeys(api, other, input)).toEqual({ ok: false, error: "unclear" });
    expect(zeroed(lastOpened())).toBe(true);
  });
});
