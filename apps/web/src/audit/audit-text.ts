/**
 * What the page „Protokoll“ (#184) writes for an event: its action, the person and the target in
 * the names this device knows. A person's name shows as a name only if the company's root signed
 * it (#190); what the device cannot name shows as unknown with its ID.
 */
import {
  type AuditAction,
  type AuditEvent,
  type AuditProblem,
  type AuditRow,
  type AuditStretch,
  encodeBytes,
  type MemberView,
  parseAuditExportSubject,
  parseExportSubject,
  signatureCheck,
} from "@kennwort/core";
import { getLocale, m } from "@kennwort/ui";
import { hasSignedName, personLabel } from "../members/person-name.ts";
import { personIn, vaultIdIn } from "./audit-filter.ts";

export type AuditNames = {
  /** The account that reads the page; undefined for a text that others read, too */
  me: () => string | undefined;
  people: () => readonly MemberView[];
  vaultName: (id: string) => string | undefined;
};

const ACTIONS: Record<AuditAction, () => string> = {
  "invitation-created": m.audit_action_invitation_created,
  "invitation-accepted": m.audit_action_invitation_accepted,
  "invitation-revoked": m.audit_action_invitation_revoked,
  "member-certified": m.audit_action_member_certified,
  "role-changed": m.audit_action_role_changed,
  "member-renamed": m.audit_action_member_renamed,
  "member-left": m.audit_action_member_left,
  "policy-changed": m.audit_action_policy_changed,
  "root-changed": m.audit_action_root_changed,
  "signed-in": m.audit_action_signed_in,
  "vault-created": m.audit_action_vault_created,
  "vault-deleted": m.audit_action_vault_deleted,
  "emergency-granted": m.audit_action_emergency_granted,
  "emergency-revoked": m.audit_action_emergency_revoked,
  "emergency-requested": m.audit_action_emergency_requested,
  "emergency-objected": m.audit_action_emergency_objected,
  "emergency-released": m.audit_action_emergency_released,
  "link-created": m.audit_action_link_created,
  "link-opened": m.audit_action_link_opened,
  "link-revoked": m.audit_action_link_revoked,
  "oidc-enrolled": m.audit_action_oidc_enrolled,
  "oidc-linked": m.audit_action_oidc_linked,
  "passphrase-changed": m.audit_action_passphrase_changed,
  "sign-in-locked": m.audit_action_sign_in_locked,
  export: m.audit_action_export,
  recovery: m.audit_action_recovery,
  "key-rotation": m.audit_action_key_rotation,
  "emergency-access": m.audit_action_emergency_access,
  "account-rekey": m.audit_action_account_rekey,
  "audit-export": m.audit_action_audit_export,
};
export const actionText = (action: AuditAction) => ACTIONS[action]();

/** Every action with its text, sorted by it, for the filter */
export const actionChoices = () =>
  (Object.keys(ACTIONS) as AuditAction[])
    .map((action) => ({ value: action, label: actionText(action) }))
    .toSorted((a, b) => a.label.localeCompare(b.label, getLocale()));

const LAST_MS = 8.64e15;
/** The time by the device's clock; the server may send a number no calendar has */
export const timeText = (ms: number) =>
  ms > LAST_MS
    ? String(ms)
    : new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "medium" }).format(ms);

/** The same in the form a machine reads; none for a number no calendar has */
export const machineTime = (ms: number) => (ms > LAST_MS ? undefined : new Date(ms).toISOString());

export const numberText = (n: number) => new Intl.NumberFormat(getLocale()).format(n);

/** Enough of an ID to tell two apart; the whole one is in the export */
const short = (id: string) => (id.length > 12 ? `${id.slice(0, 8)}…` : id);

const personOf = (names: AuditNames, id: string) =>
  names.people().find((person) => encodeBytes(person.accountId) === id);
export const personText = (names: AuditNames, id: string) => {
  const person = personOf(names, id);
  if (!person) return m.audit_person_unknown({ id: short(id) });
  const unnamed = () =>
    id === names.me() ? m.members_you() : `${m.members_unnamed()} ${short(id)}`;
  return personLabel(person) ?? unnamed();
};
export const vaultText = (names: AuditNames, id: string) =>
  names.vaultName(id) ?? m.audit_vault_unknown({ id: short(id) });

export const rowsText = (count: number): string =>
  m.audit_target_rows({ count, shown: numberText(count) });

const FORMATS = { "kennwort-json": "Kennwort", csv: "CSV", kdbx: "KDBX" } as const;
const exportText = (names: AuditNames, subject: string) => {
  const parsed = parseExportSubject(subject);
  if (!parsed) return undefined;
  const { scope, format } = parsed;
  const what = scope.kind === "all" ? m.audit_target_all_vaults() : vaultText(names, scope.vaultId);
  return `${what} · ${FORMATS[format]}`;
};
const auditExportText = (subject: string) => {
  const parsed = parseAuditExportSubject(subject);
  return parsed ? `${rowsText(parsed.rows)} · ${parsed.format.toUpperCase()}` : undefined;
};

const WAYS: Record<string, (() => string) | undefined> = {
  passphrase: m.audit_target_way_passphrase,
  recovery: m.audit_target_way_recovery,
  delete: m.audit_target_way_delete,
};

/** Actions about the actor alone: their subject says nothing more */
const NO_TARGET: readonly AuditAction[] = ["signed-in", "passphrase-changed", "account-rekey"];

/** The target of every action but the ones about a person or a vault */
const otherTarget = (names: AuditNames, { action, subject }: AuditEvent) => {
  if (action === "export") return exportText(names, subject);
  if (action === "audit-export") return auditExportText(subject);
  if (action === "policy-changed") return m.audit_target_policy({ version: short(subject) });
  return action === "sign-in-locked" ? WAYS[subject]?.() : undefined;
};

export const targetText = (names: AuditNames, event: AuditEvent): string => {
  if (NO_TARGET.includes(event.action)) return "";
  const person = personIn(event);
  if (person !== undefined) return person === event.actor ? "" : personText(names, person);
  const other = otherTarget(names, event);
  if (other !== undefined) return other;
  const vault = vaultIdIn(event);
  return vault === undefined ? short(event.subject) : vaultText(names, vault);
};

/** The row of a file, in the words of the page (#184: the same rows as the view) */
export const fileRow = (own: AuditNames, event: AuditEvent, stretch: AuditStretch): AuditRow => {
  // „Du“ would be whoever reads the file
  const names = { ...own, me: () => undefined };
  return {
    event,
    person: personText(names, event.actor),
    personConfirmed: hasSignedName(personOf(names, event.actor)),
    target: targetText(names, event),
    signatureCheck: signatureCheck(event, stretch),
  };
};

type Numbered = (inputs: { seq: string }) => string;
const PROBLEMS: Record<AuditProblem, Numbered> = {
  malformed: m.audit_problem_changed,
  "wrong-company": m.audit_problem_changed,
  gap: m.audit_problem_gap,
  "broken-chain": m.audit_problem_chain,
  changed: m.audit_problem_changed,
  "bad-signature": m.audit_problem_signature,
  replayed: m.audit_problem_replayed,
  truncated: m.audit_problem_truncated,
  forked: m.audit_problem_forked,
};
export const problemText = (problem: AuditProblem, seq: number) =>
  PROBLEMS[problem]({ seq: numberText(seq) });
