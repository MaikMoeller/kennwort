/**
 * The subject of an `audit-export` event (#184, P-20): the audit log left as a file. Like the
 * subject of an export (export-subject.ts) it says what, so the signed event is enough to know it:
 *
 *   subject = ("csv" | "json") "/" rows "/" export-ID     (ID: 16 bytes, base64url)
 */
import { SUBJECT_ID } from "./export-subject.ts";

export const AUDIT_EXPORT_FORMATS = ["csv", "json"] as const;
export type AuditExportFormat = (typeof AUDIT_EXPORT_FORMATS)[number];
export type AuditExportSubject = { format: AuditExportFormat; rows: number; id: string };

const SUBJECT = new RegExp(
  `^(${AUDIT_EXPORT_FORMATS.join("|")})/(0|[1-9][0-9]{0,11})/(${SUBJECT_ID})$`,
);

export const auditExportSubject = ({ format, rows, id }: AuditExportSubject): string =>
  `${format}/${rows}/${id}`;

/** The parts of a subject, or undefined for one no client of this version writes */
export const parseAuditExportSubject = (subject: string): AuditExportSubject | undefined => {
  const match = SUBJECT.exec(subject);
  if (!match) return undefined;
  const [, format, rows, id] = match as unknown as [string, AuditExportFormat, string, string];
  return { format, rows: Number(rows), id };
};
