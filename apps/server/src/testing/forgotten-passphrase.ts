// An owner who forgot the passphrase and sets a new one with the Recovery Key (P-12), for the
// account and attack tests
import {
  encodeBytes,
  renewUnlock,
  signInWithRecoveryKey,
  unlockWithRecoveryKey,
} from "@kennwort/core";
import { quick } from "./owner-with-keys.ts";
import { NEW, type Owner, storedOf } from "./passphrase-setup.ts";

/** What the device sends after it signed in and opened the account with the Recovery Key */
export const renewalOf = async (o: Owner) => {
  const { accountId, secretKey, recoveryKey } = o.owner;
  const signedIn = await signInWithRecoveryKey(o.post, accountId, recoveryKey);
  if (!signedIn.ok) throw new Error(signedIn.error);
  const unlocked = unlockWithRecoveryKey(await storedOf(o, signedIn.token), recoveryKey);
  if (!unlocked.ok) throw new Error(unlocked.error);
  const { accountKey, state } = unlocked.value;
  const renewed = renewUnlock(accountKey, accountId, NEW, secretKey, recoveryKey, {
    derive: quick,
  });
  return { ...renewed, state, token: signedIn.token };
};

type Renewal = Awaited<ReturnType<typeof renewalOf>>;

export const putRenewal = (o: Owner, { upload: u, token }: Renewal) =>
  o.setup.request("/api/account/unlock", {
    method: "PUT",
    token,
    body: {
      accountSalt: encodeBytes(u.accountSalt),
      loginPublicKey: encodeBytes(u.loginPublicKey),
      recoveryLoginPublicKey: encodeBytes(u.recoveryLoginPublicKey),
      unlock: {
        passphrase: encodeBytes(u.unlock.passphrase),
        recovery: encodeBytes(u.unlock.recovery),
      },
      proof: encodeBytes(u.proof),
    },
  });
