/**
 * The company policy on the client (K-304, F-07): loaded with the company, checked under the pinned
 * root and against the newest version this account has seen, then applied (the lock time). Owners
 * sign a new version with the root key: another lock time, or the company's name (#178). A policy
 * that does not check out changes nothing.
 */
import {
  type AccountState,
  bytes,
  checkPolicy,
  cleanMemberName,
  encodeBytes,
  type PolicyError,
  signPolicy,
  trustedRoot,
  type UnsignedPolicy,
} from "@kennwort/core";
import type { MembersApi } from "../session/members-api.ts";
import type { OpenAccount, Opened } from "../session/open-account.ts";
import type { PolicyApi } from "../session/policy-api.ts";
import type { StateDeps } from "../session/state-sync.ts";

/** The open account and its automatic lock, which the policy sets */
export type PolicyAccount = OpenAccount & { setLockAfter: (ms: number) => void };

export type PolicyDeps = Pick<MembersApi, "company"> & PolicyApi & StateDeps;
export type LoadPolicyError = "unreachable" | "root-mismatch" | PolicyError;

/**
 * The policy checked under the pinned root, with the recovery key's public half the server serves
 * beside it; that key counts only where the policy names its fingerprint (K-307 part c)
 */
export const loadCompanyPolicy = async (
  api: Pick<PolicyDeps, "company">,
  opened: Opened,
): Promise<
  | { ok: true; value: { policy: UnsignedPolicy; recoveryPublicKey: Uint8Array | null } }
  | { ok: false; error: LoadPolicyError }
> => {
  const company = await api.company(opened.token);
  const companyId = bytes(16).safeParse(company?.id);
  if (!company || !companyId.success) return { ok: false, error: "unreachable" };
  const root = trustedRoot(opened.state.rootFingerprint, company.rootPublicKey);
  if (!root) return { ok: false, error: "root-mismatch" };
  const checked = checkPolicy(root, companyId.data, opened.state.policy, company.policy);
  return checked.ok
    ? { ok: true, value: { policy: checked.value, recoveryPublicKey: company.recoveryPublicKey } }
    : checked;
};

export const loadPolicy = async (
  api: Pick<PolicyDeps, "company">,
  opened: Opened,
): Promise<{ ok: true; value: UnsignedPolicy } | { ok: false; error: LoadPolicyError }> => {
  const loaded = await loadCompanyPolicy(api, opened);
  return loaded.ok ? { ok: true, value: loaded.value.policy } : loaded;
};

const MINUTE = 60_000;

/** Whether the state does not hold this policy yet; one version may lack the name (#178) */
const isNews = (state: AccountState, { version, name }: UnsignedPolicy) =>
  version > state.policy || (version > 0 && version === state.policy && name !== state.companyName);

/** The state with the policy's version, lock time and company name, or without a name */
const remembering = (state: AccountState, policy: UnsignedPolicy): AccountState => {
  const { companyName: _, ...rest } = state;
  return {
    ...rest,
    policy: policy.version,
    policyLock: policy.lockAfterMinutes,
    ...(policy.name === undefined ? {} : { companyName: policy.name }),
  };
};

/**
 * The newest policy each session applied. The account state names it only once the server has
 * written that state; an older answer arriving before would otherwise bring the old lock time back
 */
const applied = new WeakMap<PolicyAccount, { account: string; version: number; minutes: number }>();

/** The version and lock time no older policy may replace: applied here, or in the account state */
const newestKnown = (session: PolicyAccount, { accountId, state }: Opened) => {
  const here = applied.get(session);
  return here?.account === encodeBytes(accountId) && here.version > state.policy
    ? here
    : { version: state.policy, minutes: state.policyLock };
};

/**
 * The policy in force: the lock time from a valid policy, its version, lock time and the company's
 * name remembered for every device; when the check fails or the server is away, the last valid one
 * stays (P-07)
 */
export const applyPolicy = async (api: PolicyDeps, session: PolicyAccount) => {
  const opened = session.opened();
  if (!opened) return { ok: false as const, error: "unreachable" as const };
  const loaded = await loadPolicy(api, opened);
  // Locked or another account opened while it loaded: this policy is not that account's. The same
  // account under a newer state (a sync, a new token) is still it
  const now = session.opened();
  if (!now || encodeBytes(now.accountId) !== encodeBytes(opened.accountId))
    return { ok: false as const, error: "unreachable" as const };
  // A newer policy applied while this one loaded (an owner's save) wins: a slower, older answer or
  // a failed load falls back to that one
  const newest = newestKnown(session, now);
  const current = loaded.ok && loaded.value.version >= newest.version;
  const minutes = current ? loaded.value.lockAfterMinutes : newest.minutes;
  session.setLockAfter(minutes * MINUTE);
  if (!loaded.ok) return loaded;
  if (!current) return { ok: false as const, error: "older" as const };
  const policy = loaded.value;
  applied.set(session, {
    account: encodeBytes(now.accountId),
    version: policy.version,
    minutes: policy.lockAfterMinutes,
  });
  if (isNews(opened.state, policy))
    await session.updateState(api, (state) =>
      isNews(state, policy) ? remembering(state, policy) : undefined,
    );
  return loaded;
};

/**
 * An owner's change: the next version, made from the policy in force so that everything else stays,
 * signed with the root key, then applied here
 */
const savePolicy = async (
  api: PolicyDeps,
  session: PolicyAccount,
  change: Partial<Pick<UnsignedPolicy, "lockAfterMinutes" | "name">>,
) => {
  const opened = session.opened();
  const root = opened?.state.rootSecretKey;
  if (!opened || !root) return false;
  const current = await loadPolicy(api, opened);
  if (!current.ok) return false;
  const policy = signPolicy(root, {
    ...current.value,
    ...change,
    version: current.value.version + 1,
  });
  if (!(await api.savePolicy(opened.token, policy))) return false;
  return (await applyPolicy(api, session)).ok;
};

/** An owner's new lock time */
export const saveLockTime = (api: PolicyDeps, session: PolicyAccount, minutes: number) =>
  savePolicy(api, session, { lockAfterMinutes: minutes });

export type CompanyNameError = "bad-name" | "failed";

/** An owner's new name for the company, signed in the next policy (F-07 v2, #178) */
export const saveCompanyName = async (
  api: PolicyDeps,
  session: PolicyAccount,
  typed: string,
): Promise<{ ok: true } | { ok: false; error: CompanyNameError }> => {
  const name = cleanMemberName(typed);
  if (name === undefined) return { ok: false, error: "bad-name" };
  return (await savePolicy(api, session, { name })) ? { ok: true } : { ok: false, error: "failed" };
};
