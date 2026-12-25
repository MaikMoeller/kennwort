// An owner who forgot the passphrase and sets a new one with the Recovery Key (P-12), for the
// account and attack tests
import {
  type RenewalUpload,
  renewUnlock,
  signInWithRecoveryKey,
  unlockToWire,
  unlockWithRecoveryKey,
} from "@kennwort/core";
import { quick } from "./owner-with-keys.ts";
import { NEW, type Owner, storedOf } from "./passphrase-setup.ts";

/** What the device sends after it signed in and opened the account with the Recovery Key */
export const renewalOf = async (o: Owner) => {
  const { accountId, secretKey, recoveryKey } = o.owner;
  const signedIn = await signInWithRecoveryKey(o.post, accountId, recoveryKey);
  if (!signedIn.ok) throw new Error(signedIn.error);
  const stored = await storedOf(o, signedIn.token);
  const unlocked = unlockWithRecoveryKey(stored, recoveryKey);
  if (!unlocked.ok) throw new Error(unlocked.error);
  const { accountKey, state } = unlocked.value;
  const { stateCounter } = stored;
  const replaced = [stored.unlock.passphrase];
  const account = { accountKey, accountId, state, stateCounter, replaced };
  const renewed = renewUnlock(account, NEW, secretKey, recoveryKey, { derive: quick });
  return { ...renewed, token: signedIn.token };
};

/** Any body, as a client that does not keep to the format would send it */
export const putUnlock = (o: Owner, body: unknown, token = o.token) =>
  o.setup.request("/api/account/unlock", { method: "PUT", body, ...(token ? { token } : {}) });

export const putRenewal = (o: Owner, made: { upload: RenewalUpload; token: string }) =>
  putUnlock(o, unlockToWire(made.upload), made.token);
