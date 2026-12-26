/**
 * The owner's side of company recovery (K-307 part c, P-13). The member's new device shows the
 * pairing link (P-04); the owner's client checks that it is connected to the same server, checks the device's key against the link's fingerprint
 * and the person's consent (the entry code and the owner's own passphrase typed, the one of the
 * home account; issue 175) before it opens its own grant of the recovery key (only with the
 * fingerprint of the policy in force), checks the member's deposit (signature, commitment, key
 * block, root) and wraps the member's AK to the new device. Both show the comparison code;
 * confirming signs a "recovery" event into the audit log (P-20) and only then gives the device a
 * session for the member.
 */
import { ownRecoveryKey, type RecoveryDeps } from "@kennwort/client/policy/recovery.ts";
import type { AccountApi, Api } from "@kennwort/client/session/api.ts";
import type { PairingApi } from "@kennwort/client/session/pairing-api.ts";
import {
  approveRecovery,
  type Derive,
  encodeBytes,
  type MemberView,
  signAudit,
} from "@kennwort/core";
import { constantTimeEqual, deviceCode, deviceFingerprint } from "@kennwort/crypto";
import {
  type Consent,
  type ConsentError,
  entryCodeMatches,
  passphraseOpens,
} from "../pairing/consent.ts";
import { type LinkRefusal, linkRefusal, type PairingLink } from "../pairing/link.ts";
import type { Opened } from "../session/session.ts";

export type ApproveDeps = Pick<PairingApi, "pairingKey" | "confirmPairing"> &
  Pick<AccountApi, "keys"> &
  Pick<Api, "server"> &
  Pick<
    RecoveryDeps,
    "company" | "recoveryGrant" | "memberRecovery" | "answerRecovery" | "auditAction"
  >;

/**
 * - gone: the pairing ran out or was answered; other-key: the server swapped the device's key
 * - no-key: this owner holds no recovery key the policy names; no-deposit: the member has none
 * - refused: the deposit does not check out (made by the server, for an earlier key, another root)
 * - other-server, link-outdated: the device is connected elsewhere, or does not say where (link.ts)
 * - wrong-code, wrong-passphrase: the owner's consent does not check out; nothing was opened
 */
export type ApproveError =
  | "gone"
  | "other-key"
  | "no-key"
  | "no-deposit"
  | "refused"
  | "unexpected"
  | LinkRefusal
  | ConsentError;

/**
 * What the owner typed, and what a passphrase is checked against: the Secret Key of this device and
 * the home account, the one the person unlocks with the passphrase. The company on screen may be a
 * further one of that account (K-605, P-27), whose own passphrase the device made up and never
 * shows.
 */
export type OwnerConsent = Consent & {
  secretKey: Uint8Array | undefined;
  home: Pick<Opened, "token" | "accountKey"> | undefined;
  derive?: Derive;
};

/** The owner's passphrase, checked against the sealed AK of the home account on this device */
const passphraseRefusal = async (
  api: Pick<AccountApi, "keys">,
  { home, secretKey, passphrase, derive }: OwnerConsent,
): Promise<"unexpected" | "wrong-passphrase" | undefined> => {
  const stored = home && (await api.keys(home.token));
  if (!home || !stored || !secretKey) return "unexpected";
  const account = { accountKey: home.accountKey, secretKey };
  return passphraseOpens(stored, account, passphrase, derive) ? undefined : "wrong-passphrase";
};

export const approveMember = async (
  api: ApproveDeps,
  opened: Opened,
  member: MemberView,
  link: PairingLink,
  consent: OwnerConsent,
): Promise<{ ok: true; code: string } | { ok: false; error: ApproveError }> => {
  const elsewhere = linkRefusal(api.server, link);
  if (elsewhere) return { ok: false, error: elsewhere };
  const publicKey = await api.pairingKey(opened.token, link.id);
  if (!publicKey) return { ok: false, error: "gone" };
  if (!constantTimeEqual(deviceFingerprint(publicKey), link.fingerprint))
    return { ok: false, error: "other-key" };
  // Before the recovery key is opened: the member's AK is not even unwrapped without consent
  if (!entryCodeMatches(publicKey, link, api.server, consent.code))
    return { ok: false, error: "wrong-code" };
  const refused = await passphraseRefusal(api, consent);
  if (refused) return { ok: false, error: refused };
  const recoveryKey = await ownRecoveryKey(api, opened);
  if (!recoveryKey.ok) return { ok: false, error: "no-key" };
  // Only a member the pinned root certified: its certificate is what the deposit is checked against
  if (member.status !== "certified" || !member.certificate) return { ok: false, error: "refused" };
  const bundle = await api.memberRecovery(opened.token, member.accountId);
  if (!bundle) return { ok: false, error: "no-deposit" };
  const approved = approveRecovery({
    recoveryKey: recoveryKey.value,
    bundle,
    certificate: member.certificate,
    rootFingerprint: opened.state.rootFingerprint,
    device: { publicKey, pairingSecret: link.secret },
  });
  if (!approved.ok) return { ok: false, error: "refused" };
  const answered = await api.answerRecovery(
    opened.token,
    link.id,
    approved.value,
    member.accountId,
  );
  return answered
    ? { ok: true, code: deviceCode(publicKey, approved.value) }
    : { ok: false, error: "gone" };
};

/** After the codes matched: the recovery signed into the audit log, then the confirmation */
export const confirmRecovery = async (
  api: ApproveDeps,
  opened: Opened,
  member: MemberView,
  link: PairingLink,
) => {
  const companyId = member.certificate?.companyId;
  if (!companyId) return false;
  const event = {
    companyId: encodeBytes(companyId),
    actor: encodeBytes(opened.accountId),
    action: "recovery" as const,
    subject: `${encodeBytes(member.accountId)}/${link.id}`,
  };
  const signature = signAudit(opened.keyBlock.ed.secretKey, event);
  if (!(await api.auditAction(opened.token, event.action, event.subject, signature))) return false;
  return api.confirmPairing(opened.token, link.id);
};
