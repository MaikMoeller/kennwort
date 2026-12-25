/**
 * What the extension keeps of its account, as named bytes. The device (server, account ID, Secret
 * Key, device ID) stays over a lock and over a restart of the browser, as in the web app's local
 * storage: in chrome.storage.session (session-keys.ts) and on the disk (device-disk.ts). The
 * unlocked keys (AK, session token) are in the session area only: a lock clears them, they are gone
 * when the browser closes and never reach the disk. The account state is on the disk sealed under AK
 * (disk-state.ts; docs/sicherheitsdesign.md, P-03).
 */
import type { KeptState } from "@kennwort/client/session/state-sync.ts";
import { encodeBytes } from "@kennwort/core";
import type { Keys } from "../session-keys.ts";

export type DeviceRecord = {
  /** The origin of the company's server, e.g. https://kennwort.weber-haustechnik.test */
  server: string;
  accountId: Uint8Array;
  secretKey: Uint8Array;
  /** Names this device to the server for its device list (K-303) */
  deviceId: Uint8Array;
};

export type UnlockedRecord = { accountKey: Uint8Array; token: string };

const text = new TextEncoder();
const bytesToText = (bytes: Uint8Array | undefined) => {
  if (!bytes) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
};
const sized = (bytes: Uint8Array | undefined, length: number) =>
  bytes?.length === length ? bytes : undefined;

export const deviceToKeys = (device: DeviceRecord): Keys => ({
  server: text.encode(device.server),
  account: device.accountId,
  secret: device.secretKey,
  device: device.deviceId,
});

/** The device as stored, or undefined for anything else (a record of an older version, damage) */
export const deviceFromKeys = (keys: Keys): DeviceRecord | undefined => {
  const server = bytesToText(keys.server);
  const accountId = sized(keys.account, 16);
  const secretKey = sized(keys.secret, 16);
  const deviceId = sized(keys.device, 16);
  if (!server || !accountId || !secretKey || !deviceId) return undefined;
  return { server, accountId, secretKey, deviceId };
};

/** Whether both are the same account on the same server, whatever its Secret Key is now */
export const sameAccount = (one: DeviceRecord, other: DeviceRecord | undefined) =>
  one.server === other?.server && encodeBytes(one.accountId) === encodeBytes(other.accountId);

const asText = (device: DeviceRecord) =>
  Object.values(deviceToKeys(device)).map(encodeBytes).join();

/** Whether what is kept is still this device's account, with this Secret Key */
export const sameDevice = (device: DeviceRecord, kept: DeviceRecord | undefined) =>
  kept !== undefined && asText(device) === asText(kept);

export const unlockedToKeys = (unlocked: UnlockedRecord): Keys => ({
  "account-key": unlocked.accountKey,
  token: text.encode(unlocked.token),
});

export const unlockedFromKeys = (keys: Keys): UnlockedRecord | undefined => {
  const accountKey = sized(keys["account-key"], 32);
  const token = bytesToText(keys.token);
  return accountKey && token ? { accountKey, token } : undefined;
};

/** The kept account state: its counter as decimal text, and the ciphertext */
export const keptToKeys = (kept: KeptState): Keys => ({
  counter: text.encode(String(kept.counter)),
  sealed: kept.sealed,
});

export const keptFromKeys = (keys: Keys): KeptState | undefined => {
  const counter = bytesToText(keys.counter);
  const sealed = keys.sealed;
  return counter && /^\d{1,15}$/.test(counter) && sealed
    ? { counter: Number(counter), sealed }
    : undefined;
};
