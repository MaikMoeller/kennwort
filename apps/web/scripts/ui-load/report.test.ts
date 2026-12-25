import { describe, expect, it } from "vitest";
import { median, rowsOf, tableOf } from "./report.ts";

describe("the report of the interface's load test", () => {
  it("takes the middle value, or the mean of the two middle ones", () => {
    expect(median([30, 10, 20])).toBe(20);
    expect(median([40, 10, 20, 30])).toBe(25);
    // Numbers, not texts: "1000" sorts before "200"
    expect(median([200, 1000, 30])).toBe(200);
  });

  it("measures the median against the target of the device and names the worst value", () => {
    const [row] = rowsOf({ scroll: [40, 60, 200] }, "phone");
    expect(row).toMatchObject({ values: 3, median: 60, worst: 200, target: 100, met: true });
    expect(rowsOf({ scroll: [40, 60, 200] }, "computer")[0]).toMatchObject({ met: false });
  });

  it("leaves out what was not measured, and says what missed its target", () => {
    const table = tableOf(rowsOf({ scroll: [60], "unlock-argon": [1500] }, "computer"));
    expect(table.split("\n").slice(2)).toEqual([
      "| … of it Argon2id | 1500 ms | 1500 ms | – |",
      "| Scrolling: longest frame | 60 ms | 60 ms | 50 ms (missed) |",
    ]);
  });
});
