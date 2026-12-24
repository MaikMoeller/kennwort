/**
 * The passphrase is forgotten (P-12): sign in and open AK with the Recovery Key, then choose a new
 * passphrase and get a new Recovery Key; the old one no longer signs in. A device that knows this account
 * keeps its Secret Key, so the account's other devices go on working; another device cannot know
 * it and makes a new one, which the new kit shows. The account state goes to the server with the
 * new ways and names the box of AK they replace (issue #248); another device that wrote the state
 * first makes the server answer stale: then once more from the top.
 */
import { bytes, encodeBytes, renewUnlock, unlockWithRecoveryKey } from "@kennwort/core";
import { randomBytes, SECRET_KEY_LENGTH } from "@kennwort/crypto";
import type { DeviceAccount } from "./device.ts";
import {
  type NewKeys,
  type Opened,
  type Outcome,
  type SessionDeps,
  type SessionError,
  signInError,
} from "./session.ts";

const ATTEMPTS = 2;
const fail = (error: SessionError) => ({ ok: false as const, error });

type RecoverDeps = Pick<SessionDeps, "api" | "derive" | "random" | "copy">;
type Recovered = Outcome<{ opened: Opened; keys: NewKeys }>;
type Recovering = {
  accountId: Uint8Array;
  token: string;
  secretKey: Uint8Array;
  recoveryKey: Uint8Array;
  passphrase: string;
};

/** One attempt on top of the state the server holds now, and the next one when it was stale */
const attempt = async (deps: RecoverDeps, by: Recovering, left: number): Promise<Recovered> => {
  const { accountId, token, secretKey } = by;
  const stored = await deps.api.keys(token);
  if (!stored) return fail("unexpected");
  const unlocked = unlockWithRecoveryKey(stored, by.recoveryKey);
  if (!unlocked.ok)
    return fail(unlocked.error === "wrong-key" ? "wrong-recovery-key" : "unexpected");
  const { accountKey, state } = unlocked.value;
  const { stateCounter } = stored;
  const kept = await deps.copy?.keys(encodeBytes(accountId));
  const replaced = [stored, ...(kept ? [kept] : [])].map(({ unlock }) => unlock.passphrase);
  const account = { accountKey, accountId, state, stateCounter, replaced };
  const options = deps.derive ? { derive: deps.derive } : {};
  const renewed = renewUnlock(account, by.passphrase, secretKey, by.recoveryKey, options);
  const answer = await deps.api.replaceUnlock(token, renewed.upload);
  if (answer !== "ok") {
    // Not opened after all: AK does not linger in memory
    accountKey.fill(0);
    return answer === "stale" && left > 1 ? attempt(deps, by, left - 1) : fail("unexpected");
  }
  return {
    ok: true,
    value: {
      opened: { ...unlocked.value, state: renewed.state, accountId, token },
      keys: { accountId, secretKey, recoveryKey: renewed.recoveryKey },
    },
  };
};

export const recoverAccount = async (
  deps: RecoverDeps,
  known: DeviceAccount | undefined,
  recoveryKey: Uint8Array,
  passphrase: string,
  accountIdText?: string,
): Promise<Recovered> => {
  const id = bytes(16).safeParse(accountIdText ?? known?.accountId);
  if (!id.success) return fail("wrong-recovery-key");
  const accountId = id.data;
  const signedIn = await deps.api.signInWithRecovery(accountId, recoveryKey);
  if (!signedIn.ok) {
    const error = signInError(signedIn.error);
    return fail(error === "wrong-passphrase" ? "wrong-recovery-key" : error);
  }
  const secretKey =
    known?.accountId === encodeBytes(accountId)
      ? known.secretKey
      : (deps.random ?? randomBytes)(SECRET_KEY_LENGTH);
  const by = { accountId, token: signedIn.token, secretKey, recoveryKey, passphrase };
  return attempt(deps, by, ATTEMPTS);
};
