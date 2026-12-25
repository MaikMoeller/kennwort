/**
 * What the Android app remembers of unlocking with fingerprint or face (#277, P-30), next to the
 * account ID and Secret Key (session/device.ts): the box sealed in the Keystore (F-17) with the time
 * it is bound to, or why there is none. Nothing here opens anything without the Keystore's key.
 */
import { bytes, encodeBytes } from "@kennwort/core";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
const KEY = "kennwort-biometric";

const WAITS = ["restart", "expired", "unconfirmed"] as const;
const OFFS = ["biometrics-changed", "passphrase-changed", "signed-out", "renewed"] as const;
/** Still turned on: a new box follows the next passphrase */
export type WaitReason = (typeof WAITS)[number];
/** Turned off by the app: the person turns it on again in the settings */
export type OffReason = (typeof OFFS)[number];

export type BiometricRecord = { accountId: string } & (
  | { box: Uint8Array; boot: number; typed: number }
  | { wait: WaitReason }
  | { off: OffReason }
);

const isCount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) >= 0;

export const readBiometric = (storage: Storage | undefined): BiometricRecord | undefined => {
  try {
    const raw = JSON.parse(storage?.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    const accountId = raw?.accountId;
    if (!raw || typeof accountId !== "string") return undefined;
    const box = bytes().safeParse(raw.box);
    const { boot, typed } = raw;
    if (box.success && isCount(boot) && isCount(typed))
      return { accountId, box: box.data, boot, typed };
    const wait = WAITS.find((reason) => reason === raw.wait);
    if (wait) return { accountId, wait };
    const off = OFFS.find((reason) => reason === raw.off);
    return off && { accountId, off };
  } catch {
    return undefined;
  }
};

/** Writes the record, or removes it; false when the storage keeps nothing */
export const writeBiometric = (
  storage: Storage | undefined,
  record: BiometricRecord | undefined,
): boolean => {
  try {
    if (!record) storage?.removeItem(KEY);
    else
      storage?.setItem(
        KEY,
        JSON.stringify("box" in record ? { ...record, box: encodeBytes(record.box) } : record),
      );
    return storage !== undefined;
  } catch {
    return false;
  }
};
