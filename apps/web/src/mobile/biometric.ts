/**
 * Unlocking with fingerprint or face in the Android app (#277, docs/sicherheitsdesign.md P-30): every
 * rule of it. AK and the session token lie in a box (F-17) under a Keystore key that Android uses
 * only after a strong biometric check; the box is bound to account, device and the time the
 * passphrase was last typed. A restart, seven days, another finger, a new passphrase, renewed keys
 * and signing out end it. Only the mobile app's build holds this file (start.tsx); the server
 * learns nothing of it.
 */
import type { Call } from "@kennwort/client/session/api.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { playedBack } from "@kennwort/client/session/unlock.ts";
import {
  type BiometricContent,
  biometricAad,
  biometricBox,
  biometricPlain,
  bytes,
  type Derive,
  encodeBytes,
  readBiometricPlain,
  retiredBoxId,
  type Stored,
  StoredWire,
  sealedOfBox,
  unlockWithAccountKey,
  unlockWithPassphrase,
} from "@kennwort/core";
import { constantTimeEqual, overwritten } from "@kennwort/crypto";
import { m } from "@kennwort/ui";
import { createSignal } from "solid-js";
import type { DeviceAccount } from "../session/device.ts";
import {
  type AccountCopy,
  keepAccount,
  withKeptState,
  withServedState,
} from "../session/offline-unlock.ts";
import type { NativeBiometric, NativeError, NativeStatus } from "./biometric-native.ts";
import {
  type BiometricRecord,
  type OffReason,
  readBiometric,
  type WaitReason,
  writeBiometric,
} from "./biometric-record.ts";

/** The passphrase is typed at least this often (P-30, "Why 7 days") */
export const PASSPHRASE_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

export type BiometricState =
  | { state: "off"; reason?: OffReason }
  /** Turned on, but this time the passphrase is needed */
  | { state: "waiting"; reason: WaitReason | "unavailable" }
  /** A box is there; refresh() has not judged it yet */
  | { state: "unchecked" }
  | { state: "ready" };

export type BiometricError =
  | Exclude<NativeError, "invalidated">
  /** No box to open any more: the state says why */
  | "passphrase-needed"
  | "wrong-passphrase"
  | "unreachable"
  | "unavailable"
  /** Locked while Android or the server was asked: nothing is sealed (P-03) */
  | "locked";
type Outcome = { ok: true } | { ok: false; error: BiometricError };

/** What the session gives this module (session/session.ts) */
export type BiometricParts = {
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem"> | undefined;
  copy: AccountCopy | undefined;
  derive: Derive | undefined;
  opened: () => Opened | undefined;
  open: (value: Opened) => void;
  setOpened: (value: Opened) => void;
  lock: () => void;
  device: () => DeviceAccount | undefined;
};
/** The plugin, the calls to the server and this device's ID (P-04) */
export type BiometricPlatform = { native: NativeBiometric; call: Call; deviceId: string };

/** By its AK, an account the finger opened without the server: the session that waits for it */
type Offline = WeakMap<Uint8Array, Pick<BiometricContent, "token" | "passphraseBox">>;
type Boxed = Extract<BiometricRecord, { box: Uint8Array }>;

const fail = (error: BiometricError) => ({ ok: false as const, error });
const DONE = { ok: true as const };

/** Whether the record is still the one read before a wait */
const same = (a: BiometricRecord | undefined, b: BiometricRecord | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * What the record is worth now. A key the Keystore destroyed counts before anything else: also
 * while the passphrase is awaited, a finger enrolled in between turns it off. The time is Android's
 * boot counter and the time since boot, which the person holding the phone cannot set
 */
export const judge = (
  record: BiometricRecord | undefined,
  status: NativeStatus | undefined,
): BiometricState => {
  if (!record) return { state: "off" };
  if ("off" in record) return { state: "off", reason: record.off };
  if (status && (status.key !== "valid" || status.usable === "none"))
    return { state: "off", reason: "biometrics-changed" };
  if ("wait" in record) return { state: "waiting", reason: record.wait };
  if (status?.usable !== "ready") return { state: "waiting", reason: "unavailable" };
  if (status.boot !== record.boot || status.elapsed < record.typed)
    return { state: "waiting", reason: "restart" };
  return status.elapsed - record.typed >= PASSPHRASE_EVERY_MS
    ? { state: "waiting", reason: "expired" }
    : { state: "ready" };
};

/** The account's ciphertexts with this token, or why there are none */
const storedWith = async (
  call: Call,
  token: string,
): Promise<Stored | "signed-out" | "unreachable" | "failed"> => {
  const { status, json } = await call("GET", "/api/account/keys", undefined, token);
  if (status === 0) return "unreachable";
  if (status === 401) return "signed-out";
  const parsed = StoredWire.safeParse(json);
  return parsed.success ? parsed.data : "failed";
};

/** The record of the account this device knows, what it is worth, and every way it ends */
const createRecord = ({ native }: BiometricPlatform, { storage, device }: BiometricParts) => {
  const own = () => {
    const record = readBiometric(storage);
    return record && record.accountId === device()?.accountId ? record : undefined;
  };
  const unjudged = (record: BiometricRecord | undefined): BiometricState =>
    record && "box" in record ? { state: "unchecked" } : judge(record, undefined);
  const [state, setState] = createSignal<BiometricState>(unjudged(own()));
  const write = (record: BiometricRecord | undefined) => {
    const kept = writeBiometric(storage, record);
    setState(unjudged(record));
    return kept;
  };
  /** Off: the box goes at once, the key after it; with a reason the lock screen says why */
  const end = async (reason?: OffReason) => {
    const record = readBiometric(storage);
    if (!record || (reason && "off" in record)) return;
    const { accountId } = record;
    write(reason && { accountId, off: reason });
    await native.drop(accountId);
  };
  /** Applies the rules: a box that is over goes now, not only when someone wants to open it */
  const refresh = async (): Promise<BiometricState> => {
    const record = own();
    const status = record && (await native.status(record.accountId));
    // Signed out, turned off or sealed anew while the plugin was asked: judge what is there now
    if (!same(record, own())) return refresh();
    const next = judge(record, status);
    if (record && next.state === "off" && next.reason) await end(next.reason);
    // The key stays until the passphrase, as the witness of a finger enrolled in between
    else if (record && next.state === "waiting" && next.reason !== "unavailable")
      write({ accountId: record.accountId, wait: next.reason });
    setState(next);
    return next;
  };
  return { own, state, write, end, refresh };
};

type Records = ReturnType<typeof createRecord>;

/** Seals the open account into a new box; `wrapped` is AK as the passphrase opens it now */
const sealer =
  ({ native, deviceId }: BiometricPlatform, parts: BiometricParts, records: Records) =>
  async (opened: Opened, wrapped: Uint8Array, status: NativeStatus): Promise<Outcome> => {
    if (overwritten(opened.accountKey)) return fail("locked");
    const accountId = encodeBytes(opened.accountId);
    const { boot, elapsed: typed } = status;
    const aad = biometricAad({ accountId: opened.accountId, deviceId, boot, typed });
    const plain = biometricPlain(opened.accountKey, opened.token, wrapped);
    const before = readBiometric(parts.storage);
    const sealed = await native.seal(accountId, aad, plain, {
      title: m.biometric_prompt_confirm(),
      cancel: m.biometric_prompt_cancel(),
    });
    plain.fill(0);
    // Signed out or turned off meanwhile: the key just made goes too
    if (parts.device()?.accountId !== accountId || !same(before, readBiometric(parts.storage))) {
      await native.drop(accountId);
      return fail("locked");
    }
    if (!sealed.ok) return fail(sealed.error === "invalidated" ? "failed" : sealed.error);
    if (overwritten(opened.accountKey)) return fail("locked");
    const box = biometricBox(sealed.value);
    return records.write({ accountId, box, boot, typed }) ? DONE : fail("failed");
  };

/** Opens the box with the finger and the account with what is in it */
const unlocker = (
  platform: BiometricPlatform,
  parts: BiometricParts,
  records: Records,
  openedOffline: Offline,
) => {
  /** Ends the box this was about, not one sealed after the passphrase meanwhile */
  const over = async (record: Boxed, reason: OffReason) => {
    if (same(record, records.own())) await records.end(reason);
    return fail("passphrase-needed");
  };
  const openBox = async (record: Boxed) => {
    const sealed = sealedOfBox(record.box);
    const accountId = bytes(16).safeParse(record.accountId);
    if (!sealed.ok || !accountId.success) return fail("failed");
    const place = { ...record, accountId: accountId.data, deviceId: platform.deviceId };
    const plain = await platform.native.open(record.accountId, biometricAad(place), sealed.value, {
      title: m.biometric_prompt_unlock(),
      cancel: m.biometric_prompt_cancel(),
    });
    if (!plain.ok)
      return plain.error === "invalidated" ? over(record, "biometrics-changed") : fail(plain.error);
    const content = readBiometricPlain(plain.value);
    plain.value.fill(0);
    return content.ok ? { ok: true as const, value: content.value } : fail("failed");
  };
  const openAccount = async (
    record: Boxed,
    { accountKey, token, passphraseBox }: BiometricContent,
  ): Promise<Outcome> => {
    const { accountId } = record;
    const served = await storedWith(platform.call, token);
    if (served === "signed-out") return over(record, "signed-out");
    if (served === "failed") return fail("failed");
    const stored = served === "unreachable" ? await parts.copy?.keys(accountId) : served;
    if (!stored) return fail("unreachable");
    if (encodeBytes(stored.accountId) !== accountId) return fail("failed");
    if (retiredBoxId(stored.unlock.passphrase) !== passphraseBox)
      return over(record, "passphrase-changed");
    const unlocked = unlockWithAccountKey(accountKey, stored);
    if (!unlocked.ok) return fail("failed");
    const merged = await withKeptState(parts.copy, stored.accountId, unlocked.value);
    // The state this device kept saw the served box replaced: the server plays it back (E-07)
    if (playedBack(merged.state, stored)) return over(record, "passphrase-changed");
    if (parts.opened()) return fail("locked");
    // The box ended meanwhile, as after a renewal (P-12): what it opened are the old keys
    if (!same(record, records.own())) return fail("passphrase-needed");
    // Without the server there is no token yet, as after the passphrase: the app counts as offline
    const online = stored === served;
    const opened = { ...merged, accountId: stored.accountId, token: online ? token : "" };
    if (!online) openedOffline.set(accountKey, { token, passphraseBox });
    parts.open(opened);
    if (online) void keepAccount(parts.copy, stored, opened);
    return DONE;
  };
  return async (): Promise<Outcome> => {
    const { state } = await records.refresh();
    const record = records.own();
    if (state !== "ready" || !record || !("box" in record)) return fail("passphrase-needed");
    const content = await openBox(record);
    if (!content.ok) return content;
    const result = await openAccount(record, content.value);
    // AK is the open account's now, or it is overwritten
    if (!result.ok) content.value.accountKey.fill(0);
    return result;
  };
};

/**
 * The account the finger opened from the offline copy, once the server answers again: its session
 * goes on and its account state is merged in, as after the passphrase (reconnectWith, session.ts).
 * A session or passphrase that ended elsewhere locks it, and key and box go. Undefined for an
 * account that was opened another way
 */
const reconnecter =
  (platform: BiometricPlatform, parts: BiometricParts, records: Records, openedOffline: Offline) =>
  (): Promise<boolean> | undefined => {
    const current = parts.opened();
    const held = current && openedOffline.get(current.accountKey);
    if (!held) return undefined;
    const over = async (reason: OffReason) => {
      const ended = records.end(reason);
      parts.lock();
      await ended;
      return false;
    };
    const run = async () => {
      const stored = await storedWith(platform.call, held.token);
      // Locked or opened anew meanwhile: that account and its box are not these any more
      if (parts.opened() !== current) return false;
      if (stored === "signed-out") return over("signed-out");
      if (typeof stored === "string") return false;
      if (encodeBytes(stored.accountId) !== encodeBytes(current.accountId)) return false;
      const state = withServedState(current, stored);
      if (
        retiredBoxId(stored.unlock.passphrase) !== held.passphraseBox ||
        playedBack(state, stored)
      )
        return over("passphrase-changed");
      const next = { ...current, token: held.token, state };
      openedOffline.delete(current.accountKey);
      parts.setOpened(next);
      await keepAccount(parts.copy, stored, next);
      return true;
    };
    return run();
  };

/** Turning on in the open account, after the passphrase was typed and checked */
const turnerOn =
  (
    platform: BiometricPlatform,
    parts: BiometricParts,
    records: Records,
    seal: ReturnType<typeof sealer>,
  ) =>
  async (passphrase: string): Promise<Outcome> => {
    const opened = parts.opened();
    const device = parts.device();
    // Only the account this device unlocks, not a further company's on screen (P-27)
    if (!opened || !device || encodeBytes(opened.accountId) !== device.accountId)
      return fail("locked");
    const status = await platform.native.status(device.accountId);
    if (status?.usable !== "ready") return fail("unavailable");
    const stored = opened.token ? await storedWith(platform.call, opened.token) : "unreachable";
    if (typeof stored === "string")
      return fail(stored === "unreachable" ? "unreachable" : "failed");
    const checked = unlockWithPassphrase(stored, passphrase, device.secretKey, parts.derive);
    if (!checked.ok) return fail(checked.error === "wrong-key" ? "wrong-passphrase" : "failed");
    const same = constantTimeEqual(checked.value.accountKey, opened.accountKey);
    checked.value.accountKey.fill(0);
    if (!same) return fail("locked");
    const sealed = await seal(opened, stored.unlock.passphrase, status);
    // Not turned on: no key stays behind
    if (!sealed.ok) await platform.native.drop(device.accountId);
    else await records.refresh();
    return sealed;
  };

export const connectBiometric = (platform: BiometricPlatform) => (parts: BiometricParts) => {
  const records = createRecord(platform, parts);
  const seal = sealer(platform, parts, records);
  const openedOffline: Offline = new WeakMap();
  /**
   * The passphrase was typed: the server ended the session the box holds, so it goes, and a new one
   * follows with the finger. Without the server there is no session to seal yet
   */
  const passphraseTyped = async (opened: Opened, stored: Stored | undefined) => {
    const accountId = encodeBytes(opened.accountId);
    const record = readBiometric(parts.storage);
    if (!record) return;
    // Another account on this device, or a reason the person has now seen
    if (record.accountId !== accountId || "off" in record) return records.end();
    const status = await platform.native.status(accountId);
    // Turned off or signed out while the plugin was asked: it stays off
    const now = readBiometric(parts.storage);
    if (!now || "off" in now || now.accountId !== accountId) return;
    const { state } = judge({ accountId, wait: "unconfirmed" }, status);
    if (state === "off") return records.end("biometrics-changed");
    records.write({ accountId, wait: "unconfirmed" });
    if (!stored || status?.usable !== "ready") return;
    const sealed = await seal(opened, stored.unlock.passphrase, status);
    if (sealed.ok) await records.refresh();
  };
  return {
    state: records.state,
    refresh: records.refresh,
    /** Whether this phone can do it at all, for the settings */
    usable: async () => {
      const device = parts.device();
      return device && (await platform.native.status(device.accountId))?.usable;
    },
    turnOn: turnerOn(platform, parts, records, seal),
    turnOff: () => records.end(),
    /** The app turns it off: passphrase replaced, keys renewed; without a reason: signed out */
    end: records.end,
    unlock: unlocker(platform, parts, records, openedOffline),
    reconnect: reconnecter(platform, parts, records, openedOffline),
    passphraseTyped,
  };
};

export type BiometricUnlock = ReturnType<ReturnType<typeof connectBiometric>>;
