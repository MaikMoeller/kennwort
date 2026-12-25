/**
 * What this device remembers of its account: the account ID and the Secret Key (F-05), so the user
 * types only the passphrase. Neither unlocks anything alone; AK and every key opened with it stay
 * in memory only (session.ts). A storage that throws or holds nonsense counts as a new device.
 */
import { bytes, encodeBytes } from "@kennwort/core";
import { formatSecretKey, parseSecretKey } from "@kennwort/crypto";

export type DeviceAccount = { accountId: string; secretKey: Uint8Array };
export type DeviceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const KEY = "kennwort-device";

export const readDevice = (storage: DeviceStorage | undefined): DeviceAccount | undefined => {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as {
      accountId?: unknown;
      secretKey?: unknown;
    } | null;
    if (typeof raw?.accountId !== "string" || typeof raw.secretKey !== "string") return undefined;
    const secretKey = parseSecretKey(raw.secretKey);
    return secretKey.ok ? { accountId: raw.accountId, secretKey: secretKey.value } : undefined;
  } catch {
    return undefined;
  }
};

/** Whether both name the same account with the same Secret Key */
export const sameDevice = (a: DeviceAccount | undefined, b: DeviceAccount | undefined) =>
  a?.accountId === b?.accountId &&
  (a && encodeBytes(a.secretKey)) === (b && encodeBytes(b.secretKey));

export const rememberDevice = (
  storage: DeviceStorage | undefined,
  accountId: Uint8Array,
  secretKey: Uint8Array,
  /** After a renewal, until its new recovery kit is saved: the account's salt (renewedSalt) */
  kitMissing?: Uint8Array,
) => {
  try {
    storage?.setItem(
      KEY,
      JSON.stringify({
        accountId: encodeBytes(accountId),
        secretKey: formatSecretKey(secretKey),
        ...(kitMissing ? { kitMissing: encodeBytes(kitMissing) } : {}),
      }),
    );
  } catch {
    // Not remembered: the next unlock asks for the Secret Key again
  }
};

/**
 * The account's salt if the remembered account's keys were renewed and nobody saved the new recovery
 * kit yet (P-12); undefined otherwise. The Secret Key here is then the only one there is
 */
export const renewedSalt = (storage: DeviceStorage | undefined, accountId: string) => {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    const salt = bytes().safeParse(raw?.kitMissing);
    return raw?.accountId === accountId && salt.success ? salt.data : undefined;
  } catch {
    return undefined;
  }
};

export const forgetDevice = (storage: DeviceStorage | undefined) => {
  try {
    storage?.removeItem(KEY);
  } catch {
    // Nothing remembered that could be forgotten
  }
};
