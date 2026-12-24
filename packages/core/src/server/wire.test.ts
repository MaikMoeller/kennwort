import { describe, expect, it } from "vitest";
import { needsAllOf, refuses } from "../sync/test/wire-cases.ts";
import {
  AccountsWire,
  AccountWire,
  DoneWire,
  HealthWire,
  LimitWire,
  OperatorStatusWire,
  PrivacyExportWire,
  RangeWire,
  RefusedWire,
} from "./wire.ts";

describe("what every part of the server answers", () => {
  it.each([
    "ok",
    "stored",
    "removed",
    "revoked",
    "cancelled",
    "confirmed",
    "certified",
    "named",
    "left",
    "changed",
  ])("says %s only when it is", (word) => {
    expect(DoneWire.parse({ [word]: true })).toEqual({ [word]: true });
    expect(DoneWire.safeParse({ [word]: false }).success).toBe(false);
  });

  it("knows no other word for done, and a refusal with its reason", () => {
    for (const bad of [{}, { done: true }, true])
      expect(DoneWire.safeParse(bad).success).toBe(false);
    expect(RefusedWire.parse({ error: "x" })).toEqual({ error: "x" });
    refuses(RefusedWire, { error: "x" }, { error: ["", 1, undefined] });
  });

  it("names the limit that kept something out", () => {
    const limit = { error: "limit", limit: "storage" };
    expect(LimitWire.parse(limit)).toEqual(limit);
    needsAllOf(LimitWire, limit);
    refuses(LimitWire, limit, { error: ["other"], limit: ["people", ""] });
    for (const name of ["vaults", "account-vaults", "versions"])
      expect(LimitWire.safeParse({ ...limit, limit: name }).success).toBe(true);
  });

  it("lists accounts by ID and time", () => {
    const account = { id: "a", createdAt: 5 };
    expect(AccountWire.parse(account)).toEqual(account);
    expect(AccountsWire.parse([account])).toEqual([account]);
    needsAllOf(AccountWire, account);
    refuses(AccountWire, account, { id: ["", 1], createdAt: [1.5, "5"] });
    expect(AccountsWire.safeParse(account).success).toBe(false);
  });

  it("passes on a range as text and an export as it is", () => {
    expect(RangeWire.parse({ range: "" })).toEqual({ range: "" });
    refuses(RangeWire, { range: "AB:1" }, { range: [3, undefined] });
    expect(PrivacyExportWire.parse({ format: "x", a: [1] })).toEqual({ format: "x", a: [1] });
    for (const bad of ["text", null, [1]])
      expect(PrivacyExportWire.safeParse(bad).success).toBe(false);
  });
});

describe("what the server says about itself", () => {
  it("is well or not", () => {
    const well = { status: "ok", database: "ok" };
    expect(HealthWire.parse(well)).toEqual(well);
    expect(HealthWire.safeParse({ status: "unavailable", database: "unreachable" }).success).toBe(
      true,
    );
    needsAllOf(HealthWire, well);
    refuses(HealthWire, well, { status: ["unreachable"], database: ["unavailable"] });
  });

  it("gives the operator numbers, or null for what cannot be read", () => {
    const status = {
      version: "1.0.0",
      startedAt: "2026-12-24T00:00:00.000Z",
      schema: { applied: 0, known: 0 },
      database: { bytes: 0, freeBytes: 0 },
      lastBackupAt: "2026-12-24T00:00:00.000Z",
      companies: 0,
    };
    const unread = {
      ...status,
      schema: { applied: null, known: 3 },
      database: { bytes: null, freeBytes: null },
      lastBackupAt: null,
      companies: null,
    };
    expect(OperatorStatusWire.parse(status)).toEqual(status);
    expect(OperatorStatusWire.parse(unread)).toEqual(unread);
    needsAllOf(OperatorStatusWire, status, ["startedAt"]);
    refuses(OperatorStatusWire, status, {
      schema: [{ applied: 0 }, { known: 0 }, { applied: -1, known: 0 }, { applied: 0, known: 0.5 }],
      database: [{ bytes: 0 }, { freeBytes: 0 }],
      companies: [-1, 0.5],
    });
  });
});
