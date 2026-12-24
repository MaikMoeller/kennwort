// #184: „Neuen Stand annehmen“ against the sealed account state two devices share, and the lock
import { type AccountState, type AuditSeen, emptyState } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { headAt, serverOf } from "./audit.test-kit.ts";
import { headToKeep } from "./audit-remember.ts";
import { auditDeps } from "./audit-wiring.tsx";

const { events } = serverOf([{}, {}, {}, {}]).state;
const head = (length: number) => headAt(events, length);
const log = (length: number) => ({ events: events.slice(0, length), unchecked: [] });
const FORK: AuditSeen = { length: 3, hash: new Uint8Array(32), accepted: 0 };

/** The account as the state on the server stands; saving works like stateUpdater */
const account = (auditSeen: AuditSeen | undefined, reachable = true) => {
  const box: { state: AccountState } = {
    state: { ...emptyState(new Uint8Array(32)), auditSeen } as AccountState,
  };
  const accountKey = new Uint8Array(32).fill(7);
  const session = {
    opened: () => ({ state: box.state, accountKey }),
    updateState: async (_: unknown, change: (s: AccountState) => AccountState | undefined) => {
      if (!reachable) return { ok: false, error: "unreachable" };
      const next = change(box.state);
      if (!next) return { ok: false, error: "refused" };
      box.state = next;
      return { ok: true, value: next };
    },
  } as unknown as Session;
  const deps = auditDeps({ api: {} as never, session }, {} as VaultStore, () => true);
  return { deps, box, accountKey };
};

describe("the head in the account state", () => {
  it("is replaced by the one a person accepted, which then outlives the longer one", async () => {
    const seen = { ...head(4), accepted: 0 };
    const { deps, box } = account(seen);
    const accepted = { ...head(2), accepted: 1 };
    expect(await deps.accept(seen, head(2))).toEqual({ state: "accepted", seen: accepted });
    expect(box.state.auditSeen).toEqual(accepted);
    // A device that still held the old head remembers it once more
    expect(await deps.remember(log(4), seen)).toEqual(accepted);
    expect(box.state.auditSeen).toEqual(accepted);
  });

  it("stays when another device saved a different one meanwhile, and names that one", async () => {
    const { deps, box } = account(FORK);
    expect(await deps.accept({ ...head(3), accepted: 0 }, head(2))).toEqual({
      state: "changed",
      seen: FORK,
    });
    expect(box.state.auditSeen).toEqual(FORK);
    expect((await deps.accept(FORK, head(2))).state).toBe("accepted");
  });

  it("stays when the server cannot be reached", async () => {
    const seen = { ...head(4), accepted: 0 };
    const { deps, box } = account(seen, false);
    expect(await deps.accept(seen, head(2))).toEqual({ state: "failed" });
    expect(box.state.auditSeen).toEqual(seen);
  });

  it("attack: keeps a fork found once, however long the log a device remembers", async () => {
    const { deps, box } = account(FORK);
    expect(await deps.remember(log(4), undefined)).toEqual(FORK);
    expect(box.state.auditSeen).toEqual(FORK);
  });
});

describe("which head the account keeps", () => {
  const seen = { ...head(2), accepted: 1 };
  it("is the first one, and then the longer one of the same log and acceptance", () => {
    expect(headToKeep(log(3), undefined, undefined)).toEqual({ keep: { ...head(3), accepted: 0 } });
    expect(headToKeep(log(3), seen, seen)).toEqual({ keep: { ...head(3), accepted: 1 } });
  });

  it("stays when the log has nothing newer, or does not hold", () => {
    expect(headToKeep(log(2), seen, seen)).toEqual({});
    const problem = { problem: "changed", seq: 1 } as const;
    expect(headToKeep({ ...log(3), problem }, seen, seen)).toEqual({});
  });

  it("is named instead when the log is shorter, not loaded down to it, or was accepted since", () => {
    const longer = { ...head(4), accepted: 1 };
    expect(headToKeep(log(3), seen, longer)).toEqual({ other: longer });
    const top = { events: events.slice(3), unchecked: [] };
    expect(headToKeep(top, undefined, { ...head(2), accepted: 0 }).other).toBeDefined();
    expect(headToKeep(log(3), undefined, seen)).toEqual({ other: seen });
  });
});

it("knows a lock by the key it overwrote, also after the account was opened again", () => {
  const { deps, accountKey } = account(undefined);
  const locked = deps.watchLock();
  expect(locked()).toBe(false);
  accountKey.fill(0);
  expect(locked()).toBe(true);
});
