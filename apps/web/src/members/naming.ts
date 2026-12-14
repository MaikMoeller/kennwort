/**
 * Signing a member's name (#190, P-07, F-06 v2): an owner or admin with the root key gives a
 * confirmed member a name, or changes it. The new certificate is for the same keys and role and
 * later than every one this account has seen; all devices of the company then show this name, and
 * the server can give it to no other account.
 */
import {
  cleanMemberName,
  encodeBytes,
  isNameTaken,
  type MemberView,
  nameMember,
} from "@kennwort/core";
import { bundleFingerprint, comparisonCode, constantTimeEqual } from "@kennwort/crypto";
import type { Opened, Session } from "../session/session.ts";
import { type MembersDeps, mayConfirm } from "./members.ts";

/** Owners and admins with the root key name a member the root confirms and who is still in */
export const mayName = (opened: Opened, me: MemberView | undefined, view: MemberView) =>
  mayConfirm(opened, me) && view.status === "certified" && view.leftAt == null;

/**
 * The code of the keys the name gets signed with: the owner or admin compares it with the one the
 * person sees on their own device before signing a name nobody signed yet. The certificate says
 * which keys the account has, not whose account it is; the server's label is no answer to that
 */
export const nameCode = (view: MemberView) =>
  view.certificate
    ? comparisonCode(
        bundleFingerprint(view.certificate.xwingPublicKey, view.certificate.edPublicKey),
      )
    : undefined;

/** The own account's code, for the person to read out */
export const ownNameCode = (opened: Opened) =>
  comparisonCode(bundleFingerprint(opened.keyBlock.xwing.publicKey, opened.keyBlock.ed.publicKey));

export const isOwn = (opened: Opened | undefined, view: MemberView) =>
  opened !== undefined && encodeBytes(opened.accountId) === encodeBytes(view.accountId);

/** The own name goes only onto the keys this device holds: no code to compare, so it checks itself */
const ownKeys = (opened: Opened, view: MemberView) =>
  view.certificate !== undefined &&
  constantTimeEqual(
    bundleFingerprint(view.certificate.xwingPublicKey, view.certificate.edPublicKey),
    bundleFingerprint(opened.keyBlock.xwing.publicKey, opened.keyBlock.ed.publicKey),
  );

export type NameError = "bad-name" | "taken" | "failed";

const seconds = () => Math.floor(Date.now() / 1000);

/**
 * The name is uploaded first and remembered after: were it remembered first and the upload lost,
 * this account would take the member's certificate on the server for a rollback
 */
export const signName = async (
  api: MembersDeps,
  session: Session,
  views: readonly MemberView[],
  view: MemberView,
  typed: string,
): Promise<{ ok: true } | { ok: false; error: NameError }> => {
  const opened = session.opened();
  const root = opened?.state.rootSecretKey;
  const name = cleanMemberName(typed);
  if (name === undefined) return { ok: false, error: "bad-name" };
  if (isNameTaken(views, view.accountId, name)) return { ok: false, error: "taken" };
  if (!opened || !root) return { ok: false, error: "failed" };
  if (isOwn(opened, view) && !ownKeys(opened, view)) return { ok: false, error: "failed" };
  const id = encodeBytes(view.accountId);
  const certificate = nameMember(root, view, name, seconds(), opened.state.certificates[id] ?? 0);
  if (!certificate || !(await api.nameMember(opened.token, certificate)))
    return { ok: false, error: "failed" };
  await session.updateState(api, (state) => ({
    ...state,
    certificates: { ...state.certificates, [id]: certificate.issuedAt },
  }));
  return { ok: true };
};
