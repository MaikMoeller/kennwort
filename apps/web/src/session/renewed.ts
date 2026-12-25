/**
 * The account under its renewed keys (P-12), with the same session: the new Secret Key remembered on
 * the device, the offline copy, whose boxes the old keys open, emptied and written anew. The renewal
 * asked the server, so the account may be locked by now or another one open (P-03): then nothing
 * opens and the new keys are overwritten. The server has them, so the device keeps what the
 * passphrase needs to unlock.
 */
import type { Renewed } from "@kennwort/client/account/renewal.ts";
import { closeAccount } from "@kennwort/client/session/closing.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { encodeBytes } from "@kennwort/core";
import type { BiometricUnlock } from "../mobile/biometric.ts";
import type { RenewedPlace } from "./lock.ts";
import { type AccountCopy, keepAccount } from "./offline-unlock.ts";
import type { PasskeyUnlock } from "./passkey.ts";

type Parts = {
  copy: AccountCopy | undefined;
  renew: (from: Opened, next: Opened) => RenewedPlace;
  remember: (accountId: Uint8Array, secretKey: Uint8Array) => void;
  rememberAfterLock: (accountId: Uint8Array, secretKey: Uint8Array) => void;
  /** The server removed every passkey of the account, this device's too (K-707) */
  passkey: Pick<PasskeyUnlock, "forget">;
  biometric: Pick<BiometricUnlock, "end"> | undefined;
};

/** `from`: the account the renewal began with. True if it is on screen under its new keys */
export const openRenewed =
  ({ copy, renew, remember, rememberAfterLock, passkey, biometric }: Parts) =>
  async ({ opened: next, stored, secretKey }: Renewed, from: Opened): Promise<boolean> => {
    const place = renew(from, next);
    try {
      // The copy is the other account's now
      if (place === "other-open") rememberAfterLock(next.accountId, secretKey);
      else {
        passkey.forget();
        void biometric?.end("renewed");
        remember(next.accountId, secretKey);
        void copy?.forget();
        void copy?.useAccount(encodeBytes(next.accountId));
        await keepAccount(copy, stored, next);
      }
    } finally {
      if (place === "locked" || place === "other-open") closeAccount(next);
    }
    return place === "on-screen";
  };
