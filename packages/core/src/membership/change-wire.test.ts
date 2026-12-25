import { describe, expect, it } from "vitest";
import { certificate, jonas } from "../sync/test/fixtures.ts";
import { around, b, needsAllOf, raw, refuses } from "../sync/test/wire-cases.ts";
import { toWire } from "../sync/wire.ts";
import { PolicySavedWire, RoleChange, RoleChangedWire } from "./change-wire.ts";

describe("a change to a member", () => {
  it("carries the certificate, and the grants a new owner needs", () => {
    const mine = certificate(jonas);
    expect(RoleChange.parse({ certificate: toWire(mine) })).toEqual({ certificate: mine });
    const body = {
      certificate: toWire(mine),
      rootGrant: b(1194, 1),
      recoveryGrant: b(1194, 2),
    };
    expect(RoleChange.parse(body)).toEqual({
      certificate: mine,
      rootGrant: raw(1194, 1),
      recoveryGrant: raw(1194, 2),
    });
    needsAllOf(RoleChange, body, ["rootGrant", "recoveryGrant"]);
    refuses(RoleChange, body, { rootGrant: around(1194), recoveryGrant: around(1194) });
  });

  it("is answered with the role now, a policy with its version", () => {
    expect(RoleChangedWire.parse({ role: "admin" })).toEqual({ role: "admin" });
    refuses(RoleChangedWire, { role: "admin" }, { role: ["manage", undefined] });
    expect(PolicySavedWire.parse({ version: 1 })).toEqual({ version: 1 });
    refuses(PolicySavedWire, { version: 1 }, { version: [0, 1.5, "1", undefined] });
  });
});
