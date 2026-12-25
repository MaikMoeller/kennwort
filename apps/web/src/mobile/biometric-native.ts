/**
 * The webview's side of the Keystore key behind fingerprint or face (#277, P-30): four Rust commands
 * (apps/mobile/src-tauri/src/biometric.rs) that reach BiometricPlugin.kt. It only makes the key, seals
 * and opens with it and reports; every rule is in biometric.ts. Whatever comes back is parsed, and
 * anything unexpected counts as failed.
 */
import { bytes, encodeBytes } from "@kennwort/core";
import type { Invoke } from "./native-send.ts";

export type NativeStatus = {
  /**
   * Whether the phone can ask for a strong biometric check: "none" without an enrolled finger or
   * face, "busy" when the sensor is not there for now, "unsupported" for good
   */
  usable: "ready" | "none" | "busy" | "unsupported";
  /** The account's key: "invalidated" once a finger was enrolled or the screen lock switched off */
  key: "valid" | "invalidated" | "missing";
  /** Android's boot counter, and the milliseconds since that boot */
  boot: number;
  elapsed: number;
};

export type NativeError = "cancelled" | "locked-out" | "invalidated" | "failed";
export type NativeAnswer = { ok: true; value: Uint8Array } | { ok: false; error: NativeError };

/** What Android's own dialog says */
export type Prompt = { title: string; cancel: string };

export type NativeBiometric = {
  /** Undefined outside Android, or when the plugin does not answer */
  status: (account: string) => Promise<NativeStatus | undefined>;
  /** Makes a new key for the account in place of the old one, asks for the finger and seals once */
  seal: (
    account: string,
    aad: Uint8Array,
    plain: Uint8Array,
    prompt: Prompt,
  ) => Promise<NativeAnswer>;
  /** Asks for the finger and opens */
  open: (
    account: string,
    aad: Uint8Array,
    sealed: Uint8Array,
    prompt: Prompt,
  ) => Promise<NativeAnswer>;
  /** Deletes the account's key */
  drop: (account: string) => Promise<void>;
};

const oneOf = <T extends string>(allowed: readonly T[], value: unknown): T | undefined =>
  allowed.find((item) => item === value);

const counter = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

const parseStatus = (answer: unknown): NativeStatus | undefined => {
  const raw = (answer ?? {}) as Record<string, unknown>;
  const usable = oneOf(["ready", "none", "busy", "unsupported"], raw.usable);
  const key = oneOf(["valid", "invalidated", "missing"], raw.key);
  const boot = counter(raw.boot);
  const elapsed = counter(raw.elapsed);
  return usable && key && boot !== undefined && elapsed !== undefined
    ? { usable, key, boot, elapsed }
    : undefined;
};

const parseAnswer = (answer: unknown): NativeAnswer => {
  const raw = (answer ?? {}) as { data?: unknown; error?: unknown };
  const data = bytes().safeParse(raw.data);
  if (data.success && data.data.length > 0) return { ok: true, value: data.data };
  const error = oneOf(["cancelled", "locked-out", "invalidated", "failed"], raw.error);
  return { ok: false, error: error ?? "failed" };
};

export const nativeBiometric = (invoke: Invoke): NativeBiometric => {
  const run = (
    command: "biometric_seal" | "biometric_open",
    account: string,
    aad: Uint8Array,
    data: Uint8Array,
    prompt: Prompt,
  ) =>
    invoke<unknown>(command, {
      request: { account, aad: encodeBytes(aad), data: encodeBytes(data), ...prompt },
    }).then(parseAnswer, () => ({ ok: false as const, error: "failed" as const }));
  return {
    status: (account) =>
      invoke<unknown>("biometric_status", { account }).then(parseStatus, () => undefined),
    seal: (account, aad, plain, prompt) => run("biometric_seal", account, aad, plain, prompt),
    open: (account, aad, sealed, prompt) => run("biometric_open", account, aad, sealed, prompt),
    drop: (account) =>
      invoke("biometric_drop", { account }).then(
        () => undefined,
        () => undefined,
      ),
  };
};
