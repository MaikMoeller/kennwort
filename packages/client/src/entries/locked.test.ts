import { describe, expect, it } from "vitest";
import type { Opened } from "../session/open-account.ts";
import { lockedSince } from "./locked.ts";

const account = (id: number, key = id) =>
  ({
    accountId: new Uint8Array(16).fill(id),
    accountKey: new Uint8Array(32).fill(key),
    token: "t",
  }) as Opened;

/** A session whose open account a test sets */
const session = (opened: Opened | undefined) => {
  const now = { opened };
  return { now, opened: () => now.opened };
};

describe("lockedSince", () => {
  it("is false while the account stays open, also with a newer state or a new token", () => {
    const anna = account(1);
    const s = session(anna);
    const locked = lockedSince(s);
    expect(locked()).toBe(false);
    s.now.opened = { ...anna, token: "new" };
    expect(locked()).toBe(false);
  });

  it("is true once locked, and stays so when the account is unlocked anew", () => {
    const anna = account(1);
    const s = session(anna);
    const locked = lockedSince(s);
    anna.accountKey.fill(0);
    s.now.opened = undefined;
    expect(locked()).toBe(true);
    s.now.opened = account(1);
    expect(locked()).toBe(true);
  });

  it("is true for another company's account, whose switch leaves this one open", () => {
    const s = session(account(1));
    const locked = lockedSince(s);
    s.now.opened = account(2);
    expect(locked()).toBe(true);
  });

  it("is true when nothing was open to begin with", () => {
    const s = session(undefined);
    const locked = lockedSince(s);
    s.now.opened = account(1);
    expect(locked()).toBe(true);
  });
});
