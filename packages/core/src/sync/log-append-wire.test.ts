import { describe, expect, it } from "vitest";
import type { LogEntry } from "../membership/log-entry.ts";
import {
  LogAppend,
  SeqWire,
  StaleLogWire,
  VaultIdWire,
  WRAPPED_VAULT_KEY_LENGTH,
} from "./log-append-wire.ts";
import { around, b, needsAllOf, raw, refuses } from "./test/wire-cases.ts";
import { toWire } from "./wire.ts";

const entry: LogEntry = {
  vaultId: new Uint8Array(16).fill(1),
  seq: 3,
  prevHash: new Uint8Array(32).fill(2),
  epoch: 1,
  action: "add",
  accountId: new Uint8Array(16).fill(3),
  fingerprint: new Uint8Array(32).fill(4),
  role: "edit",
  validUntil: 0,
  vkCommitment: new Uint8Array(32).fill(5),
  time: 1_800_000_000,
  signerId: new Uint8Array(16).fill(6),
  lastSeen: new Uint8Array(),
  signature: new Uint8Array(65).fill(7),
};

// What a client sends for a vault and what it gets back (issue #169)
describe("creating a vault and writing its log", () => {
  it("takes an ID of 16 bytes", () => {
    expect(VaultIdWire.parse({ id: b(16, 1) })).toEqual({ id: raw(16, 1) });
    refuses(VaultIdWire, { id: b(16) }, { id: [...around(16), undefined] });
  });

  it("takes an entry alone or with a name and wrapped keys of 1194 bytes", () => {
    expect(WRAPPED_VAULT_KEY_LENGTH).toBe(1194);
    expect(LogAppend.parse({ entry: toWire(entry) })).toEqual({ entry });
    const key = { accountId: b(16, 1), wrapped: b(1194, 2) };
    const body = {
      entry: toWire(entry),
      name: b(42, 3),
      wrappedKey: b(1194, 4),
      wrappedKeys: [key],
    };
    expect(LogAppend.parse(body)).toEqual({
      entry,
      name: raw(42, 3),
      wrappedKey: raw(1194, 4),
      wrappedKeys: [{ accountId: raw(16, 1), wrapped: raw(1194, 2) }],
    });
    needsAllOf(LogAppend, body, ["name", "wrappedKey", "wrappedKeys"]);
    refuses(LogAppend, body, {
      entry: [{}],
      name: [b(41), b(442)],
      wrappedKey: around(1194),
      wrappedKeys: [
        [{ wrapped: key.wrapped }],
        ...around(16).map((accountId) => [{ ...key, accountId }]),
        ...around(1194).map((wrapped) => [{ ...key, wrapped }]),
      ],
    });
    expect(LogAppend.safeParse({ ...body, name: b(441) }).success).toBe(true);
  });

  it("answers with the entry's place, or how long the log has become", () => {
    expect(SeqWire.parse({ seq: 0 })).toEqual({ seq: 0 });
    refuses(SeqWire, { seq: 0 }, { seq: [-1, 0.5, undefined] });
    const stale = { error: "stale", seq: 2 };
    expect(StaleLogWire.parse(stale)).toEqual(stale);
    needsAllOf(StaleLogWire, stale);
    refuses(StaleLogWire, stale, { error: ["taken"] });
  });
});
