import { describe, expect, it } from "vitest";
import { needsAllOf, refuses } from "../sync/test/wire-cases.ts";
import { LimitWire, RangeWire } from "./wire.ts";

describe("what clients read of every part of the server", () => {
  it("names the limit that kept something out", () => {
    const limit = { error: "limit", limit: "storage" };
    expect(LimitWire.parse(limit)).toEqual(limit);
    needsAllOf(LimitWire, limit);
    refuses(LimitWire, limit, { error: ["other"], limit: ["people", ""] });
    for (const name of [
      "vaults",
      "account-vaults",
      "versions",
      "attachment-size",
      "attachments",
      "open-attachments",
    ])
      expect(LimitWire.safeParse({ ...limit, limit: name }).success).toBe(true);
  });

  it("passes on a range as text", () => {
    expect(RangeWire.parse({ range: "" })).toEqual({ range: "" });
    refuses(RangeWire, { range: "AB:1" }, { range: [3, undefined] });
  });
});
