import { describe, expect, it } from "vitest";
import type { LogEntry } from "../membership/log-entry.ts";
import { encodeBytes } from "./bytes.ts";
import { trust } from "./test/fixtures.ts";
import { around, b, needsAllOf, raw, refuses } from "./test/wire-cases.ts";
import {
  CertificateWire,
  LogAppend,
  LogEntryWire,
  SeqWire,
  StaleLogWire,
  toWire,
  VaultIdWire,
  VaultKeysWire,
  VaultListWire,
  VaultLogWire,
  VaultRequestsWire,
  WRAPPED_VAULT_KEY_LENGTH,
} from "./wire.ts";

const certificate = [...trust.certificates.values()][0];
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
const json = (value: Record<string, unknown>) => JSON.parse(JSON.stringify(toWire(value)));

describe("wire schemas", () => {
  it("read back a log entry and a certificate from JSON", () => {
    expect(LogEntryWire.parse(json(entry))).toEqual(entry);
    expect(CertificateWire.parse(json(certificate as unknown as Record<string, unknown>))).toEqual(
      certificate,
    );
  });

  it("refuse unknown actions and roles, negative numbers and keys of the wrong length", () => {
    expect(LogEntryWire.safeParse({ ...json(entry), action: "promote" }).success).toBe(false);
    expect(LogEntryWire.safeParse({ ...json(entry), role: "owner" }).success).toBe(false);
    expect(LogEntryWire.safeParse({ ...json(entry), seq: -1 }).success).toBe(false);
    expect(LogEntryWire.safeParse({ ...json(entry), signature: "AAAA" }).success).toBe(false);
    const cert = json(certificate as unknown as Record<string, unknown>);
    expect(CertificateWire.safeParse({ ...cert, edPublicKey: "AAAA" }).success).toBe(false);
    expect(CertificateWire.safeParse({ ...cert, role: "manage" }).success).toBe(false);
  });

  it.each(["create", "add", "remove", "role", "rotate"])("accept the action %s", (action) => {
    expect(LogEntryWire.safeParse({ ...json(entry), action }).success).toBe(true);
  });

  it.each(["read", "edit", "manage", ""])("accept the vault role %j", (role) => {
    expect(LogEntryWire.safeParse({ ...json(entry), role }).success).toBe(true);
  });

  it.each(["owner", "admin", "member"])("accept the company role %s", (role) => {
    const cert = json(certificate as unknown as Record<string, unknown>);
    expect(CertificateWire.safeParse({ ...cert, role }).success).toBe(true);
  });
});

// K-305 part 2: what GET /api/vaults, /log and /keys answer
describe("vault wire schemas", () => {
  const id = encodeBytes(new Uint8Array(16).fill(1));
  const name = encodeBytes(new Uint8Array(42).fill(2));

  it("reads the list with sealed names, or none yet", () => {
    const listed = VaultListWire.parse({
      vaults: [
        { id, name, nameEpoch: 0 },
        { id, name: null, nameEpoch: null },
      ],
    });
    expect(listed.vaults[0]?.id).toEqual(new Uint8Array(16).fill(1));
    expect(listed.vaults[0]?.name).toEqual(new Uint8Array(42).fill(2));
    expect(listed.vaults[1]).toEqual({
      id: new Uint8Array(16).fill(1),
      name: null,
      nameEpoch: null,
    });
    const gone = { id, name: null, nameEpoch: null, deleted: true };
    expect(VaultListWire.parse({ vaults: [gone] }).vaults[0]?.deleted).toBe(true);
    for (const vault of [
      { ...gone, deleted: false },
      { name, nameEpoch: 0 },
      { id: encodeBytes(new Uint8Array(15)), name, nameEpoch: 0 },
      { id, nameEpoch: 0 },
      { id, name },
      { id, name, nameEpoch: 0.5 },
    ])
      expect(VaultListWire.safeParse({ vaults: [vault] }).success).toBe(false);
    expect(VaultListWire.safeParse({}).success).toBe(false);
  });

  it("reads the log only as signed entries", () => {
    expect(VaultLogWire.parse({ entries: [] })).toEqual({ entries: [] });
    expect(VaultLogWire.safeParse({}).success).toBe(false);
    expect(VaultLogWire.safeParse({ entries: [{ seq: 0 }] }).success).toBe(false);
  });

  it("reads the keys by epoch", () => {
    const wrapped = encodeBytes(new Uint8Array(3).fill(4));
    expect(VaultKeysWire.parse({ keys: [{ epoch: 0, wrapped }] })).toEqual({
      keys: [{ epoch: 0, wrapped: new Uint8Array(3).fill(4) }],
    });
    for (const key of [{ wrapped }, { epoch: 0 }, { epoch: -1, wrapped }, { epoch: 1.5, wrapped }])
      expect(VaultKeysWire.safeParse({ keys: [key] }).success).toBe(false);
    expect(VaultKeysWire.safeParse({}).success).toBe(false);
  });
});

// K-305 part 4: the access requests a manager sees
describe("VaultRequestsWire", () => {
  it("reads who asked and when, and nothing else", () => {
    const accountId = encodeBytes(new Uint8Array(16).fill(5));
    expect(VaultRequestsWire.parse({ requests: [{ accountId, requestedAt: 7 }] })).toEqual({
      requests: [{ accountId: new Uint8Array(16).fill(5), requestedAt: 7 }],
    });
    for (const request of [
      { requestedAt: 7 },
      { accountId },
      { accountId: encodeBytes(new Uint8Array(15)), requestedAt: 7 },
      { accountId, requestedAt: -1 },
      { accountId, requestedAt: 1.5 },
    ])
      expect(VaultRequestsWire.safeParse({ requests: [request] }).success).toBe(false);
    expect(VaultRequestsWire.safeParse({}).success).toBe(false);
  });
});

// What a client sends for a vault and what it gets back (issue #169)
describe("creating a vault and writing its log", () => {
  it("takes an ID of 16 bytes", () => {
    expect(VaultIdWire.parse({ id: b(16, 1) })).toEqual({ id: raw(16, 1) });
    refuses(VaultIdWire, { id: b(16) }, { id: [...around(16), undefined] });
  });

  it("takes an entry alone or with a name and wrapped keys of 1194 bytes", () => {
    expect(WRAPPED_VAULT_KEY_LENGTH).toBe(1194);
    expect(LogAppend.parse({ entry: json(entry) })).toEqual({ entry });
    const key = { accountId: b(16, 1), wrapped: b(1194, 2) };
    const body = {
      entry: json(entry),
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
