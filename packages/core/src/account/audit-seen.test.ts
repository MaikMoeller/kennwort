import { describe, expect, it } from "vitest";
import {
  AuditSeen,
  acceptAuditHead,
  forkedAuditHead,
  laterAuditSeen,
  mergeAuditSeen,
  sameAuditSeen,
} from "./audit-seen.ts";
import { emptyState, mergeStates, openState, sealState } from "./state.ts";

// #184, P-20: the head of the audit log this account saw, so a log cut at its end stands out
const head = (length: number, byte: number, accepted = 0) => ({
  length,
  hash: new Uint8Array(32).fill(byte),
  accepted,
});
const root = new Uint8Array(32).fill(1);

describe("the audit log's head in the account state", () => {
  it("is the longer one between two devices", () => {
    expect(laterAuditSeen(undefined, undefined)).toBeUndefined();
    expect(laterAuditSeen(head(3, 3), undefined)).toEqual(head(3, 3));
    expect(laterAuditSeen(undefined, head(3, 3))).toEqual(head(3, 3));
    expect(laterAuditSeen(head(3, 3), head(4, 4))).toEqual(head(4, 4));
    expect(laterAuditSeen(head(4, 4), head(3, 3))).toEqual(head(4, 4));
    expect(laterAuditSeen(head(4, 4), head(4, 4))).toEqual(head(4, 4));
  });

  it("attack: two devices shown two logs of one length keep a head no log fits", () => {
    expect(laterAuditSeen(head(4, 4), head(4, 5))).toEqual(head(4, 0));
    expect(laterAuditSeen(head(4, 5), head(4, 4))).toEqual(head(4, 0));
  });

  it("attack: a longer head of one of the two logs does not erase a fork already found", () => {
    const forked = laterAuditSeen(head(10, 1), head(10, 2));
    expect(forked).toEqual(head(10, 0));
    // One of the devices still holds its own head, sees more events and remembers them
    expect(laterAuditSeen(forked, head(11, 1))).toEqual(head(10, 0));
    expect(laterAuditSeen(head(11, 1), forked)).toEqual(head(10, 0));
    expect(laterAuditSeen(head(10, 0), head(12, 0))).toEqual(head(12, 0));
    // Only a person who accepts a log ends it
    expect(laterAuditSeen(forked, acceptAuditHead(forked, head(9, 1)))).toEqual(head(9, 1, 1));
  });

  it("attack: a head one device found contradicted outlives a longer one until a log is accepted", () => {
    const fork = forkedAuditHead(head(3, 3, 2));
    expect(fork).toEqual(head(3, 0, 2));
    expect(laterAuditSeen(head(30, 7, 2), fork)).toEqual(fork);
    expect(laterAuditSeen(fork, acceptAuditHead(fork, head(9, 9)))).toEqual(head(9, 9, 3));
  });

  it("is the same only with length, hash and acceptance", () => {
    expect(sameAuditSeen(undefined, undefined)).toBe(true);
    expect(sameAuditSeen(head(3, 3), undefined)).toBe(false);
    expect(sameAuditSeen(undefined, head(3, 3))).toBe(false);
    expect(sameAuditSeen(head(3, 3), head(3, 3))).toBe(true);
    for (const other of [head(4, 3), head(3, 4), head(3, 3, 1)])
      expect(sameAuditSeen(head(3, 3), other)).toBe(false);
  });

  it("is the one a person accepted last, however long the other is (after a restore)", () => {
    const old = head(20, 1);
    const accepted = acceptAuditHead(old, head(12, 2));
    expect(accepted).toEqual(head(12, 2, 1));
    // An old device with the longer head brings it back in neither order
    expect(laterAuditSeen(old, accepted)).toEqual(accepted);
    expect(laterAuditSeen(accepted, old)).toEqual(accepted);
    // From there on the longer one counts again, so another cut stands out
    expect(laterAuditSeen(accepted, head(15, 3, 1))).toEqual(head(15, 3, 1));
    expect(laterAuditSeen(head(15, 3, 1), accepted)).toEqual(head(15, 3, 1));
    expect(acceptAuditHead(head(15, 3, 1), head(9, 4))).toEqual(head(9, 4, 2));
    expect(acceptAuditHead(undefined, head(9, 4))).toEqual(head(9, 4, 1));
  });

  it("attack: two devices that accepted two logs of one length keep the fork visible", () => {
    expect(laterAuditSeen(head(4, 4, 2), head(4, 5, 2))).toEqual(head(4, 0, 2));
    expect(laterAuditSeen(head(4, 5, 2), head(4, 4, 2))).toEqual(head(4, 0, 2));
  });

  it("is in the merged state only once a log was seen", () => {
    expect(mergeAuditSeen({}, {})).toEqual({});
    expect(mergeAuditSeen({ auditSeen: head(3, 3) }, {})).toEqual({ auditSeen: head(3, 3) });
    const merged = mergeStates(
      { ...emptyState(root), auditSeen: head(3, 3) },
      { ...emptyState(root), auditSeen: head(5, 5) },
    );
    expect(merged).toMatchObject({ ok: true, value: { auditSeen: head(5, 5) } });
    const none = mergeStates(emptyState(root), emptyState(root));
    expect(none.ok && "auditSeen" in none.value).toBe(false);
  });

  it("survives sealing, and a state from before opens without one", () => {
    const key = new Uint8Array(32).fill(9);
    const id = new Uint8Array(16).fill(2);
    const state = { ...emptyState(root), auditSeen: head(7, 7, 3) };
    expect(openState(key, id, 1, sealState(key, id, 1, state))).toEqual({ ok: true, value: state });
    const before = openState(key, id, 1, sealState(key, id, 1, emptyState(root)));
    expect(before.ok && before.value.auditSeen).toBeUndefined();
  });

  it("is a number of events of at least one with a whole hash", () => {
    const wire = (length: unknown, hash = "A".repeat(43)) =>
      AuditSeen.safeParse({ length, hash }).success;
    expect(wire(1)).toBe(true);
    for (const bad of [0, -1, 1.5]) expect(wire(bad)).toBe(false);
    expect(wire(1, "AQI")).toBe(false);
    const counted = (accepted?: number) =>
      AuditSeen.safeParse({ length: 1, hash: "A".repeat(43), accepted }).data?.accepted;
    expect(counted()).toBe(0);
    expect(counted(2)).toBe(2);
    for (const bad of [-1, 0.5]) expect(counted(bad)).toBeUndefined();
  });
});
