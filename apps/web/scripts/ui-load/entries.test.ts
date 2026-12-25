import { describe, expect, it } from "vitest";
import { planVaults } from "./entries.ts";

describe("the made-up entries of the interface's load test", () => {
  it("spreads every entry over four vaults, one of them personal", () => {
    const plans = planVaults(2000);
    expect(plans.map((plan) => plan.entries.length)).toEqual([200, 500, 400, 900]);
    expect(plans.filter((plan) => plan.personal)).toHaveLength(1);
  });

  it("loses none where the shares do not divide", () => {
    const sizes = planVaults(7).map((plan) => plan.entries.length);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(7);
  });

  it("makes the same entries every time, each with its own title", () => {
    const entries = planVaults(2000).flatMap((plan) => plan.entries);
    expect(planVaults(2000).flatMap((plan) => plan.entries)).toEqual(entries);
    expect(new Set(entries.map((entry) => entry.title)).size).toBe(2000);
    expect(new Set(entries.map((entry) => entry.type))).toEqual(new Set(["login", "note", "wifi"]));
  });
});
