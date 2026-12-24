/**
 * The filter of the page „Protokoll“ (#184): period, person, action and vault. It runs here, on
 * lines whose chain was checked, never on the server: that could leave out a line and call it the
 * filter.
 */
import { type AuditEvent, isDay, parseExportSubject } from "@kennwort/core";

/** Empty means anything; the days are the device's, as YYYY-MM-DD, both included */
export type AuditFilter = {
  from: string;
  to: string;
  person: string;
  action: string;
  vault: string;
};
export const noFilter: AuditFilter = { from: "", to: "", person: "", action: "", vault: "" };

export const isFiltered = (filter: AuditFilter) =>
  Object.values(filter).some((value) => value !== "");

/** The person an event is about: only for actions whose subject starts with an account */
const ABOUT_PERSON: readonly AuditEvent["action"][] = [
  "member-certified",
  "role-changed",
  "member-renamed",
  "member-left",
  "emergency-granted",
  "emergency-revoked",
  "emergency-requested",
  "emergency-objected",
  "emergency-released",
  "oidc-enrolled",
  "oidc-linked",
  "recovery",
  "emergency-access",
];
export const personIn = ({ action, subject }: AuditEvent) =>
  ABOUT_PERSON.includes(action) ? subject.split("/")[0] : undefined;

/** The one vault an event is about */
export const vaultIdIn = ({ action, subject }: AuditEvent) => {
  if (action === "vault-created" || action === "vault-deleted") return subject;
  const scope = action === "export" ? parseExportSubject(subject)?.scope : undefined;
  return scope?.kind === "vault" ? scope.vaultId : undefined;
};

/** Whether the vault is what the event is about, or one of all that an export held */
const concerns = (event: AuditEvent, vault: string) =>
  vaultIdIn(event) === vault ||
  (event.action === "export" && parseExportSubject(event.subject)?.scope.kind === "all");

/** The device's midnight at the start of a day, `later` days after it; none for no day */
const midnight = (day: string, later: number) => {
  if (!isDay(day)) return undefined;
  const [year, month, date] = day.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, date + later).getTime();
};

export const matching = ({ from, to, person, action, vault }: AuditFilter) => {
  const start = midnight(from, 0) ?? Number.NEGATIVE_INFINITY;
  const end = midnight(to, 1) ?? Number.POSITIVE_INFINITY;
  return (event: AuditEvent) =>
    event.time >= start &&
    event.time < end &&
    (person === "" || event.actor === person || personIn(event) === person) &&
    (action === "" || event.action === action) &&
    (vault === "" || concerns(event, vault));
};
