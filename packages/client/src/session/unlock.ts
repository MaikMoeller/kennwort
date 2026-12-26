/**
 * Signing in and unlocking with the passphrase (P-02, P-03), the same for the web app and the
 * extension: sign in with the sign-in key, load the ciphertexts, open them. What is open stays in
 * memory (the web app) or in chrome.storage.session (the extension), never on the disk.
 */
import {
  type AccountState,
  type Derive,
  encodeBytes,
  isRetiredBox,
  type Stored,
  unlockWithPassphrase,
} from "@kennwort/core";
import { type PassphraseKeys, passphraseKeys } from "@kennwort/crypto";
import type { AccountApi } from "./api.ts";
import type { Opened } from "./open-account.ts";

/** After the web app's ten minutes without a key press or click, the account locks (P-03) */
export const LOCK_AFTER_MS = 10 * 60 * 1000;

export type SessionError =
  | "wrong-code"
  | "invalid-invitation"
  | "too-many-requests"
  | "wrong-passphrase"
  | "wrong-recovery-key"
  /** The server served a box of AK that a new passphrase replaced (issue #185) */
  | "rolled-back"
  /** The server is configured with another address than the one the device is connected to (P-02) */
  | "other-address"
  /** The server is older than this client and cannot check for which server a signature is (P-02) */
  | "server-outdated"
  | "unreachable"
  | "unexpected";
export type Outcome<T> = { ok: true; value: T } | { ok: false; error: SessionError };

export const signInError = (error: string): SessionError =>
  error === "denied"
    ? "wrong-passphrase"
    : error === "too-many-requests" || error === "locked"
      ? "too-many-requests"
      : error === "other-address" || error === "server-outdated"
        ? error
        : "unexpected";

/**
 * True when the box of AK an unlock came from is one this state saw replaced by a new passphrase
 * (issue #185): the server played an old answer back. Every client asks again once it has merged
 * the state it kept into the served one, which a server that plays the old state back too cannot
 * reach (E-07, E-13).
 */
export const playedBack = (state: AccountState, stored: Stored) =>
  isRetiredBox(state, stored.unlock.passphrase);

const UNLOCK_ERRORS = {
  "wrong-key": "wrong-passphrase",
  "rolled-back": "rolled-back",
  damaged: "unexpected",
} as const;

/** What an unlock with the server gives: the open account and the ciphertexts it was opened from */
export type Unlock = { opened: Opened; stored: Stored };

/**
 * The derivation of one unlock (F-05): sign-in key and unlock key come from the same Argon2id, which
 * takes seconds on a phone, so it runs once (#276); again only if the server names another salt or
 * account than at the sign-in. `wipe` overwrites the keys, which are kept no longer than the unlock.
 */
const derivedOnce = (derive: Derive = passphraseKeys) => {
  const kept = new Map<string, PassphraseKeys>();
  const once: Derive = (passphrase, salt, secretKey, accountId) => {
    const at = `${encodeBytes(accountId)}.${encodeBytes(salt)}`;
    const keys = kept.get(at) ?? derive(passphrase, salt, secretKey, accountId);
    kept.set(at, keys);
    return keys;
  };
  const wipe = () => {
    for (const { unlock, login } of kept.values()) {
      unlock.fill(0);
      login.fill(0);
    }
  };
  return { once, wipe };
};

const unlockDerived = async (
  api: Pick<AccountApi, "signIn" | "keys">,
  accountId: Uint8Array,
  passphrase: string,
  secretKey: Uint8Array,
  derive: Derive,
): Promise<Outcome<Unlock>> => {
  const signedIn = await api.signIn(accountId, passphrase, secretKey, derive);
  if (!signedIn.ok)
    return {
      ok: false,
      error: signedIn.error === "unreachable" ? "unreachable" : signInError(signedIn.error),
    };
  const stored = await api.keys(signedIn.token);
  if (!stored) return { ok: false, error: "unexpected" };
  const unlocked = unlockWithPassphrase(stored, passphrase, secretKey, derive);
  if (!unlocked.ok) return { ok: false, error: UNLOCK_ERRORS[unlocked.error] };
  return {
    ok: true,
    value: { opened: { ...unlocked.value, accountId, token: signedIn.token }, stored },
  };
};

/**
 * Signs in with the sign-in key (P-02), loads the ciphertexts and opens them (P-03). A server that
 * does not answer at all is "unreachable": the web app then unlocks from its offline copy (K-308
 * part b, apps/web/src/session/session.ts); the extension has none.
 */
export const signInAndUnlock = async (
  api: Pick<AccountApi, "signIn" | "keys">,
  accountId: Uint8Array,
  passphrase: string,
  secretKey: Uint8Array,
  derive?: Derive,
): Promise<Outcome<Unlock>> => {
  const { once, wipe } = derivedOnce(derive);
  try {
    return await unlockDerived(api, accountId, passphrase, secretKey, once);
  } finally {
    wipe();
  }
};
