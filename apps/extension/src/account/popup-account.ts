/**
 * The account in the extension's popup (K-402): connect a server and an account, unlock with the
 * passphrase exactly as the web app does (signInAndUnlock, packages/client), lock by hand or by the
 * lock alarm. The popup is closed and opened all the time, so what is open lives in
 * chrome.storage.session, never on the disk: AK and the session token (cleared on lock). The device
 * (server, account ID, Secret Key) stays until the user picks another account, also over a restart
 * of the browser (device-store.ts, #269). Each time the popup opens, AK opens the key block and the
 * account state anew from the server's ciphertexts, with the account state this device kept merged
 * in (unlocked-store.ts), a ciphertext on the disk (disk-state.ts).
 */
import type { Api } from "@kennwort/client/session/api.ts";
import { closeAccount } from "@kennwort/client/session/closing.ts";
import { type Opened, stateUpdater } from "@kennwort/client/session/open-account.ts";
import { type ServerError, serverOrigin } from "@kennwort/client/session/server-url.ts";
import { type SessionError, signInAndUnlock } from "@kennwort/client/session/unlock.ts";
import { bytes, type Derive } from "@kennwort/core";
import { parseSecretKey, randomBytes } from "@kennwort/crypto";
import { createSignal } from "solid-js";
import type { AlarmsApi } from "./auto-lock.ts";
import { createLockTimer, MINUTE } from "./lock-timer.ts";
import { type DeviceRecord, sameAccount } from "./records.ts";
import { type Areas, createUnlockedStore, type NotKept } from "./unlocked-store.ts";

export type PopupError = SessionError | ServerError | NotKept | "invalid-account" | "not-forgotten";
export type PopupOutcome = { ok: true } | { ok: false; error: PopupError };
export type Phase = "starting" | "connect" | "locked" | "open";

export type PopupAccountDeps = Areas & {
  alarms: AlarmsApi | undefined;
  /** The server's API for this device (server-api.ts: fetch against the device's server only) */
  apiFor: (device: DeviceRecord) => Api;
  now?: () => number;
  random?: (length: number) => Uint8Array;
  /** Argon2id as F-05 fixes it; only tests pass a lighter one */
  derive?: Derive;
  schedule?: (run: () => void, ms: number) => unknown;
  cancel?: (timer: unknown) => void;
  /**
   * false for the inline menu (K-403): it opens what the popup unlocked but never sets or moves the
   * lock time and never locks, so a page that focuses a login field over and over cannot keep the
   * extension unlocked, and a menu that fails to open locks nothing
   */
  movesLock?: boolean;
};

/** What the user types to connect: the server and the account as the recovery kit shows them */
export type ConnectInput = {
  server: string;
  accountId: string;
  secretKey: string;
  passphrase: string;
};

/** The device the user typed, or why it is not one; the known account keeps its device ID */
const deviceOf = (
  input: ConnectInput,
  known: DeviceRecord | undefined,
  random: (length: number) => Uint8Array,
): { ok: true; value: DeviceRecord } | { ok: false; error: PopupError } => {
  const server = serverOrigin(input.server);
  if (!server.ok) return server;
  const accountId = bytes(16).safeParse(input.accountId.trim());
  const secretKey = parseSecretKey(input.secretKey.trim());
  if (!accountId.success || !secretKey.ok) return { ok: false, error: "invalid-account" };
  const typed = {
    server: server.value,
    accountId: accountId.data,
    secretKey: secretKey.value,
    deviceId: random(16),
  };
  const deviceId = known && sameAccount(typed, known) ? known.deviceId : typed.deviceId;
  return { ok: true, value: { ...typed, deviceId } };
};

/**
 * What the popup shows. `now` holds plain mirrors: Solid 2 hands back the old value until the next
 * flush, and lock, touch and the state updates must see what is open right now (as the web app's
 * createLock)
 */
const createShown = (apiFor: PopupAccountDeps["apiFor"]) => {
  const [phase, setPhase] = createSignal<Phase>("starting");
  const [device, setDeviceSignal] = createSignal<DeviceRecord>();
  const [opened, setOpenedSignal] = createSignal<Opened>();
  const now: {
    opened?: Opened | undefined;
    device?: DeviceRecord | undefined;
    api?: Api | undefined;
  } = {};
  return {
    now,
    phase,
    setPhase,
    device,
    setDevice: (value: DeviceRecord | undefined) => {
      now.device = value;
      now.api = value && apiFor(value);
      setDeviceSignal(value);
    },
    opened,
    setOpened: (value: Opened | undefined) => {
      now.opened = value;
      setOpenedSignal(value);
    },
  };
};

/** The time and the timers, the browser's unless a test brings its own */
const clockOf = (deps: PopupAccountDeps) => ({
  now: deps.now ?? Date.now,
  schedule: deps.schedule ?? ((run: () => void, ms: number) => setTimeout(run, ms)),
  cancel: deps.cancel ?? ((handle: unknown) => clearTimeout(handle as number)),
});

export const createPopupAccount = (deps: PopupAccountDeps) => {
  const clock = clockOf(deps);
  const { now } = clock;
  const movesLock = deps.movesLock ?? true;
  const store = createUnlockedStore(deps, deps.alarms);
  const shown = createShown(deps.apiFor);

  /** The keys leave this page's memory; a save under way has a moment left (closing.ts) */
  const letGo = (value: Opened | undefined) => {
    closeAccount(value, clock);
    shown.setOpened(undefined);
  };
  /** Once closed, this page opens nothing more: what still comes from the server is dropped */
  const page: { closed?: true } = {};
  const close = () => {
    page.closed = true;
    letGo(shown.now.opened);
  };
  /** Locks: the keys leave the session area and the memory; the device stays */
  const lock = async () => {
    letGo(shown.now.opened);
    shown.setPhase(shown.now.device ? "locked" : "connect");
    await Promise.all([store.clearKeys(), timer.stop()]);
  };
  const timer = createLockTimer({ alarms: deps.alarms, ...clock }, () => void lock());
  const open = (value: Opened) => {
    if (page.closed) return letGo(value);
    shown.setOpened(value);
    shown.setPhase("open");
    // The lock time the account state remembers from the last valid policy, until it loads
    if (movesLock) timer.start(value.state.policyLock * MINUTE);
  };
  /** The device kept here and, if still unlocked, the open account */
  const restore = async () => {
    const record = await store.readDevice();
    shown.setDevice(record);
    if (!record) return void shown.setPhase("connect");
    const reopened = await store.reopen(record, deps.apiFor(record), now());
    if (reopened) return open(reopened);
    if (movesLock) return lock();
    shown.setPhase("locked");
  };
  /** Another window forgot or changed the account: this one shows what is there now */
  const changed = async (): Promise<PopupOutcome> => {
    await restore();
    return { ok: false, error: "account-changed" };
  };

  /** Signs in and unlocks this device's account with the passphrase (P-02, P-03) */
  const unlockDevice = async (
    record: DeviceRecord,
    passphrase: string,
    known: boolean,
  ): Promise<PopupOutcome> => {
    const { accountId, secretKey } = record;
    const api = deps.apiFor(record);
    const result = await signInAndUnlock(api, accountId, passphrase, secretKey, deps.derive);
    if (!result.ok) return result;
    const { opened: value, stored } = result.value;
    const kept = await store.keep(record, value, stored, now(), known);
    if (typeof kept !== "string") {
      shown.setDevice(record);
      open(kept);
      return { ok: true };
    }
    value.accountKey.fill(0);
    if (kept === "account-changed") return changed();
    await Promise.all([store.clearKeys(), timer.stop()]);
    return { ok: false, error: kept };
  };

  return {
    phase: shown.phase,
    device: shown.device,
    opened: shown.opened,
    /** The server's API of the connected device */
    api: () => shown.now.api,
    lock,
    /** Locked, or another account opened, in another window: this page lets go of what it had */
    close,
    /** Any use pushes the automatic lock back */
    touch: () => movesLock && shown.now.opened && timer.touch(),
    /** When the popup opens */
    restore,
    connect: async (input: ConnectInput): Promise<PopupOutcome> => {
      const record = deviceOf(input, shown.now.device, deps.random ?? randomBytes);
      return record.ok ? unlockDevice(record.value, input.passphrase, false) : record;
    },
    /**
     * The account as it is kept now: another window may have entered a new Secret Key. If it
     * connected another account, the passphrase typed for the one shown here goes nowhere
     */
    unlock: async (passphrase: string): Promise<PopupOutcome> => {
      const record = await store.readDevice();
      return record && sameAccount(record, shown.now.device)
        ? unlockDevice(record, passphrase, true)
        : changed();
    },
    /** Another account: locked, and the device and the account state it kept forgotten */
    forget: async (): Promise<PopupOutcome> => {
      await lock();
      if (!(await store.forget())) return { ok: false, error: "not-forgotten" };
      shown.setDevice(undefined);
      shown.setPhase("connect");
      return { ok: true };
    },
    /** The company policy's lock time (K-304); it counts from now on */
    setLockAfter: (ms: number) => movesLock && shown.now.opened && timer.start(ms),
    lockMinutes: timer.minutes,
    // What it writes is kept for the next popup, which merges it into what the server serves
    updateState: stateUpdater(() => shown.now.opened, shown.setOpened, {
      keepState: async (_accountId, merged) =>
        shown.now.device && store.keepState(shown.now.device, merged),
    }),
  };
};

export type PopupAccount = ReturnType<typeof createPopupAccount>;
