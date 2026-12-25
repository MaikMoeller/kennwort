/** The file of the page „Protokoll“ (#184): its name, type and what it says about itself */
import {
  type AuditExportFormat,
  type AuditFailure,
  type AuditRow,
  type AuditStretch,
  dayOf,
  isWhole,
  writeAuditCsv,
  writeAuditJson,
} from "@kennwort/core";
import type { ExportFile } from "../export/export-download.ts";
import type { AuditFilter } from "./audit-filter.ts";

const TYPES: Record<AuditExportFormat, string> = {
  csv: "text/csv;charset=utf-8",
  json: "application/json",
};

export const auditFile = (
  format: AuditExportFormat,
  content: {
    companyId: string;
    now: number;
    filter: AuditFilter;
    stretch: AuditStretch;
    /** Why the log does not continue what the account saw before */
    mismatch: AuditFailure | undefined;
    rows: readonly AuditRow[];
  },
): ExportFile => {
  const { companyId, now, filter, stretch, mismatch, rows } = content;
  const { checked, unchecked, problem } = stretch;
  const text =
    format === "csv"
      ? writeAuditCsv(rows)
      : writeAuditJson(rows, {
          companyId,
          exportedAt: now,
          filter: Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== "")),
          chain: {
            // Whole only if nothing is left open: neither a signature nor what was seen before
            whole: isWhole(stretch) && !mismatch && unchecked.length === 0,
            unchecked,
            ...(checked ? { checked } : {}),
            ...(problem ? { problem } : {}),
            ...(mismatch ? { seenBefore: mismatch } : {}),
          },
        });
  return {
    bytes: new TextEncoder().encode(text),
    name: `kennwort-protokoll-${dayOf(new Date(now))}.${format}`,
    type: TYPES[format],
  };
};
