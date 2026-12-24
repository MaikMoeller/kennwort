/**
 * The device's account (server, account ID, Secret Key, device ID) in two places: the session area,
 * which every page of the extension reads as long as the browser runs, and the disk (device-disk.ts),
 * from which it comes back after a restart (#269). Where the browser gives no database, or the page
 * sits in a private window with one of its own, the session area alone holds it, as before #269.
 */
import type { DiskArea } from "../disk-state.ts";
import { createSessionKeys, DEVICE_ITEM, type SessionArea } from "../session-keys.ts";
import { type DeviceRecord, deviceFromKeys, deviceToKeys } from "./records.ts";

export const createDeviceStore = (area: SessionArea | undefined, disk: DiskArea | undefined) => {
  const session = createSessionKeys(area, DEVICE_ITEM);
  const remembered = createSessionKeys(disk, DEVICE_ITEM);
  const readFrom = async (store: typeof session) => {
    const read = await store.read();
    return read.ok && read.value ? deviceFromKeys(read.value) : undefined;
  };
  return {
    read: async () => (await readFrom(session)) ?? (await readFrom(remembered)),
    /** In both places; without the disk the extension works on, until the browser closes */
    store: async (record: DeviceRecord) => {
      const keys = deviceToKeys(record);
      // An account the disk still has from before must not come back in place of this one
      if (!(await remembered.store(keys)).ok) await remembered.clear();
      return session.store(keys);
    },
    /** False when the account is still in one of the places */
    clear: async () => {
      const cleared = await Promise.all([session.clear(), remembered.clear()]);
      return cleared.every((result) => result.ok || result.error === "unavailable");
    },
  };
};
