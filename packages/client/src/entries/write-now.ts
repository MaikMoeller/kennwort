/**
 * Writing entries now or not at all (docs/plan.md, “Readable offline”: no changes offline, and no
 * queue either). Every write of a person goes through here. Its changes go with its own sync only
 * and are never kept on the device, so no other write takes along what was reported as failed. Two
 * writes at once are to the server like those of two devices: the sync merges them.
 */
import { type Device, idKey, type PushRefusal } from "@kennwort/core";
import type { SaveError, Sending, SyncDevice, VaultState } from "./entry-store.ts";

/**
 * Writes a change to several entries in one sync; gives the device, the entries the server did not
 * take, those whose change ended without a write of this device and the limit of the server that
 * kept one of them out, if any (#181). One entry goes out after the other, or `most` at once
 */
export type WriteNow = (
  vaultIdText: string,
  entryIds: readonly Uint8Array[],
  change: (device: Device) => Device,
  sending?: Sending,
  most?: number,
) => Promise<
  | {
      ok: true;
      value: {
        device: Device;
        unsaved: Uint8Array[];
        settled: readonly Uint8Array[];
        limit?: PushRefusal;
      };
    }
  | { ok: false; error: SaveError }
>;
/** The same for one entry; gives the device as the sync left it */
export type WriteEntry = (
  vaultIdText: string,
  entryId: Uint8Array,
  change: (device: Device) => Device,
  sending?: Sending,
) => Promise<{ ok: true; value: Device } | { ok: false; error: SaveError }>;

/** Refused in a vault nobody may write in now */
export const writesNow = (deps: {
  current: (vaultIdText: string) => VaultState | undefined;
  /** Whether the vaults were loaded, so their records can be checked */
  ready: () => boolean;
  syncDevice: SyncDevice;
}) => {
  const writeNow: WriteNow = async (vaultIdText, entryIds, change, sending, most) => {
    const state = deps.current(vaultIdText);
    if (!state || !deps.ready()) return { ok: false, error: "unreachable" };
    if (state.vault.role === "read") return { ok: false, error: "read-only" };
    // Whoever left still holds the current key until a manager rotates it
    if (state.vault.log.rotationDue) return { ok: false, error: "rotation-due" };
    const synced = await deps.syncDevice(state, change, sending, most);
    if (typeof synced === "string") return { ok: false, error: synced };
    const { device, limit, settled = [] } = synced;
    const refused = new Set(device.queue.map((op) => idKey(op.entryId)));
    const unsaved = entryIds.filter((id) => refused.has(idKey(id)));
    return { ok: true, value: { device, unsaved, settled, ...(limit ? { limit } : {}) } };
  };

  const writeEntry: WriteEntry = async (vaultIdText, entryId, change, sending) => {
    const done = await writeNow(vaultIdText, [entryId], change, sending);
    if (!done.ok) return done;
    const { device, unsaved, limit } = done.value;
    return unsaved.length > 0
      ? { ok: false, error: limit ?? "not-saved" }
      : { ok: true, value: device };
  };
  return { writeNow, writeEntry };
};
