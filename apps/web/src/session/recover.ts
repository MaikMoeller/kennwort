/**
 * The passphrase is forgotten (P-12): sign in and open AK with the Recovery Key, then choose a new
 * passphrase and get a new Recovery Key; the old one no longer signs in. A device that knows this account
 * keeps its Secret Key, so the account's other devices go on working; another device cannot know
 * it and makes a new one, which the new kit shows. So does a device whose Secret Key may be from
 * before another one renewed the account's keys: that one is on the stolen kit.
 */
import {
  bytes,
  encodeBytes,
  isRenewedAccount,
  openState,
  renewUnlock,
  type Unlocked,
  unlockWithRecoveryKey,
} from "@kennwort/core";
import { randomBytes, SECRET_KEY_LENGTH } from "@kennwort/crypto";
import { readDevice } from "./device.ts";
import {
  type NewKeys,
  type Opened,
  type Outcome,
  type SessionDeps,
  type SessionError,
  signInError,
} from "./session.ts";

const fail = (error: SessionError) => ({ ok: false as const, error });

type RecoverDeps = Pick<SessionDeps, "api" | "derive" | "random" | "storage" | "copy">;

/**
 * Whether the Secret Key this device remembers belongs to the AK just opened. AK changes only with
 * the Secret Key (rekeyAccount), so it does while AK is the account's first one. After a renewal
 * the device's own copy has to show it: its state opens under this AK only if the device renewed
 * the keys itself or was connected since, and both remember the new Secret Key before they write
 * the copy. All of it is sealed under AK or lies on this device; nothing is the server's word.
 */
const knowsCurrentKey = async (
  copy: RecoverDeps["copy"],
  accountId: Uint8Array,
  unlocked: Unlocked,
) => {
  if (!isRenewedAccount(unlocked, accountId)) return true;
  const kept = await copy?.state(encodeBytes(accountId));
  return Boolean(kept && openState(unlocked.accountKey, accountId, kept.counter, kept.sealed).ok);
};

/**
 * The remembered Secret Key unless it may be from before the last renewal, else a new one: in doubt the other
 * devices need the new kit, which is better than the key of a stolen one counting again. It is read
 * after the copy and from the storage: another tab may have renewed the keys since this one opened
 */
const secretKeyFor = async (deps: RecoverDeps, accountId: Uint8Array, unlocked: Unlocked) => {
  const current = await knowsCurrentKey(deps.copy, accountId, unlocked);
  const known = readDevice(deps.storage);
  return current && known?.accountId === encodeBytes(accountId)
    ? known.secretKey
    : (deps.random ?? randomBytes)(SECRET_KEY_LENGTH);
};

export const recoverAccount = async (
  deps: RecoverDeps,
  recoveryKey: Uint8Array,
  passphrase: string,
  accountIdText?: string,
): Promise<Outcome<{ opened: Opened; keys: NewKeys }>> => {
  const id = bytes(16).safeParse(accountIdText ?? readDevice(deps.storage)?.accountId);
  if (!id.success) return fail("wrong-recovery-key");
  const accountId = id.data;
  const signedIn = await deps.api.signInWithRecovery(accountId, recoveryKey);
  if (!signedIn.ok) {
    const error = signInError(signedIn.error);
    return fail(error === "wrong-passphrase" ? "wrong-recovery-key" : error);
  }
  const stored = await deps.api.keys(signedIn.token);
  if (!stored) return fail("unexpected");
  const unlocked = unlockWithRecoveryKey(stored, recoveryKey);
  if (!unlocked.ok)
    return fail(unlocked.error === "wrong-key" ? "wrong-recovery-key" : "unexpected");
  const secretKey = await secretKeyFor(deps, accountId, unlocked.value);
  const options = deps.derive ? { derive: deps.derive } : {};
  const { accountKey } = unlocked.value;
  const renewed = renewUnlock(accountKey, accountId, passphrase, secretKey, recoveryKey, options);
  if (!(await deps.api.replaceUnlock(signedIn.token, renewed.upload))) {
    // Not opened after all: AK does not linger in memory
    accountKey.fill(0);
    return fail("unexpected");
  }
  return {
    ok: true,
    value: {
      opened: { ...unlocked.value, accountId, token: signedIn.token },
      keys: { accountId, secretKey, recoveryKey: renewed.recoveryKey },
    },
  };
};
