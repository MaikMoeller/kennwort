/**
 * New accounts of the session (session.ts): the first owner's with the company, an invitee's and the
 * one of someone the identity provider signed in. The keys are made here, uploaded, remembered on
 * the device, and the account opens (P-01, P-08, P-25).
 */
import type { AccountApi } from "@kennwort/client/session/api.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import type { Outcome, SessionError } from "@kennwort/client/session/unlock.ts";
import {
  bytes,
  type CompanyNames,
  createAccount,
  createCompany,
  emptyState,
  invitationMac,
} from "@kennwort/core";
import type { NewKeys, SessionDeps } from "./session.ts";

/** After setup or invitation: the keys uploaded, the device remembered, the account open */
export const finishEnrolment = async (
  account: ReturnType<typeof createAccount>,
  token: Outcome<string> | { ok: false; error: SessionError },
  upload: (token: string) => Promise<boolean>,
  remember: (accountId: Uint8Array, secretKey: Uint8Array) => void,
  open: (value: Opened) => void,
): Promise<Outcome<NewKeys>> => {
  if (!token.ok) return token;
  if (!(await upload(token.value))) return { ok: false, error: "unexpected" };
  remember(account.accountId, account.secretKey);
  open({ ...account, accountId: account.accountId, token: token.value });
  const { accountId, secretKey, recoveryKey } = account;
  return { ok: true, value: { accountId, secretKey, recoveryKey } };
};

/** An invitee's new account and its MAC over the bundle (P-08); undefined for a malformed ID */
export const invitedAccount = (
  deps: SessionDeps,
  invitationId: string,
  rootFingerprint: Uint8Array,
  secret: Uint8Array,
  passphrase: string,
) => {
  const id = bytes(16).safeParse(invitationId);
  if (!id.success) return undefined;
  const account = createAccount(
    passphrase,
    emptyState(rootFingerprint),
    deps.derive ? { derive: deps.derive } : {},
  );
  const { accountId, xwingPublicKey, edPublicKey } = account.upload;
  return {
    account,
    mac: invitationMac(secret, id.data, { accountId, xwingPublicKey, edPublicKey }),
  };
};

export type Enrolled = (
  account: ReturnType<typeof createAccount>,
  token: Outcome<string> | { ok: false; error: SessionError },
  upload: (token: string) => Promise<boolean>,
) => Promise<Outcome<NewKeys>>;

/**
 * The first owner: company, root key and account, all made on this device, with the names of both
 * signed (#178)
 */
export const setUpWith =
  (deps: SessionDeps, enrolled: Enrolled) =>
  async (code: string, passphrase: string, names: CompanyNames = {}) => {
    const company = createCompany(passphrase, deps.derive ? { derive: deps.derive } : {}, names);
    const { owner, companyId, rootPublicKey, certificate, policy } = company;
    const token = await deps.api.setup(code, companyId, owner.upload, rootPublicKey, policy);
    return enrolled(owner, token, (t) => deps.api.uploadKeys(t, owner.upload, certificate));
  };

/** The identity provider's answer as a sign-up's: an unknown ticket is a broken invitation */
export const oidcOutcome = (
  token: Awaited<ReturnType<AccountApi["enrolOidc"]>>,
): Outcome<string> | { ok: false; error: SessionError } =>
  token.ok
    ? token
    : { ok: false, error: token.error === "invalid-ticket" ? "invalid-invitation" : token.error };
