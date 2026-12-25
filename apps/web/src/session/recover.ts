/**
 * The passphrase is forgotten (P-12): sign in and open AK with the Recovery Key, then choose a new
 * passphrase and get a new Recovery Key; the old one no longer signs in. A device that knows this account
 * keeps its Secret Key, so the account's other devices go on working; another device cannot know
 * it and makes a new one, which the new kit shows. So does a device whose Secret Key may be from
 * before another one renewed the account's keys: that one is on the stolen kit. The account state
 * goes to the server with the new ways and names the box of AK they replace (issue #248); another
 * device that wrote the state first makes the server answer stale: then once more from the top.
 * The new keys are shown before they are sent (`show`): the answer may get lost or the app be closed,
 * and then they are nowhere else, while the old ones may no longer count (issue #322).
 */
import { sentWithoutAnswer } from "@kennwort/client/account/passphrase.ts";
import {
  bytes,
  encodeBytes,
  isRenewedAccount,
  mergeRetiredUnlock,
  openState,
  type RecoveredAccount,
  renewUnlock,
  type Stored,
  type Unlocked,
  unlockWithRecoveryKey,
} from "@kennwort/core";
import { randomBytes, SECRET_KEY_LENGTH } from "@kennwort/crypto";
import { readDevice } from "./device.ts";
import type { DeviceMemory } from "./device-memory.ts";
import { keepAccount, withKeptState } from "./offline-unlock.ts";
import {
  type NewKeys,
  type Opened,
  type SessionDeps,
  type SessionError,
  signInError,
} from "./session.ts";

const ATTEMPTS = 2;
const fail = (error: RecoverError) => ({ ok: false as const, error });

export type RecoverError =
  | SessionError
  /** Sent and not confirmed: the server may have taken it or still take it, so any kit may count */
  | "unconfirmed";
/** Takes the new kit's keys to the screen */
export type ShowKeys = (keys: NewKeys) => void;
type RecoverOutcome<T> = { ok: true; value: T } | { ok: false; error: RecoverError };

type RecoverDeps = Pick<SessionDeps, "api" | "derive" | "random" | "storage" | "copy">;
/** `stored`: the account as the server holds it now, made of what this device sent */
type Recovered = RecoverOutcome<{ opened: Opened; keys: NewKeys; stored: Stored }>;
type Recovering = {
  accountId: Uint8Array;
  token: string;
  recoveryKey: Uint8Array;
  passphrase: string;
  show: ShowKeys | undefined;
};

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

/**
 * The account to renew: the server's state, with every replaced box this device can name. The names
 * in its kept state go along, since the server may hold an older state (a backup), and so does the
 * box in its offline copy, which the served one may not be (RecoveredAccount). Only names: whatever
 * else differs is merged as at every unlock.
 */
const accountToRenew = async (
  copy: RecoverDeps["copy"],
  accountId: Uint8Array,
  stored: Stored,
  unlocked: Unlocked,
): Promise<RecoveredAccount> => {
  const { accountKey, state } = unlocked;
  const known = await withKeptState(copy, accountId, unlocked);
  const kept = await copy?.keys(encodeBytes(accountId));
  return {
    accountKey,
    accountId,
    state: {
      ...state,
      retiredUnlock: mergeRetiredUnlock(state.retiredUnlock, known.state.retiredUnlock),
    },
    stateCounter: stored.stateCounter,
    replaced: [stored, ...(kept ? [kept] : [])].map(({ unlock }) => unlock.passphrase),
  };
};

/**
 * What became of the new ways (#322). Only what the server serves shows that it took them: a browser
 * sends the PUT again by itself when the connection breaks, and then the refusal of the second one
 * is all that arrives. Without the new box there they may still be on their way, except after
 * "stale": the server's counter only rises, so what was behind it once is never taken later.
 */
const replaced = async (
  api: RecoverDeps["api"],
  token: string,
  upload: ReturnType<typeof renewUnlock>["upload"],
) => {
  const answer = await api.replaceUnlock(token, upload);
  if (answer === "ok") return answer;
  const found = await sentWithoutAnswer(api, token, upload.unlock.passphrase);
  if (found === "ok") return found;
  return answer === "stale" && found === "unreachable" ? answer : ("unconfirmed" as const);
};

/** One attempt on top of the state the server holds now, and the next one when it was stale */
const attempt = async (deps: RecoverDeps, by: Recovering, left: number): Promise<Recovered> => {
  const { accountId, token } = by;
  const stored = await deps.api.keys(token);
  if (!stored) return fail("unexpected");
  const unlocked = unlockWithRecoveryKey(stored, by.recoveryKey);
  if (!unlocked.ok)
    return fail(unlocked.error === "wrong-key" ? "wrong-recovery-key" : "unexpected");
  const secretKey = await secretKeyFor(deps, accountId, unlocked.value);
  const account = await accountToRenew(deps.copy, accountId, stored, unlocked.value);
  const options = deps.derive ? { derive: deps.derive } : {};
  const renewed = renewUnlock(account, by.passphrase, secretKey, by.recoveryKey, options);
  const keys = { accountId, secretKey, recoveryKey: renewed.recoveryKey };
  by.show?.(keys);
  const answer = await replaced(deps.api, token, renewed.upload);
  if (answer !== "ok") {
    // Not opened after all: AK does not linger in memory
    account.accountKey.fill(0);
    if (answer !== "stale") return fail(answer);
    return left > 1 ? attempt(deps, by, left - 1) : fail("unexpected");
  }
  const { accountSalt, unlock, state, stateCounter } = renewed.upload;
  return {
    ok: true,
    value: {
      opened: { ...unlocked.value, state: renewed.state, accountId, token },
      keys,
      stored: { ...stored, accountSalt, unlock, state, stateCounter },
    },
  };
};

export const recoverAccount = async (
  deps: RecoverDeps,
  recoveryKey: Uint8Array,
  passphrase: string,
  accountIdText?: string,
  show?: ShowKeys,
): Promise<Recovered> => {
  const id = bytes(16).safeParse(accountIdText ?? readDevice(deps.storage)?.accountId);
  if (!id.success) return fail("wrong-recovery-key");
  const accountId = id.data;
  const signedIn = await deps.api.signInWithRecovery(accountId, recoveryKey);
  if (!signedIn.ok) {
    const error = signInError(signedIn.error);
    return fail(error === "wrong-passphrase" ? "wrong-recovery-key" : error);
  }
  const { token } = signedIn;
  return attempt(deps, { accountId, token, recoveryKey, passphrase, show }, ATTEMPTS);
};

/**
 * Opens the account with the Recovery Key and a new passphrase. The device keeps the new stand as it
 * sent it: a server asked again could stay silent, and the copy with the forgotten passphrase's box
 * and without its name would stay (issue #248)
 */
export const recoverWith =
  (
    deps: RecoverDeps,
    remember: DeviceMemory["remember"],
    open: (value: Opened) => void,
    onReplaced: () => void,
  ) =>
  async (
    recoveryKey: Uint8Array,
    passphrase: string,
    accountIdText?: string,
    show?: ShowKeys,
  ): Promise<RecoverOutcome<NewKeys>> => {
    const result = await recoverAccount(deps, recoveryKey, passphrase, accountIdText, show);
    if (!result.ok) return result;
    const { keys, opened: served, stored } = result.value;
    onReplaced();
    remember(keys.accountId, keys.secretKey);
    // The server's state, like at every unlock, with what this device kept merged in (E-07)
    const value = { ...served, ...(await withKeptState(deps.copy, keys.accountId, served)) };
    // Kept before it is open: a lock between the two writes would overwrite AK, and the kept state
    // without the new name would stay
    await keepAccount(deps.copy, stored, value);
    open(value);
    return { ok: true, value: keys };
  };
