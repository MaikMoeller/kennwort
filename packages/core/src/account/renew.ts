/**
 * New unlock ways after the Recovery Key was used (P-12): who forgot the passphrase chooses a new
 * one and gets a new Recovery Key; the old one no longer signs in. AK stays, so nothing else is
 * sealed anew; the boxes of AK, the account salt and both sign-in keys change, and the account
 * state, written under the next counter, names the passphrase's box they replace (issue #248), so
 * that a server playing it back is noticed (retired-unlock.ts). The limit of keeping AK: whoever
 * kept the old recovery box opens AK with the old key still, until AK itself is rotated. `upload`
 * is what the server gets, signed by the old Recovery Key's sign-in key, so a session alone cannot
 * replace the unlock ways; passphrase, Secret Key and the new Recovery Key stay with the caller.
 * After company recovery (P-13) the account's own Ed25519 key signs instead, and the account state
 * stays as it is.
 */
import {
  ACCOUNT_SALT_LENGTH,
  ed25519KeyPair,
  newRecoveryKey,
  type Part,
  passphraseKeys,
  randomBytes,
  recoveryLoginSeed,
  sealAccountKey,
  sign,
} from "@kennwort/crypto";
import { encodeBytes } from "../sync/bytes.ts";
import { toWire } from "../sync/wire.ts";
import { retireBox } from "./retired-unlock.ts";
import { type AccountState, sealState } from "./state.ts";

type UnlockWays = {
  accountSalt: Uint8Array;
  loginPublicKey: Uint8Array;
  recoveryLoginPublicKey: Uint8Array;
  unlock: { passphrase: Uint8Array; recovery: Uint8Array };
};
/** The account state that names the replaced box of AK, under the next counter */
type NextState = { state: Uint8Array; stateCounter: number };

/** After company recovery (P-13), with the signature by the account's own key (F-03) */
export type UnlockUpload = UnlockWays & { proof: Uint8Array };
/** After the Recovery Key (P-12), with the signature by its sign-in key over all of it (F-03) */
export type RenewalUpload = UnlockWays & NextState & { proof: Uint8Array };

export const RENEWAL_PURPOSE = "unlock-renewal";

/** What both proofs sign: the account (its text, as the server keeps it) and every new way */
export const renewalFields = (accountIdText: string, upload: UnlockWays): Part[] => [
  accountIdText,
  upload.accountSalt,
  upload.loginPublicKey,
  upload.recoveryLoginPublicKey,
  upload.unlock.passphrase,
  upload.unlock.recovery,
];

/** ... and the Recovery Key's proof the account state too: neither counts without the other */
export const recoveryRenewalFields = (
  accountIdText: string,
  upload: UnlockWays & NextState,
): Part[] => [...renewalFields(accountIdText, upload), upload.state, upload.stateCounter];

export const unlockToWire = (upload: UnlockUpload | RenewalUpload) => ({
  ...toWire(upload),
  unlock: toWire(upload.unlock),
});

export type RenewDeps = {
  derive?: typeof passphraseKeys;
  random?: (length: number) => Uint8Array;
  newRecovery?: () => Uint8Array;
};

/** The new salt, sign-in keys and boxes of AK for a new passphrase and a new Recovery Key */
const newUnlockWays = (
  accountKey: Uint8Array,
  accountId: Uint8Array,
  passphrase: string,
  secretKey: Uint8Array,
  deps: RenewDeps,
) => {
  const accountSalt = (deps.random ?? randomBytes)(ACCOUNT_SALT_LENGTH);
  const recoveryKey = (deps.newRecovery ?? newRecoveryKey)();
  const derived = (deps.derive ?? passphraseKeys)(passphrase, accountSalt, secretKey, accountId);
  const ways: UnlockWays = {
    accountSalt,
    loginPublicKey: ed25519KeyPair(derived.login).publicKey,
    recoveryLoginPublicKey: ed25519KeyPair(recoveryLoginSeed(recoveryKey, accountId)).publicKey,
    unlock: {
      passphrase: sealAccountKey(derived.unlock, accountKey, accountId, { kind: "passphrase" }),
      recovery: sealAccountKey(recoveryKey, accountKey, accountId, { kind: "recovery" }),
    },
  };
  return { recoveryKey, ways };
};

/** The account as the Recovery Key opened it */
export type RecoveredAccount = {
  accountKey: Uint8Array;
  accountId: Uint8Array;
  /** The account state the server served, and its counter */
  state: AccountState;
  stateCounter: number;
  /**
   * AK under the forgotten passphrase: the box the server serves and, on a device that kept a copy
   * of the account, that one too. Nobody can open the served one any more to see that it is the
   * real one, so a server could serve another here and keep the real one to play back later
   */
  replaced: Uint8Array[];
};

export const renewUnlock = (
  account: RecoveredAccount,
  passphrase: string,
  secretKey: Uint8Array,
  spentRecoveryKey: Uint8Array,
  deps: RenewDeps = {},
): { recoveryKey: Uint8Array; upload: RenewalUpload; state: AccountState } => {
  const { accountKey, accountId } = account;
  const { recoveryKey, ways } = newUnlockWays(accountKey, accountId, passphrase, secretKey, deps);
  const state = {
    ...account.state,
    retiredUnlock: account.replaced.reduce(retireBox, account.state.retiredUnlock),
  };
  const stateCounter = account.stateCounter + 1;
  const values = {
    ...ways,
    state: sealState(accountKey, accountId, stateCounter, state),
    stateCounter,
  };
  const spentLogin = ed25519KeyPair(recoveryLoginSeed(spentRecoveryKey, accountId));
  const fields = recoveryRenewalFields(encodeBytes(accountId), values);
  const proof = sign(spentLogin.secretKey, RENEWAL_PURPOSE, ...fields);
  return { recoveryKey, upload: { ...values, proof }, state };
};

/**
 * After company recovery (P-13) neither passphrase nor Recovery Key is at hand: the proof is the
 * account's own Ed25519 key from the key block, which only AK opens and whose public half the
 * server holds with the account's bundle. Its own purpose keeps it apart from the other proof.
 */
export const ACCOUNT_RENEWAL_PURPOSE = "unlock-renewal-account";

export const renewUnlockWithAccountKey = (
  accountKey: Uint8Array,
  accountId: Uint8Array,
  passphrase: string,
  secretKey: Uint8Array,
  edSecretKey: Uint8Array,
  deps: RenewDeps = {},
): { recoveryKey: Uint8Array; upload: UnlockUpload } => {
  const { recoveryKey, ways } = newUnlockWays(accountKey, accountId, passphrase, secretKey, deps);
  const fields = renewalFields(encodeBytes(accountId), ways);
  return {
    recoveryKey,
    upload: { ...ways, proof: sign(edSecretKey, ACCOUNT_RENEWAL_PURPOSE, ...fields) },
  };
};
