/**
 * What the person does on the unlocked device before anything is wrapped (P-04, issue 175). A
 * pairing can be announced by anyone, and its link opens the dialog on the real origin; a click on
 * Connect must not hand out the account. So the person types the entry code the new device shows
 * beside its QR code and the passphrase. The code alone would not do: it follows from the link, so
 * whoever sends the link can send the code along, whether the member then clicks the link or
 * pastes it in the unlocked app. The passphrase that sender does not have.
 */
import {
  type Derive,
  PAIRING_SECRET_LENGTH,
  type Stored,
  serverAddress,
  unlockWithPassphrase,
} from "@kennwort/core";
import { constantTimeEqual, deviceEntryCode, normalizeBase32 } from "@kennwort/crypto";
import type { PairingLink } from "./link.ts";

export type Consent = {
  /** The code typed off the new device's screen */
  code: string;
  passphrase: string;
};

export type ConsentError = "wrong-code" | "wrong-passphrase";

const utf8 = new TextEncoder();

/**
 * Whether the typed code is the one of this one-time key for this link at `server`, the address this
 * device is connected to itself, not the one in the link; typed as people type Base32
 */
export const entryCodeMatches = (
  publicKey: Uint8Array,
  { secret, id }: Pick<PairingLink, "secret" | "id">,
  server: string,
  typed: string,
) =>
  secret.length === PAIRING_SECRET_LENGTH &&
  constantTimeEqual(
    utf8.encode(normalizeBase32(typed)),
    utf8.encode(deviceEntryCode(publicKey, secret, serverAddress(server) ?? "", id)),
  );

/**
 * Whether the passphrase opens the AK of the open account, with the Secret Key this device holds.
 * Checked on the device against the sealed AK; neither the passphrase nor a key from it leaves it.
 */
export const passphraseOpens = (
  stored: Stored,
  account: { accountKey: Uint8Array; secretKey: Uint8Array },
  passphrase: string,
  derive?: Derive,
) => {
  if (!passphrase) return false;
  const unlocked = unlockWithPassphrase(stored, passphrase, account.secretKey, derive);
  if (!unlocked.ok) return false;
  const same = constantTimeEqual(unlocked.value.accountKey, account.accountKey);
  // Only the check was wanted: this copy of AK goes at once
  unlocked.value.accountKey.fill(0);
  return same;
};
