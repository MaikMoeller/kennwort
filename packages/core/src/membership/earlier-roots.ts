/**
 * Company roots from before this account's time (#184, P-07, P-20): whoever joined after a change of
 * the root knows no replaced one, so certificates under it count for nothing. For the signatures in
 * the audit log it can be proven all the same: the new root signs the change too (F-14), and that is
 * the root this account confirmed. What comes out only says which keys an account signed with
 * before; no status, role, name or vault log goes by it.
 *
 * The limit is that of every replaced root (P-07): whoever left kept it and can backdate a
 * certificate under it.
 */
import { constantTimeEqual, isSignedRootChange, type RootChange } from "@kennwort/crypto";
import { encodeBytes } from "../sync/bytes.ts";
import { isCertified } from "./certificate.ts";
import { issuedBefore, type MemberView, type MemberWire, type Retired } from "./members.ts";

/** The roots that signed changes lead from, back from the confirmed root; newest first */
export const earlierRoots = (
  root: Uint8Array,
  companyId: string,
  changes: readonly RootChange[] = [],
): Retired[] => {
  const change = changes.find(
    (c) =>
      constantTimeEqual(c.newRootPublicKey, root) &&
      encodeBytes(c.companyId) === companyId &&
      isSignedRootChange(c),
  );
  if (!change) return [];
  const until = change.time;
  // The holder of a replaced root can sign any time into a change before it, never past its own end
  const before = earlierRoots(
    change.oldRootPublicKey,
    companyId,
    changes.filter((c) => c !== change),
  ).map((r) => ({ ...r, until: Math.min(r.until, until) }));
  return [{ publicKey: change.oldRootPublicKey, until }, ...before];
};

/**
 * Each view with the account's certificates under those roots. As in the member list (P-12), they
 * count only beside a current certificate or when none newer was seen: otherwise the server hid it
 */
export const withEarlierCertificates = (
  views: readonly MemberView[],
  members: readonly MemberWire[],
  roots: readonly Retired[],
  seen: Readonly<Record<string, number>>,
): MemberView[] =>
  views.map((view, i) => {
    const { certificate, previous = [] } = members[i] as MemberWire;
    const known = view.status === "certified" ? 0 : (seen[encodeBytes(view.accountId)] ?? 0);
    const earlier = [...(certificate ? [certificate] : []), ...previous].filter(
      (c) =>
        constantTimeEqual(c.accountId, view.accountId) &&
        roots.some((r) => issuedBefore(r, c) && isCertified(r.publicKey, c)),
    );
    return { ...view, earlier: earlier.some((c) => c.issuedAt >= known) ? earlier : [] };
  });
