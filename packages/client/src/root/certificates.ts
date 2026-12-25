/**
 * What this account remembers of the certificates it has seen (P-07, #247): every load of the
 * members keeps the newest valid one per account. A server that plays back an earlier one, with an
 * earlier name or a role taken back, then meets a device that knows the newer (checkMembers, `seen`).
 */
import {
  type AccountState,
  type Certificate,
  certificateFingerprint,
  encodeBytes,
  knowBundle,
  type MemberView,
  newerCertificates,
  trustedRoot,
} from "@kennwort/core";
import { constantTimeEqual } from "@kennwort/crypto";
import type { Opened, UpdateState } from "../session/open-account.ts";
import type { StateDeps } from "../session/state-sync.ts";

/**
 * The state with the newest certificate per account, also when a server lists an account twice. Each
 * with its bundle, also for an account whose bundle was not known: the time alone would end up
 * beside the earlier bundle another device knows, and the same certificate beside two bundles looks
 * like an attack when the account's devices merge their states (mergeStates)
 */
export const withCertificates = (
  state: AccountState,
  checked: readonly Certificate[],
): AccountState =>
  checked.reduce((known, certificate) => {
    const id = encodeBytes(certificate.accountId);
    if (certificate.issuedAt <= (known.certificates[id] ?? 0)) return known;
    const certificates = { ...known.certificates, [id]: certificate.issuedAt };
    return { ...knowBundle(known, id, certificateFingerprint(certificate)), certificates };
  }, state);

/**
 * Remembers the newest certificate per account of a list checked under this root. Written even when
 * another device of the account was first and the served state knows them already: only a written
 * state becomes this device's own. The views stay as checked against what the device knew when it
 * asked: an honest answer may be older than what it learned while waiting. Only a state that pins
 * this root takes them: another company's account may be open by now (K-605)
 */
export const rememberCertificates = async (
  api: StateDeps,
  opened: Opened,
  updateState: UpdateState,
  root: Uint8Array,
  views: readonly MemberView[],
) => {
  if (newerCertificates(root, views, opened.state.certificates).length === 0) return;
  await updateState(
    api,
    (state) =>
      trustedRoot(state.rootFingerprint, root) &&
      withCertificates(state, newerCertificates(root, views, state.certificates)),
    { seen: true },
  );
};

/**
 * Remembers a certificate this account issued, once the server took it. Not before: were the upload
 * lost or another owner first, the account's devices would take the certificate the server rightly
 * serves for one played back (#352, #353). "replaced", and nothing remembered, once another device
 * replaced the root that signed it: no honest server takes such a certificate, so the one from before
 * still counts (P-07). "failed" when the account state could not be written: then only this device
 * knows the certificate
 */
export const rememberTaken = async (
  api: StateDeps,
  opened: Opened,
  updateState: UpdateState,
  certificate: Certificate,
) => {
  const signedNow = (state: AccountState) =>
    constantTimeEqual(state.rootFingerprint, opened.state.rootFingerprint);
  const remembered = await updateState(
    api,
    (state) => (signedNow(state) ? withCertificates(state, [certificate]) : state),
    { seen: true },
  );
  if (!remembered.ok) return "failed" as const;
  return signedNow(remembered.value) ? ("ok" as const) : ("replaced" as const);
};
