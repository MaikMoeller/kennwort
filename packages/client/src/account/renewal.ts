/**
 * Renewing the account's keys after its recovery kit got into other hands (P-12, K-307 part e),
 * shared by whoever offers it: the passphrase checked against the account as it unlocks now (a
 * typo would lock it for good), the state merged with the server's, new keys made (rekeyAccount)
 * with every vault key this device holds wrapped to the new bundle, and the server's answer.
 * What follows in the vaults, once an owner or admin certified the new bundle, is the vault
 * catch-up's (apps/web/src/vaults/renewal.ts).
 */
import {
  type Derive,
  encodeBytes,
  type Keyring,
  type MemberView,
  mergeStates,
  type Rekeyed,
  rekeyAccount,
  type Stored,
  signAudit,
  unlockWithPassphrase,
} from "@kennwort/core";
import { constantTimeEqual, overwritten, randomBytes } from "@kennwort/crypto";
import type { Api } from "../session/api.ts";
import type { Opened } from "../session/open-account.ts";
import type { RecoveryApi } from "../session/recovery-api.ts";

export type RenewalApi = Pick<Api, "keys" | "rekey"> & Pick<RecoveryApi, "auditAction">;
export type RenewalError =
  | "wrong-passphrase"
  | "unreachable"
  | "damaged"
  | "refused"
  | "conflict"
  | "unconfirmed"
  /** Whether the server took the new keys is not known: the next unlock shows it */
  | "unclear"
  /** The device could not keep the new Secret Key: nothing was sent */
  | "not-kept";

/**
 * Whether nobody has confirmed the account yet. Its keys stay until then: the invitation is bound
 * to them (P-08), and new ones could not be told from a stranger's (P-12)
 */
export const isUnconfirmed = (me: Pick<MemberView, "status"> | undefined) =>
  me?.status === "waiting" || me?.status === "pending" || me?.status === "enrolled";

export type Renewed = {
  /** The account open under its new keys, with the same session */
  opened: Opened;
  secretKey: Uint8Array;
  recoveryKey: Uint8Array;
  /** The account's ciphertexts as the server now holds them, for the offline copy */
  stored: Stored;
};

/** What the device keeps before the server is asked; every renewal makes a new salt */
export type NewSecretKey = { secretKey: Uint8Array; accountSalt: Uint8Array };

export type RenewalInput = {
  passphrase: string;
  /** The Secret Key this device unlocks with now */
  secretKey: Uint8Array;
  /** Every vault key this device holds, of every epoch */
  rings: readonly Keyring[];
  /** The company, to sign the renewal into the audit log (P-20); none, no entry */
  companyId?: Uint8Array | undefined;
  derive?: Derive | undefined;
  /**
   * Keeps the new Secret Key on the device before the server is asked, until it is clear which one
   * counts: the answer may never come. False if it could not
   */
  keep: (made: NewSecretKey) => boolean;
  /** The account's own row in the members list, as this device checked it (isUnconfirmed) */
  me: Pick<MemberView, "status"> | undefined;
};

const ATTEMPTS = 2;

const storedOf = (accountId: Uint8Array, made: Rekeyed): Stored => ({
  accountId,
  accountSalt: made.upload.accountSalt,
  xwingPublicKey: made.upload.xwingPublicKey,
  edPublicKey: made.upload.edPublicKey,
  keyBlock: made.upload.keyBlock,
  state: made.upload.state,
  stateCounter: made.upload.stateCounter,
  unlock: made.upload.unlock,
});

const wipe = (made: Rekeyed) => {
  for (const key of [made.accountKey, made.secretKey, made.recoveryKey, made.keyBlock.ed.secretKey])
    key.fill(0);
};

/** Whether the server holds these new keys; undefined while it does not say */
const holds = async (api: RenewalApi, token: string, { upload }: Rekeyed) => {
  const stored = await api.keys(token);
  return (
    stored &&
    constantTimeEqual(stored.accountSalt, upload.accountSalt) &&
    constantTimeEqual(stored.unlock.passphrase, upload.unlock.passphrase)
  );
};

/**
 * Sends the new keys, kept on the device before. An answer other than a yes may be wrong about it:
 * the connection broke after the server took them, or something in between sent the request twice.
 * So the server is asked what it holds
 */
const send = async (
  api: RenewalApi,
  token: string,
  made: Rekeyed,
  keep: RenewalInput["keep"],
): Promise<"ok" | RenewalError | "stale"> => {
  const { accountSalt } = made.upload;
  if (!keep({ secretKey: made.secretKey, accountSalt })) return "not-kept";
  const answer = await api.rekey(token, made.upload);
  if (answer === "ok" || answer === "unconfirmed") return answer;
  const held = await holds(api, token, made);
  if (held) return "ok";
  // A request without an answer may still be on its way
  return held === undefined || answer === "unreachable" ? "unclear" : answer;
};

/** One attempt on top of the state the server holds now; "stale" when another device wrote first */
const attempt = async (
  api: RenewalApi,
  opened: Opened,
  input: RenewalInput,
): Promise<{ ok: true; value: Rekeyed } | { ok: false; error: RenewalError | "stale" }> => {
  const stored = await api.keys(opened.token);
  if (!stored) return { ok: false, error: "unreachable" };
  const now = unlockWithPassphrase(stored, input.passphrase, input.secretKey, input.derive);
  if (!now.ok)
    return { ok: false, error: now.error === "wrong-key" ? "wrong-passphrase" : "damaged" };
  const own = constantTimeEqual(now.value.accountKey, opened.accountKey);
  // This copy of AK only showed whose box it is: the open account keeps its own
  now.value.accountKey.fill(0);
  // The passphrase is right, but these are other keys than the open account's: renewed since. An
  // account locked meanwhile has no keys any more to compare with
  if (!own)
    return { ok: false, error: overwritten(opened.accountKey) ? "wrong-passphrase" : "unclear" };
  const state = mergeStates(opened.state, now.value.state);
  if (!state.ok) return { ok: false, error: "damaged" };
  const made = rekeyAccount(
    { ...opened, state: state.value, stateCounter: stored.stateCounter },
    input.passphrase,
    input.rings,
    input.derive ? { derive: input.derive } : {},
  );
  const answer = await send(api, opened.token, made, input.keep);
  if (answer === "ok") return { ok: true, value: made };
  wipe(made);
  return { ok: false, error: answer };
};

/** The renewal signed into the audit log with the new key, once (P-20) */
const audit = (api: RenewalApi, opened: Opened, companyId: Uint8Array) => {
  const event = {
    companyId: encodeBytes(companyId),
    actor: encodeBytes(opened.accountId),
    action: "account-rekey" as const,
    subject: encodeBytes(randomBytes(16)),
  };
  return api.auditAction(
    opened.token,
    event.action,
    event.subject,
    signAudit(opened.keyBlock.ed.secretKey, event),
  );
};

export const renewKeys = async (
  api: RenewalApi,
  opened: Opened,
  input: RenewalInput,
): Promise<{ ok: true; value: Renewed } | { ok: false; error: RenewalError }> => {
  if (isUnconfirmed(input.me)) return { ok: false, error: "unconfirmed" };
  for (let tried = 0; tried < ATTEMPTS; tried++) {
    const done = await attempt(api, opened, input);
    if (!done.ok) {
      if (done.error === "stale") continue;
      return { ok: false, error: done.error };
    }
    const made = done.value;
    const next: Opened = {
      accountId: opened.accountId,
      token: opened.token,
      accountKey: made.accountKey,
      keyBlock: made.keyBlock,
      state: made.state,
    };
    if (input.companyId) await audit(api, next, input.companyId);
    return {
      ok: true,
      value: {
        opened: next,
        secretKey: made.secretKey,
        recoveryKey: made.recoveryKey,
        stored: storedOf(opened.accountId, made),
      },
    };
  }
  return { ok: false, error: "conflict" };
};
