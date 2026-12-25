// #247, P-07, P-08: which bundle Jonas's account knows of Anna, and that she had another one before
import { describe, expect, it } from "vitest";
import { knowBundle, mergeBundles } from "./known-bundles.ts";

const [first, renewed] = [1, 2].map((byte) => new Uint8Array(32).fill(byte)) as [
  Uint8Array,
  Uint8Array,
];
const empty = { bundles: {}, certificates: {}, rekeyed: [] as string[] };
const seen = (bundle: Uint8Array, at?: number, rekeyed: string[] = []) => ({
  bundles: { anna: bundle },
  certificates: at === undefined ? {} : { anna: at },
  rekeyed,
});

describe("knowBundle", () => {
  it("notes an account whose bundle another one replaced, never one with its first", () => {
    const once = knowBundle(empty, "anna", first);
    expect(once).toEqual(seen(first));
    expect(knowBundle(once, "anna", Uint8Array.from(first))).toEqual(seen(first));
    expect(knowBundle(once, "anna", renewed)).toEqual(seen(renewed, undefined, ["anna"]));
  });

  it("keeps the note, also when the first bundle comes back", () => {
    const back = knowBundle(seen(renewed, 20, ["anna", "max"]), "anna", first);
    expect(back).toEqual(seen(first, 20, ["anna", "max"]));
  });
});

describe("mergeBundles", () => {
  it("takes the side with the newer certificate, and notes that there were two", () => {
    const [older, newer] = [seen(first, 10), seen(renewed, 20)];
    const both = { bundles: { anna: renewed }, rekeyed: ["anna"] };
    expect(mergeBundles(older, newer, [])).toEqual(both);
    expect(mergeBundles(newer, older, [])).toEqual(both);
  });

  it("keeps what either side noted, in one order", () => {
    const [mine, theirs] = [seen(first, 10, ["tim"]), seen(first, 10, ["lea", "tim"])];
    const both = { bundles: { anna: first }, rekeyed: ["lea", "tim"] };
    expect(mergeBundles(mine, theirs, [])).toEqual(both);
    expect(mergeBundles(theirs, mine, [])).toEqual(both);
    expect(mergeBundles(empty, theirs, [])).toEqual(both);
  });

  it("refuses two bundles seen at the same time, unless a change of the root made it the same", () => {
    const [mine, theirs] = [seen(first, 99), seen(renewed, 99)];
    expect(mergeBundles(mine, theirs, [])).toBeUndefined();
    expect(mergeBundles(mine, theirs, [{ until: 99 }, { until: 98 }])).toBeUndefined();
    expect(mergeBundles(seen(first), seen(renewed), [{ until: 100 }])).toBeUndefined();
    expect(mergeBundles(mine, theirs, [{ until: 50 }, { until: 100 }])).toEqual({
      bundles: { anna: first },
      rekeyed: ["anna"],
    });
  });
});
