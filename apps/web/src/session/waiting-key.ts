/**
 * New Secret Keys the server was asked to take (P-12) and this device does not know yet whether it
 * did: the connection may break or the page close before the answer. Each lies next to the
 * remembered device account (device.ts) from before the request until an unlock shows which one
 * counts. The account's salt tells: every renewal makes a new one. Like the Secret Key there, none
 * of them unlocks anything alone.
 */
import { bytes, type Derive, encodeBytes } from "@kennwort/core";
import {
  constantTimeEqual,
  formatSecretKey,
  parseSecretKey,
  passphraseKeys,
} from "@kennwort/crypto";
import {
  type DeviceStorage,
  readDevice,
  rememberDevice,
  renewedSalt,
  sameDevice,
} from "./device.ts";

export type WaitingKey = {
  accountId: string;
  secretKey: Uint8Array;
  /** The account's salt that came with this Secret Key */
  salt: Uint8Array;
  /** What the device remembers of the account until it is clear */
  known: Uint8Array;
  /** When it was put here, in milliseconds */
  at: number;
};

/** A Secret Key with the salt that names it */
type NewKey = Pick<WaitingKey, "secretKey" | "salt">;

const KEY = "kennwort-device-waiting";
/** So long a request may still reach the server after the device gave up on it */
export const UNDER_WAY_MS = 2 * 60_000;
/** The server's yes came: what waits is the account's only Secret Key, not a request */
export const isTaken = ({ secretKey, known }: WaitingKey) => constantTimeEqual(secretKey, known);
export const underWay = (waiting: WaitingKey, now: number) =>
  !isTaken(waiting) && now - waiting.at < UNDER_WAY_MS;

const parsed = (value: unknown): WaitingKey[] => {
  const raw = (value ?? {}) as Record<keyof WaitingKey, unknown>;
  const { accountId, at } = raw;
  const secretKey = parseSecretKey(String(raw.secretKey));
  const known = parseSecretKey(String(raw.known));
  const salt = bytes().safeParse(raw.salt);
  return typeof accountId === "string" &&
    typeof at === "number" &&
    secretKey.ok &&
    known.ok &&
    salt.success
    ? [{ accountId, secretKey: secretKey.value, salt: salt.data, known: known.value, at }]
    : [];
};

const readAll = (storage: DeviceStorage | undefined): WaitingKey[] => {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.flatMap(parsed) : [];
  } catch {
    return [];
  }
};

/** Whether the storage took it */
const writeAll = (storage: DeviceStorage | undefined, all: readonly WaitingKey[]) => {
  const text = JSON.stringify(
    all.map(({ accountId, secretKey, salt, known, at }) => ({
      accountId,
      secretKey: formatSecretKey(secretKey),
      salt: encodeBytes(salt),
      known: formatSecretKey(known),
      at,
    })),
  );
  try {
    if (all.length === 0) storage?.removeItem(KEY);
    else storage?.setItem(KEY, text);
    return storage !== undefined && (all.length === 0 || storage.getItem(KEY) === text);
  } catch {
    return false;
  }
};

export const waitingFor = (storage: DeviceStorage | undefined, accountId: string) =>
  readAll(storage).filter((w) => w.accountId === accountId);

/** Before the request, and once per key: false if the device cannot keep it, then nothing may be sent */
export const addWaiting = (storage: DeviceStorage | undefined, waiting: WaitingKey) =>
  writeAll(storage, [...readAll(storage).filter((w) => !sameDevice(w, waiting)), waiting]);

/** The account's waiting keys go, except those `keep` names */
export const dropWaiting = (
  storage: DeviceStorage | undefined,
  accountId: string,
  keep: (waiting: WaitingKey) => boolean = () => false,
) => {
  const all = readAll(storage);
  const rest = all.filter((w) => w.accountId !== accountId || keep(w));
  if (rest.length < all.length) writeAll(storage, rest);
};

/** The waiting key that belongs to this salt, if one does */
export const waitingWith = <T extends NewKey>(waiting: readonly T[], salt: Uint8Array) =>
  waiting.find((w) => constantTimeEqual(w.salt, salt));

/**
 * The new Secret Keys this device has for the account while its person has only the old recovery
 * kit: the waiting ones, and the remembered one until the new kit is saved
 */
export const newKeysOf = (storage: DeviceStorage | undefined, accountId: string): NewKey[] => {
  const salt = renewedSalt(storage, accountId);
  const device = readDevice(storage);
  return [
    ...waitingFor(storage, accountId),
    ...(salt && device ? [{ secretKey: device.secretKey, salt }] : []),
  ];
};

/**
 * Derives with the new Secret Key where the server names its salt, else with the given one, and
 * says which one it took and whether the salt named it
 */
export const withWaiting =
  (
    waiting: readonly NewKey[],
    derive: Derive = passphraseKeys,
    took: (secretKey: Uint8Array, named: boolean) => void = () => {},
  ): Derive =>
  (passphrase, salt, secretKey, accountId) => {
    const named = waitingWith(waiting, salt)?.secretKey;
    const key = named ?? secretKey;
    took(key, named !== undefined);
    return derive(passphrase, salt, key, accountId);
  };

/** So many other Secret Keys an unlock tries: each one costs an Argon2id and one try at the server */
const MORE_TRIES = 2;

/**
 * The Secret Keys to try after the given one when the salt names none, as after a new passphrase: the
 * new ones this device has, those the server took first, then the newest
 */
export const moreKeys = (given: Uint8Array, storage: DeviceStorage | undefined, id: string) => {
  const waiting = waitingFor(storage, id).toReversed();
  const device = readDevice(storage);
  const others = [
    ...(device && renewedSalt(storage, id) ? [device] : []),
    ...waiting.filter(isTaken),
    ...waiting.filter((w) => !isTaken(w)),
  ].map((k) => k.secretKey);
  const rest = others.filter((key) => !constantTimeEqual(key, given));
  return rest.slice(0, MORE_TRIES);
};

/**
 * Another account is about to be remembered instead of this device's. While the new recovery kit of
 * the one here is not saved, its Secret Key exists nowhere else: it goes to the waiting ones first.
 * False if the storage does not take it; then the account here must stay
 */
export const setAside = (storage: DeviceStorage | undefined, next: string, now: number) => {
  const device = readDevice(storage);
  const salt = device && renewedSalt(storage, device.accountId);
  if (!salt || device.accountId === next) return true;
  return addWaiting(storage, { ...device, salt, known: device.secretKey, at: now });
};

/**
 * Another account was opened on this device while a new Secret Key waited. The remembered account is
 * never replaced: its person was not told to keep the kit at hand. Only a device that knows none any
 * more gets the waiting one back. Until then its account ID and earlier Secret Key lead in
 * (withWaiting), however long that takes: nobody else has that key
 */
export const giveBack = (storage: DeviceStorage | undefined) => {
  if (readDevice(storage)) return;
  const back = readAll(storage).at(-1);
  const id = bytes(16).safeParse(back?.accountId);
  if (back && id.success) rememberDevice(storage, id.data, back.known);
};
