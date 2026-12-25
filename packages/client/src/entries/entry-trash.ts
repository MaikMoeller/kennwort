/**
 * The trash of a vault (issue 176, P-09 in docs/sicherheitsdesign.md): deleting moves an entry
 * there, as its next version; from there it comes back, or is deleted for good with a tombstone.
 * What lay there for TRASH_DAYS, by this device's clock and by the server's, is deleted for good by
 * the next device of someone who may edit; until then it can be brought back.
 */
import {
  bytes,
  type Device,
  type EntryContent,
  idKey,
  type Known,
  purge,
  purgeVersion,
  restore,
  type SyncServer,
  trash,
} from "@kennwort/core";
import { queuedAsBefore } from "./entry-import.ts";
import type { SaveError, SyncChange, SyncEntries, VaultState } from "./entry-store.ts";

/** How long an entry stays in the trash before it is deleted for good */
export const TRASH_DAYS = 30;
const TRASH_SECONDS = TRASH_DAYS * 24 * 60 * 60;

export const isTrashed = (content: EntryContent) => content.trashedAt !== undefined;
/** In the trash for longer than it keeps entries, at this time (Unix seconds) */
export const isExpired = (content: EntryContent, now: number) =>
  content.trashedAt !== undefined && content.trashedAt + TRASH_SECONDS <= now;

type Done = { ok: true; value: string } | { ok: false; error: SaveError };
const seconds = () => Math.floor(Date.now() / 1000);

type Deps = {
  syncChange: SyncChange;
  syncEntries: SyncEntries;
  states: () => readonly VaultState[];
  current: (vaultIdText: string) => VaultState | undefined;
  update: (vaultIdText: string, change: (state: VaultState) => VaultState) => void;
  serverNow: (state: VaultState) => { server: SyncServer } | undefined;
};

/**
 * A tombstone for the entry only while it is still the version found due: whoever took it out of
 * the trash while the server was asked keeps it, also while that change waits to be sent
 */
const purgeDue = (device: Device, { entryId, version }: Known) => {
  const waiting = device.queue.find((op) => idKey(op.entryId) === idKey(entryId));
  return waiting && !waiting.gone ? device : purgeVersion(device, entryId, version);
};

/**
 * The device without tombstones that wait for these entries. One the server did not take must not
 * stay: the next write of the entry, the one that takes it out of the trash too, would send it
 */
export const withoutTombstones = (device: Device, entryIds: readonly Uint8Array[]): Device => {
  const ids = new Set(entryIds.map(idKey));
  const queue = device.queue.filter((op) => !(op.gone && ids.has(idKey(op.entryId))));
  return queue.length === device.queue.length ? device : { ...device, queue };
};

export const entryTrash = ({
  syncChange,
  syncEntries,
  states,
  current,
  update,
  serverNow,
}: Deps) => {
  /**
   * Queues what `change` makes of the entry and syncs it. Not saved when there was nothing to
   * change, or when the entry is gone and was meant to stay (`gone`: it was meant to go). What the
   * server did not take does not stay queued: the person was asked, hears that nothing was changed
   * and may leave it at that, so no later write of the vault sends it, a tombstone least of all
   */
  const write = async (
    vaultIdText: string,
    entryIdText: string,
    change: (device: Device, entryId: Uint8Array) => Device,
    gone: boolean,
  ): Promise<Done> => {
    const entryId = bytes(16).safeParse(entryIdText);
    if (!entryId.success) return { ok: false, error: "unreachable" };
    const queued = { any: false };
    const state = current(vaultIdText);
    const before = state ? withoutTombstones(state.device, [entryId.data]).queue : [];
    const saved = await syncChange(vaultIdText, entryId.data, (device) => {
      const next = change(device, entryId.data);
      queued.any = next !== device;
      return next;
    });
    if (!saved.ok) {
      update(vaultIdText, (state) => queuedAsBefore(state, before, [entryId.data]));
      return saved;
    }
    const isGone = saved.value.known.get(idKey(entryId.data))?.gone === true;
    return queued.any && isGone === gone
      ? { ok: true, value: entryIdText }
      : { ok: false, error: "not-saved" };
  };

  /**
   * Of these entries those the server has had in this version for as long. One wrong clock, of the
   * device that deleted or of this one, then empties no trash (issue #323). The server cannot have
   * anything deleted by what it says here: only entries due by this device's clock are asked about.
   * One that does not say deletes nothing.
   */
  const alsoByServer = async (state: VaultState, due: readonly Known[]) => {
    const ages =
      (await Promise.resolve(serverNow(state)?.server.ages?.()).catch(() => undefined)) ?? [];
    const old = new Map(ages.map((age) => [idKey(age.entryId), age]));
    return due.filter((known) => {
      const age = old.get(idKey(known.entryId));
      return age?.version === known.version && age.seconds >= TRASH_SECONDS;
    });
  };

  return {
    /** Moves the entry to the trash of its vault */
    trashEntry: (vaultIdText: string, entryIdText: string) =>
      write(vaultIdText, entryIdText, (d, id) => trash(d, id, seconds()), false),
    /** Takes the entry out of the trash */
    restoreEntry: (vaultIdText: string, entryIdText: string) =>
      write(vaultIdText, entryIdText, (d, id) => restore(withoutTombstones(d, [id]), id), false),
    /** Deletes the entry for good; another device may have done so already */
    purgeEntry: (vaultIdText: string, entryIdText: string) =>
      write(vaultIdText, entryIdText, purge, true),
    /**
     * Deletes for good what lay in the trash for longer than it keeps entries, in every vault this
     * account may write in now, once the server's clock says so too. What the server does not take
     * is found due again at the next load.
     */
    purgeExpired: async () => {
      const now = seconds();
      for (const state of states()) {
        if (state.vault.role === "read" || state.vault.log.rotationDue) continue;
        const expired = [...state.device.known.values()].filter(
          (known) => !known.gone && isExpired(known.content, now),
        );
        if (expired.length === 0) continue;
        const due = await alsoByServer(state, expired);
        const ids = due.map((known) => known.entryId);
        if (due.length === 0) continue;
        await syncEntries(state.vault.idText, ids, (device) => due.reduce(purgeDue, device));
        update(state.vault.idText, (s) => ({ ...s, device: withoutTombstones(s.device, ids) }));
      }
    },
  };
};
