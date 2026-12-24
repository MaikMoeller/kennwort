/**
 * The open account in chrome.storage.session (session-keys.ts, records.ts): kept after an unlock,
 * read back when the popup opens again. Keys go only into an area closed to content scripts, and
 * only with the lock alarm set, so they never outlive the lock time. The account state this device
 * saw or wrote is kept as well, sealed under AK and on the disk (disk-state.ts), so it is still
 * there after a lock and after the browser was closed, and merged into whatever the server serves:
 * a server that plays back an older one cannot throw the device back (E-07, E-13; review of K-402,
 * #189).
 */
import type { Api } from "@kennwort/client/session/api.ts";
import { keptExclusively, withKeptState } from "@kennwort/client/session/kept-state.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import type { KeptState } from "@kennwort/client/session/state-sync.ts";
import { playedBack } from "@kennwort/client/session/unlock.ts";
import { type Stored, unlockWithAccountKey } from "@kennwort/core";
import { type DiskArea, STATE_ITEM } from "../disk-state.ts";
import {
  clearUnlocked,
  createSessionKeys,
  DEVICE_ITEM,
  restrictToTrustedContexts,
  type SessionArea,
} from "../session-keys.ts";
import { type AlarmsApi, lockStillAhead, scheduleLock } from "./auto-lock.ts";
import { MINUTE } from "./lock-timer.ts";
import {
  type DeviceRecord,
  deviceFromKeys,
  deviceToKeys,
  keptFromKeys,
  keptToKeys,
  unlockedFromKeys,
  unlockedToKeys,
} from "./records.ts";

export const createUnlockedStore = (
  area: SessionArea | undefined,
  alarms: AlarmsApi | undefined,
  disk: DiskArea | undefined,
) => {
  const keys = createSessionKeys(area);
  const device = createSessionKeys(area, DEVICE_ITEM);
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
  const keepState = async (merged: (known: KeptState | undefined) => KeptState | undefined) =>
    (await keepMerged((known) => ({ kept: merged(known), value: undefined }))).ok;

  /**
   * The served state with the kept one merged in, kept again under the higher counter; a kept
   * state of another account or a damaged one does not open and is replaced (packages/client)
   */
  const withKept = async (opened: Opened, served: Stored): Promise<Opened> => {
    // Closed to content scripts where the browser can do that for this area: Chrome and Edge from
    // 140, Safari from 27.2, not Firefox (MDN browser-compat-data, StorageArea.setAccessLevel;
    // docs/sicherheitsdesign.md, "Per browser"); it is a ciphertext either way
    await restrictToTrustedContexts(disk);
    const { value } = await keepMerged((known) => {
      const { state: merged, kept } = withKeptState(opened, known, served.stateCounter);
      return { kept, value: merged };
    });
    return { ...opened, state: value };
  };

  return {
    /**
     * Device and keys after an unlock, and the open account with the kept state merged in;
     * undefined when they could not be kept safely, "rolled-back" when the box of AK it was opened
     * from is one the merged state saw replaced by a new passphrase (issue #185): nothing is kept
     */
    keep: async (
      record: DeviceRecord,
      opened: Opened,
      served: Stored,
      now: number,
    ): Promise<Opened | "rolled-back" | undefined> => {
      if (!(await restrictToTrustedContexts(area)).ok) return undefined;
      const value = await withKept(opened, served);
      if (playedBack(value.state, served)) return "rolled-back";
      // Set before the keys go in: without it the next popup would refuse them
      await scheduleLock(alarms, value.state.policyLock * MINUTE, now);
      const unlocked = { accountKey: value.accountKey, token: value.token };
      const stored = await Promise.all([
        device.store(deviceToKeys(record)),
        keys.store(unlockedToKeys(unlocked)),
      ]);
      return stored.every((result) => result.ok) ? value : undefined;
    },
    /** The account state as just written (state-sync.ts), for the next popup */
    keepState,
    readDevice: async () => {
      const read = await device.read();
      return read.ok && read.value ? deviceFromKeys(read.value) : undefined;
    },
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
      return withKept(opened, stored);
    },
    /** Locks: the keys and the alert list made from the open account (K-405) */
    clearKeys: () => clearUnlocked(area),
    /** Another account: the device and the state it kept go */
    clearDevice: async () => {
      await state.clear();
      return device.clear();
    },
  };
};
