/**
 * Members' names after they joined (#190): signing a name for an account the root confirms, and
 * keeping two members of the company from carrying the same one.
 */
import { constantTimeEqual } from "@kennwort/crypto";
import { type Certificate, certify } from "./certificate.ts";
import { cleanMemberName, sameMemberName } from "./member-name.ts";
import type { MemberView } from "./members.ts";

/** Whether another member of the list already has this name signed, or one that reads the same */
export const isNameTaken = (views: readonly MemberView[], accountId: Uint8Array, name: string) =>
  views.some(
    (v) =>
      v.name !== null &&
      v.leftAt == null &&
      !constantTimeEqual(v.accountId, accountId) &&
      sameMemberName(v.name, name),
  );

/**
 * A member's name, signed (#190): a new certificate for the same bundle and role with the name an
 * owner or admin typed, later than every certificate this client has seen for the account, so
 * clients take it over the earlier one and no earlier name comes back (P-07). The same step names
 * an account whose certificate has no name yet. Only for a member the root in force confirms and
 * who is still in; a name that cannot be one gives nothing
 */
export const nameMember = (
  rootSecretKey: Uint8Array,
  view: MemberView,
  name: string,
  now: number,
  seen: number,
): Certificate | undefined => {
  const clean = cleanMemberName(name);
  if (view.status !== "certified" || !view.certificate || view.leftAt != null || !clean)
    return undefined;
  const { signature: _, ...unsigned } = view.certificate;
  return certify(rootSecretKey, {
    ...unsigned,
    name: clean,
    issuedAt: Math.max(now, seen + 1, unsigned.issuedAt + 1),
  });
};
