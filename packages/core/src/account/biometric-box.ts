/**
 * The box behind fingerprint or face in the Android app (F-17, docs/sicherheitsdesign.md P-30): what
 * is sealed and what the seal is bound to. The cipher itself, AES-256-GCM, runs in the Android
 * Keystore, which never hands out the key; here are only its additional data, its content and the
 * version in front.
 *   aad   = enc("kennwort/biometric-box/v1", account ID, device ID, boot count, time since boot)
 *   plain = enc(AK, session token, name of the wrapped AK under the passphrase)
 *   box   = 0x01 ‖ nonce ‖ ciphertext and tag, as the Keystore gave them
 */
import { ACCOUNT_KEY_LENGTH, assertNotOverwritten, decode, encode } from "@kennwort/crypto";
import { err, ok, type Result } from "../result.ts";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { retiredBoxId } from "./retired-unlock.ts";

const VERSION = 1;
/** Nonce and tag of AES-GCM: anything shorter holds nothing */
const OVERHEAD = 12 + 16;
const BOX_ID_LENGTH = 32;

/** Where a box belongs, and when the passphrase was last typed on this device */
export type BiometricPlace = {
  accountId: Uint8Array;
  deviceId: string;
  /** Android's boot counter, and the milliseconds since that boot */
  boot: number;
  typed: number;
};

export type BiometricContent = {
  accountKey: Uint8Array;
  token: string;
  /** Names the wrapped AK the passphrase opened when this was sealed (retiredBoxId) */
  passphraseBox: string;
};

export const biometricAad = ({ accountId, deviceId, boot, typed }: BiometricPlace) =>
  encode("kennwort/biometric-box/v1", accountId, deviceId, boot, typed);

/** What the Keystore seals; `wrapped` is AK as the passphrase opens it, of which only the name goes in */
export const biometricPlain = (accountKey: Uint8Array, token: string, wrapped: Uint8Array) => {
  assertNotOverwritten(accountKey);
  return encode(accountKey, token, bytes(BOX_ID_LENGTH).parse(retiredBoxId(wrapped)));
};

/** The content of an opened box; the caller overwrites `plain`, whatever the outcome */
export const readBiometricPlain = (plain: Uint8Array): Result<BiometricContent, "malformed"> => {
  const parts = decode(plain);
  if (!parts.ok || parts.value.length !== 3) return err("malformed");
  const [accountKey, token, box] = parts.value as [Uint8Array, Uint8Array, Uint8Array];
  if (
    accountKey.length !== ACCOUNT_KEY_LENGTH ||
    token.length === 0 ||
    box.length !== BOX_ID_LENGTH
  ) {
    accountKey.fill(0);
    return err("malformed");
  }
  return ok({
    accountKey,
    token: new TextDecoder().decode(token),
    passphraseBox: encodeBytes(box),
  });
};

/** What the Keystore sealed, with the format's version in front */
export const biometricBox = (sealed: Uint8Array) => Uint8Array.of(VERSION, ...sealed);

/** What the Keystore is to open, or an error for another version and a box too short for any */
export const sealedOfBox = (
  box: Uint8Array,
): Result<Uint8Array, "unknown-version" | "malformed"> =>
  box[0] !== VERSION
    ? err("unknown-version")
    : box.length <= 1 + OVERHEAD
      ? err("malformed")
      : ok(box.slice(1));
