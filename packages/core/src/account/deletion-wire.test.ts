import { describe, expect, it } from "vitest";
import { needsAllOf, refuses } from "../sync/test/wire-cases.ts";
import { DeletedWire, DeletionPlanWire, DeletionRefusedWire } from "./deletion-wire.ts";

// K-607: what the server says about deleting an account, before and after
describe("the answers around a deletion", () => {
  const vaults = { drop: ["a"], leave: ["b"], await: ["c"], "sole-manager": ["d"] };
  const plan = { company: "leave", vaults, refused: null };

  it("read the plan with every fate of a vault, and what it waits for", () => {
    expect(DeletionPlanWire.parse(plan)).toEqual(plan);
    needsAllOf(DeletionPlanWire, plan, ["company"]);
    needsAllOf(DeletionPlanWire.shape.vaults, vaults);
    refuses(DeletionPlanWire, plan, {
      company: ["stay", null],
      vaults: [{ ...vaults, leave: [1] }],
      refused: ["maybe", ""],
    });
    for (const company of ["erase", "last-owner"])
      expect(DeletionPlanWire.safeParse({ ...plan, company }).success).toBe(true);
    for (const refused of ["last-owner", "sole-manager"])
      expect(DeletionPlanWire.safeParse({ ...plan, refused }).success).toBe(true);
  });

  it("read a refusal with the vaults it is about", () => {
    const refusal = { error: "sole-manager", vaults: ["d"] };
    expect(DeletionRefusedWire.parse(refusal)).toEqual(refusal);
    needsAllOf(DeletionRefusedWire, refusal);
    refuses(DeletionRefusedWire, refusal, { error: ["denied"], vaults: [[1], "d"] });
  });

  it("read that it is done, and whether the company went too", () => {
    const deleted = { deleted: true, company: false };
    expect(DeletedWire.parse(deleted)).toEqual(deleted);
    needsAllOf(DeletedWire, deleted);
    refuses(DeletedWire, deleted, { deleted: [false], company: ["yes"] });
  });
});
