/**
 * Adding a device (P-04), both sides. The new device announces a one-time key and a secret for the
 * QR code, shows the entry code over both and polls: before the confirmation it hears only the
 * comparison code, with it the package, and a package it cannot open with that secret was not made
 * by an unlocked device of the account and counts as failure. The unlocked device checks the key
 * against the fingerprint from the QR code and wraps AK, account ID, Secret Key and the hash of the
 * sealed state only after the person typed the entry code and the passphrase (consent.ts), and only for a
 * device connected to the same server (link.ts). Both show the comparison code before anyone confirms.
 */

import type { AccountApi, Api } from "@kennwort/client/session/api.ts";
import type { PairingApi } from "@kennwort/client/session/pairing-api.ts";
import {
  type Derive,
  type DevicePackage,
  openDevicePackage,
  PAIRING_SECRET_LENGTH,
  sealDevicePackage,
  serverAddress,
  stateHash,
  unlockWithDevicePackage,
} from "@kennwort/core";
import {
  constantTimeEqual,
  deviceCode,
  deviceEntryCode,
  deviceFingerprint,
  randomBytes,
  xwingKeyPair,
} from "@kennwort/crypto";
import type { Opened } from "../session/session.ts";
import { type Consent, type ConsentError, entryCodeMatches, passphraseOpens } from "./consent.ts";
import { type LinkRefusal, linkRefusal, type NewDeviceLink, type PairingLink } from "./link.ts";

export type NewDevicePairing = {
  keys: { publicKey: Uint8Array; secretKey: Uint8Array };
  id: string;
  pollToken: string;
  link: NewDeviceLink;
};

export const announce = async (
  api: Pick<PairingApi, "announcePairing"> & Pick<Api, "server">,
  random: (length: number) => Uint8Array = randomBytes,
): Promise<NewDevicePairing | undefined> => {
  const server = serverAddress(api.server);
  if (server === undefined) return undefined;
  const keys = xwingKeyPair();
  const announced = await api.announcePairing(keys.publicKey);
  if (!announced) return undefined;
  const link = {
    id: announced.id,
    fingerprint: deviceFingerprint(keys.publicKey),
    secret: random(PAIRING_SECRET_LENGTH),
    server,
  };
  return { keys, id: announced.id, pollToken: announced.pollToken, link };
};

/** The code the new device shows beside its QR code, for the person to type on the other one */
export const entryCode = ({ keys, link }: NewDevicePairing) =>
  deviceEntryCode(keys.publicKey, link.secret, link.server, link.id);

export type PollState =
  | { state: "waiting" }
  | { state: "answered"; code: string }
  | { state: "confirmed"; content: DevicePackage; code: string; token: string }
  | { state: "failed" };

export const poll = async (
  api: Pick<PairingApi, "pollPairing">,
  pairing: NewDevicePairing,
): Promise<PollState> => {
  const answer = await api.pollPairing(pairing.id, pairing.pollToken);
  if (!answer) return { state: "failed" };
  // The code is the server's word until the package is here; the page compares the two
  if (answer.state !== "confirmed") return answer;
  const { publicKey, secretKey } = pairing.keys;
  const opened = openDevicePackage(secretKey, publicKey, pairing.link.secret, answer.package);
  if (!opened.ok) return { state: "failed" };
  const code = deviceCode(publicKey, answer.package);
  return { state: "confirmed", content: opened.value, code, token: answer.token };
};

/** The new device's first unlock with the session the confirmation gave it */
export const joinAccount = async (
  api: Pick<AccountApi, "keys">,
  content: DevicePackage,
  token: string,
): Promise<Opened | undefined> => {
  const stored = await api.keys(token);
  if (!stored) return undefined;
  const unlocked = unlockWithDevicePackage(stored, content);
  return unlocked.ok ? { ...unlocked.value, accountId: content.accountId, token } : undefined;
};

export type AnswerError = "gone" | "other-key" | "unexpected" | LinkRefusal | ConsentError;

/**
 * The unlocked device answers the pairing in the link; returns the comparison code. Nothing is
 * wrapped, and so nothing leaves the device, before the person's consent checks out.
 */
export const answerPairing = async (
  api: Pick<PairingApi, "pairingKey" | "answerPairing"> &
    Pick<AccountApi, "keys"> &
    Pick<Api, "server">,
  opened: Pick<Opened, "accountKey" | "accountId" | "token">,
  secretKey: Uint8Array,
  link: PairingLink,
  consent: Consent,
  derive?: Derive,
): Promise<{ ok: true; code: string } | { ok: false; error: AnswerError }> => {
  const elsewhere = linkRefusal(api.server, link);
  if (elsewhere) return { ok: false, error: elsewhere };
  const publicKey = await api.pairingKey(opened.token, link.id);
  if (!publicKey) return { ok: false, error: "gone" };
  // The server hands out the key; only the fingerprint from the QR code says it is the device's
  if (!constantTimeEqual(deviceFingerprint(publicKey), link.fingerprint))
    return { ok: false, error: "other-key" };
  if (!entryCodeMatches(publicKey, link, api.server, consent.code))
    return { ok: false, error: "wrong-code" };
  const stored = await api.keys(opened.token);
  if (!stored) return { ok: false, error: "unexpected" };
  const account = { accountKey: opened.accountKey, secretKey };
  if (!passphraseOpens(stored, account, consent.passphrase, derive))
    return { ok: false, error: "wrong-passphrase" };
  const pkg = sealDevicePackage(publicKey, link.secret, {
    accountKey: opened.accountKey,
    accountId: opened.accountId,
    secretKey,
    stateHash: stateHash(stored.state),
  });
  if (!(await api.answerPairing(opened.token, link.id, pkg))) return { ok: false, error: "gone" };
  return { ok: true, code: deviceCode(publicKey, pkg) };
};
