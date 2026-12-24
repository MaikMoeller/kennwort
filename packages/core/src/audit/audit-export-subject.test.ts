import { describe, expect, it } from "vitest";
import { auditExportSubject, parseAuditExportSubject } from "./audit-export-subject.ts";

// #184: the export of the audit log is itself in the log, signed, with its format and size
const id = "BwcHBwcHBwcHBwcHBwcHBw";

describe("the subject of an audit-export event", () => {
  it("names the format, the number of rows and an ID, and reads back", () => {
    for (const parts of [
      { format: "csv" as const, rows: 0, id },
      { format: "json" as const, rows: 10_000, id },
    ]) {
      const subject = auditExportSubject(parts);
      expect(subject).toBe(`${parts.format}/${parts.rows}/${id}`);
      expect(parseAuditExportSubject(subject)).toEqual(parts);
    }
  });

  it("reads nothing else", () => {
    for (const bad of [
      "",
      `kdbx/1/${id}`,
      `csv/${id}`,
      `csv/-1/${id}`,
      `csv/01/${id}`,
      `csv/1x/${id}`,
      `csv/1234567890123/${id}`,
      `csv/1/${id.slice(1)}`,
      `csv/1/${id}A`,
      `xcsv/1/${id}`,
      `csv/1/${id}/x`,
    ])
      expect(parseAuditExportSubject(bad), bad).toBeUndefined();
    expect(parseAuditExportSubject(`csv/123456789012/${id}`)?.rows).toBe(123_456_789_012);
  });
});
