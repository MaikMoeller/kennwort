/**
 * The open account in chrome.storage.session (session-keys.ts, records.ts): kept after an unlock,
 * read back when the popup opens again. Keys go only into an area closed to content scripts, and
 * only with the lock alarm set, so they never outlive the lock time. The account state this device
 * saw or wrote is kept as well, sealed under AK and on the disk (disk-state.ts), so it is still
 * there after a lock and after the browser was closed, and merged into whatever the server serves:
 * a server that plays back an older one cannot throw the device back (E-07, E-13; review of K-402,
 * #189). The device itself stays over a restart as well (device-store.ts, #269).
 */
import type { Api } from "@kennwort/client/session/api.ts";
import {
  exclusively,
  keptExclusively,
  withKeptState,
} from "@kennwort/client/session/kept-state.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import type { KeptState } from "@kennwort/client/session/state-sync.ts";
import { playedBack } from "@kennwort/client/session/unlock.ts";
import { type Stored, unlockWithAccountKey } from "@kennwort/core";
import { type DiskArea, STATE_ITEM } from "../disk-state.ts";
import {
  clearUnlocked,
  createSessionKeys,
  restrictToTrustedContexts,
  type SessionArea,
} from "../session-keys.ts";
import { type AlarmsApi, lockStillAhead, scheduleLock } from "./auto-lock.ts";
import { createDeviceStore } from "./device-store.ts";
import { MINUTE } from "./lock-timer.ts";
import {
  type DeviceRecord,
  keptFromKeys,
  keptToKeys,
  sameDevice,
  unlockedFromKeys,
  unlockedToKeys,
} from "./records.ts";

/** The kept account state on the disk, read, merged and written by one page at a time */
const createKeptState = (disk: DiskArea | undefined) => {
  const state = createSessionKeys(disk, STATE_ITEM);
  const readKept = async () => {
    const read = await state.read();
    return read.ok && read.value ? keptFromKeys(read.value) : undefined;
  };
  /**
   * Keeps what `merged` makes of the kept state, one page at a time: the popup, the inline menu and
   * the bar each keep, and none may write over what another kept meanwhile
   */
  const keepMerged = <T>(
    merge: (known: KeptState | undefined) => { kept: KeptState | undefined; value: T },
  ) =>
    keptExclusively(async () => {
      const { kept, value } = merge(await readKept());
      // Nothing to keep: the account was locked meanwhile (packages/client, kept-state.ts)
      return { ok: !kept || (await state.store(keptToKeys(kept))).ok, value };
    });
  return {
    clear: state.clear,
    keepState: async (merged: (known: KeptState | undefined) => KeptState | undefined) =>
      (await keepMerged((known) => ({ kept: merged(known), value: undefined }))).ok,
    /**
     * The served state with the kept one merged in, kept again under the higher counter; a kept
     * state of another account or a damaged one does not open and is replaced (packages/client)
     */
    withKept: async (opened: Opened, served: Stored): Promise<Opened> => {
      // Closed to content scripts where the browser can do that for this area: Chrome and Edge from
      // 140, Safari from 27.2, not Firefox (MDN browser-compat-data, StorageArea.setAccessLevel;
      // docs/sicherheitsdesign.md, "Per browser"); it is a ciphertext either way
      await restrictToTrustedContexts(disk);
      const { value } = await keepMerged((known) => {
        const { state: merged, kept } = withKeptState(opened, known, served.stateCounter);
        return { kept, value: merged };
      });
      return { ...opened, state: value };
    },
  };
};

/** Where the extension keeps what: the session area, and the two places on the disk */
export type Areas = {
  area: SessionArea | undefined;
  /** For the sealed account state (disk-state.ts) */
  disk: DiskArea | undefined;
  /** For the device's account (device-disk.ts) */
  deviceDisk: DiskArea | undefined;
};

/**
 * Why an unlock is not kept: "rolled-back" when the box of AK it was opened from is one the merged
 * state saw replaced by a new passphrase (issue #185); "account-changed" when another window forgot
 * the account or connected another one meanwhile, whose keys stay as they are; "storage-failed"
 * when the keys could not be kept safely
 */
export type NotKept = "rolled-back" | "account-changed" | "storage-failed";

export const createUnlockedStore = (
  { area, disk, deviceDisk }: Areas,
  alarms: AlarmsApi | undefined,
) => {
  const keys = createSessionKeys(area);
  const device = createDeviceStore(area, deviceDisk);
  const kept = createKeptState(disk);
  // Connecting, unlocking and forgetting, one page at a time: an unlock that is still on its way
  // must not bring back an account another window forgot
  const alone = <T>(run: () => Promise<T>) => exclusively("kennwort-device", run);
  /** Runs only while this account is the one kept: a page still open writes nothing after "forget" */
  const whileKept = <T>(record: DeviceRecord, run: () => Promise<T>) =>
    alone(async () => (sameDevice(record, await device.read()) ? run() : undefined));

  return {
    /**
     * Device and keys after an unlock, and the open account with the kept state merged in, or why
     * nothing was kept. `known`: the passphrase unlocked the device kept here, instead of one the
     * user just typed in
     */
    keep: (record: DeviceRecord, opened: Opened, served: Stored, now: number, known: boolean) =>
      alone(async (): Promise<Opened | NotKept> => {
        if (!(await restrictToTrustedContexts(area)).ok) return "storage-failed";
        if (known && !sameDevice(record, await device.read())) return "account-changed";
        const value = await kept.withKept(opened, served);
        if (playedBack(value.state, served)) return "rolled-back";
        // Set before the keys go in: without it the next popup would refuse them
        await scheduleLock(alarms, value.state.policyLock * MINUTE, now);
        const unlocked = { accountKey: value.accountKey, token: value.token };
        const stored = await Promise.all([
          device.store(record),
          keys.store(unlockedToKeys(unlocked)),
        ]);
        return stored.every((result) => result.ok) ? value : "storage-failed";
      }),
    /** The account state as just written (state-sync.ts), for the next popup */
    keepState: (
      record: DeviceRecord,
      merged: (known: KeptState | undefined) => KeptState | undefined,
    ) => whileKept(record, () => kept.keepState(merged)),
    readDevice: device.read,
    /** The account of an earlier popup, while the lock alarm has not rung and the server knows it */
    reopen: async (record: DeviceRecord, api: Api, now: number): Promise<Opened | undefined> => {
      const read = await keys.read();
      const unlocked = read.ok && read.value ? unlockedFromKeys(read.value) : undefined;
      if (!unlocked || !(await lockStillAhead(alarms, now))) return undefined;
      const stored = await api.keys(unlocked.token);
      if (!stored) return undefined;
      const opening = unlockWithAccountKey(unlocked.accountKey, stored);
      if (!opening.ok) return undefined;
      const opened = { ...opening.value, accountId: record.accountId, token: unlocked.token };
      return whileKept(record, () => kept.withKept(opened, stored));
    },
    /** Locks: the keys and the alert list made from the open account (K-405) */
    clearKeys: () => clearUnlocked(area),
    /** Another account: keys, kept state and device go; false when the device is still there */
    forget: () =>
      alone(async () => {
        await clearUnlocked(area);
        await kept.clear();
        return device.clear();
      }),
  };
};
