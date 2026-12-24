/**
 * The audit log as a file (#184): the rows a person sees, with every field of the chain. The CSV
 * is for spreadsheets, so no cell may start a formula there: a member chooses its own name, a
 * vault's name and the subject of what it signs. The JSON holds everything exactly as the chain
 * does; made without a filter, verifyAudit checks it on its own.
 */
import { csvText } from "../export/csv.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { toWire } from "../sync/wire.ts";
import { type AuditEvent, type AuditFailure, isClientAction } from "./chain.ts";
import type { AuditStretch } from "./stretch.ts";

export type AuditRow = {
  event: AuditEvent;
  /** The actor as the page shows it; the name marked there if the root signed none (#190) */
  person: string;
  personConfirmed: boolean;
  /** What the event is about, as the page shows it */
  target: string;
  signatureCheck: SignatureCheck;
};

/**
 * What the check says of one line's signature: `none` for what the server wrote itself, `unchecked`
 * where the device knows no key, `wrong` for the one the log is reported for, `unknown` where the
 * check stopped before it
 */
export type SignatureCheck = "checked" | "unchecked" | "wrong" | "none" | "unknown";
export const signatureCheck = (
  { seq, action }: Pick<AuditEvent, "seq" | "action">,
  { unchecked, problem, checked }: Omit<AuditStretch, "events">,
): SignatureCheck => {
  if (!isClientAction(action)) return "none";
  if (problem?.problem === "bad-signature" && problem.seq === seq) return "wrong";
  if (unchecked.includes(seq)) return "unchecked";
  return checked && seq >= checked.from && seq <= checked.to ? "checked" : "unknown";
};

/** The last moment a Date knows; the log's time is the server's word and may be any number */
const LAST_MS = 8.64e15;

/** The time in UTC as ISO 8601, or the plain number when no calendar has it */
export const auditTime = (ms: number) => (ms > LAST_MS ? String(ms) : new Date(ms).toISOString());

/**
 * Text no spreadsheet takes for a formula: an apostrophe before `=`, `+`, `-`, `@` (and their
 * full-width forms) at the start, and after everything a program may split a line at, whatever
 * separator it expects (OWASP, "CSV Injection")
 */
export const spreadsheetSafe = (text: string) =>
  text.replace(/(^|[,;|"\t\r\n])(\s*[=+\-@＝＋－＠])/g, "$1'$2");

const COLUMNS = [
  "seq",
  "time",
  "actor",
  "person",
  "person_confirmed",
  "action",
  "subject",
  "target",
  "signature",
  "signature_check",
  "prev_hash",
  "hash",
];

const cellsOf = ({ event, person, personConfirmed, target, ...row }: AuditRow) => [
  String(event.seq),
  auditTime(event.time),
  event.actor,
  person,
  personConfirmed ? "yes" : "no",
  event.action,
  event.subject,
  target,
  encodeBytes(event.signature),
  row.signatureCheck,
  encodeBytes(event.prevHash),
  encodeBytes(event.hash),
];

export const writeAuditCsv = (rows: readonly AuditRow[]) =>
  csvText([COLUMNS, ...rows.map((row) => cellsOf(row).map(spreadsheetSafe))]);

/** What the JSON says about itself: whose log, when, the filter and how far the chain was checked */
export type AuditFileHead = {
  companyId: string;
  exportedAt: number;
  filter: Record<string, string>;
  chain: {
    whole: boolean;
    checked?: { from: number; to: number };
    unchecked: readonly number[];
    problem?: AuditFailure;
    /** The log does not continue what the account saw before; the chain above may still hold */
    seenBefore?: AuditFailure;
  };
};

export const writeAuditJson = (rows: readonly AuditRow[], head: AuditFileHead) =>
  `${JSON.stringify(
    {
      kennwort: "audit-log",
      version: 1,
      ...head,
      exportedAt: auditTime(head.exportedAt),
      events: rows.map(({ event, ...shown }) => ({ ...toWire(event), ...shown })),
    },
    null,
    2,
  )}\n`;
