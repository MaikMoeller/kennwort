/**
 * Unlocking (P-03): the passphrase with the Secret Key or the Recovery Key opens AK, AK opens the
 * key block and the account state. The AAD names account and way, so a ciphertext of another
 * account or way does not open. A box of AK that the account state saw replaced by a new
 * passphrase (issue #185) is one the server plays back: it opens nothing. A copy of AK opened from
 * a box is handed out or overwritten, never left behind on a way that fails.
 */
import { type KeyBlock, openAccountKey, openKeyBlock, passphraseKeys } from "@kennwort/crypto";
import { followRoot } from "../membership/root-change.ts";
import { err, ok, type Result } from "../result.ts";
import { encodeBytes } from "../sync/bytes.ts";
import { isRetiredBox } from "./retired-unlock.ts";
import { type AccountState, openState } from "./state.ts";

export type Stored = {
  accountId: Uint8Array;
  accountSalt: Uint8Array;
  /** The public keys under which the server knows the account */
  xwingPublicKey?: Uint8Array | undefined;
  edPublicKey?: Uint8Array | undefined;
  keyBlock: Uint8Array;
  state: Uint8Array;
  stateCounter: number;
  unlock: {
    passphrase: Uint8Array;
    recovery: Uint8Array;
    /** AK under each passkey set up to unlock (K-707); the account state says which may */
    passkeys?: { credentialId: Uint8Array; sealed: Uint8Array }[] | undefined;
  };
};

export type Unlocked = { accountKey: Uint8Array; keyBlock: KeyBlock; state: AccountState };
export type UnlockError = "wrong-key" | "damaged" | "rolled-back";

const isOf = (publicKey: Uint8Array, served: Uint8Array | undefined) =>
  served === undefined || encodeBytes(served) === encodeBytes(publicKey);

/**
 * AK already in hand (a new device got it in its package, P-04): open key block and state. AK stays
 * the caller's, whatever the outcome. An account the server knows under other public keys is not
 * this one: a foreign server set it up with keys of its own around these boxes (P-01).
 */
export const unlockWithAccountKey = (
  accountKey: Uint8Array,
  stored: Stored,
): Result<Unlocked, UnlockError> => {
  const keyBlock = openKeyBlock(accountKey, stored.accountId, stored.keyBlock);
  if (!keyBlock.ok) return err("damaged");
  const { xwing, ed } = keyBlock.value;
  if (!isOf(xwing.publicKey, stored.xwingPublicKey) || !isOf(ed.publicKey, stored.edPublicKey))
    return err("damaged");
  const state = openState(accountKey, stored.accountId, stored.stateCounter, stored.state);
  if (!state.ok) return err("damaged");
  // The key block may still name a root that another device of the account saw replaced (P-07)
  return ok({ accountKey, keyBlock: followRoot(keyBlock.value, state.value), state: state.value });
};

/** AK opened from a box of the server: key block and state, else that copy is overwritten */
export const unlockOpened = (
  accountKey: Uint8Array,
  stored: Stored,
): Result<Unlocked, UnlockError> => {
  const unlocked = unlockWithAccountKey(accountKey, stored);
  if (!unlocked.ok) accountKey.fill(0);
  return unlocked;
};

export const unlockWithPassphrase = (
  stored: Stored,
  passphrase: string,
  secretKey: Uint8Array,
  derive: typeof passphraseKeys = passphraseKeys,
): Result<Unlocked, UnlockError> => {
  const { unlock } = derive(passphrase, stored.accountSalt, secretKey, stored.accountId);
  const accountKey = openAccountKey(unlock, stored.unlock.passphrase, stored.accountId, {
    kind: "passphrase",
  });
  if (!accountKey.ok) return err("wrong-key");
  const unlocked = unlockOpened(accountKey.value, stored);
  if (!unlocked.ok || !isRetiredBox(unlocked.value.state, stored.unlock.passphrase))
    return unlocked;
  // Nothing of a played-back box stays in memory
  accountKey.value.fill(0);
  return err("rolled-back");
};

export const unlockWithRecoveryKey = (
  stored: Stored,
  recoveryKey: Uint8Array,
): Result<Unlocked, UnlockError> => {
  const accountKey = openAccountKey(recoveryKey, stored.unlock.recovery, stored.accountId, {
    kind: "recovery",
  });
  return accountKey.ok ? unlockOpened(accountKey.value, stored) : err("wrong-key");
};
