/**
 * Moving entries to another vault, and several to the trash or back at once (issue 176, P-09). A move
 * seals the entry anew under the target vault's key, as a new entry with a new ID there, with all
 * its content: fields, earlier passwords, tags, favorite, change marks, a passkey's key. Only once
 * the target took it does a tombstone end it in the vault it came from. An entry's ID does not come
 * back after its tombstone, so a move never reuses one: an entry may move back later. An entry with
 * attached files goes on its own, after its files (move-files.ts).
 */
import {
  attachmentIds,
  bytes,
  type Device,
  encodeBytes,
  idKey,
  leaving,
  moveIn,
  type Pulled,
  pastExposures,
  purgeVersion,
  restore,
  trash,
} from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import { queuedAsBefore } from "./entry-import.ts";
import type { SaveError, SyncEntries, VaultState } from "./entry-store.ts";
import { isTrashed, withoutTombstones } from "./entry-trash.ts";
import type { Arrival, FileCarrier, FileMoveError, LeftCopy, MovingEntry } from "./move-files.ts";

/** again: writes what may be the last of the entry once more, and says how that went */
type FilesLeft = {
  id: string;
  error: FileMoveError;
  copy?: LeftCopy;
  again?: () => Promise<Moved>;
};
/**
 * moved: in the target now, from the old ID to the new. notMoved: not taken by the target, still
 * only where it was. notDeleted: moved, but the old vault did not take the tombstone, so the entry
 * is in both; nothing waits on the device to delete it later, the person was told. gone: moved,
 * and the old entry was gone already: moved or deleted for good by someone else, on another device,
 * or by this one when an earlier answer was lost. The copy stays, it may be the only one left.
 * withoutFiles: those of gone whose files could not all be taken along any more. filesLeft: why an entry
 * of notMoved could not take its files along, and what of it may still lie in the target
 */
export type Moved = {
  moved: { from: string; to: string }[];
  notMoved: string[];
  notDeleted: string[];
  gone: string[];
  withoutFiles?: string[];
  filesLeft?: FilesLeft[];
};
type Synced = Extract<Awaited<ReturnType<SyncEntries>>, { ok: true }>["value"];
type Saved<T> = { ok: true; value: T } | { ok: false; error: SaveError };

/** The IDs that are IDs, once each */
const parsed = (entryIdTexts: readonly string[]) =>
  [...new Set(entryIdTexts)].flatMap((text) => {
    const id = bytes(16).safeParse(text);
    return id.success ? [id.data] : [];
  });

const withoutQueued = (state: VaultState, entryIds: readonly Uint8Array[]): VaultState => {
  const ids = new Set(entryIds.map(idKey));
  const queue = state.device.queue.filter((op) => !ids.has(idKey(op.entryId)));
  return { ...state, device: { ...state.device, queue } };
};

type StoreAccess = {
  syncEntries: SyncEntries;
  current: (vaultIdText: string) => VaultState | undefined;
  update: (vaultIdText: string, change: (state: VaultState) => VaultState) => void;
  pullNow: (state: VaultState) => Promise<Pulled | undefined>;
};

/**
 * Writes `change` for these entries in one sync. What the server did not take, or all of them when
 * it did not answer, leaves the queue as it was before: the person hears it was not done and may
 * leave it at that, so no later write of the vault sends it (as entry-trash.ts does for one entry)
 */
const writeNow = async (
  { syncEntries, current, update }: StoreAccess,
  vaultIdText: string,
  entryIds: readonly Uint8Array[],
  change: (device: Device) => Device,
): Promise<Saved<Synced>> => {
  const before = current(vaultIdText)?.device.queue ?? [];
  const synced = await syncEntries(vaultIdText, entryIds, change);
  const unsaved = synced.ok ? synced.value.unsaved : entryIds;
  update(vaultIdText, (state) => queuedAsBefore(state, before, unsaved));
  return synced;
};

/** The entry as it leaves now, with the version its tombstone may end; nothing for one that is gone */
const leavingNow = (state: VaultState, entryId: Uint8Array): MovingEntry | undefined => {
  const content = leaving(state.device, entryId, pastExposures(state.vault.entries));
  const version = state.device.known.get(idKey(entryId))?.version;
  if (!content || version === undefined) return undefined;
  const queued = queuedFor(state, entryId);
  return { entryId, to: randomBytes(16), content, version, queued };
};
const queuedFor = (state: VaultState | undefined, entryId: Uint8Array) =>
  state?.device.queue.find((op) => idKey(op.entryId) === idKey(entryId));

/** How the entry in the old vault ended; gone: under a tombstone found there, not written now */
type Ending = "ended" | "kept" | "gone";

const isGone = (device: Device | undefined, entryId: Uint8Array) =>
  device?.known.get(idKey(entryId))?.gone === true;

/**
 * Tombstones in the old vault, each for the very version that moved: what someone wrote to an entry
 * since stays there, and so does a change that waits here. Says how each ended. Whose tombstone one
 * is that was there already cannot be told for sure: this account's devices sign alike, a rotation
 * signs anew, and an answer lost before a restart is forgotten. So the copy is never taken back.
 */
const endOld = async (deps: StoreAccess, fromIdText: string, moved: readonly MovingEntry[]) => {
  const already = deps.current(fromIdText);
  const due = moved.filter(
    (one) =>
      already?.device.known.get(idKey(one.entryId))?.version === one.version &&
      queuedFor(already, one.entryId) === one.queued,
  );
  const ids = due.map((one) => one.entryId);
  const removed = await writeNow(deps, fromIdText, ids, (device) =>
    due.reduce((d, one) => purgeVersion(d, one.entryId, one.version), device),
  );
  const unsaved = new Set((removed.ok ? removed.value.unsaved : ids).map(idKey));
  const sent = new Set(ids.map(idKey));
  const settled = new Set((removed.ok ? removed.value.settled : []).map(idKey));
  return (entryId: Uint8Array): Ending => {
    const key = idKey(entryId);
    if (isGone(already?.device, entryId)) return "gone";
    if (!removed.ok || unsaved.has(key) || !sent.has(key)) return "kept";
    if (!settled.has(key)) return "ended";
    // Settled and not gone: someone wrote to it meanwhile, so it stays
    return isGone(removed.value.device, entryId) ? "gone" : "kept";
  };
};

/** What came of moving entries with files, for the person */
const reported = (results: readonly { entry: MovingEntry; arrival: Arrival }[]): Moved => {
  const all: Moved = { moved: [], notMoved: [], notDeleted: [], gone: [] };
  for (const { entry, arrival } of results) {
    const id = encodeBytes(entry.entryId);
    if (typeof arrival === "object" && "error" in arrival) {
      const { again, ...left } = arrival;
      const retry = again && (async () => reported([{ entry, arrival: await again() }]));
      all.notMoved.push(id);
      all.filesLeft = [...(all.filesLeft ?? []), { id, ...left, ...(retry && { again: retry }) }];
      continue;
    }
    const to = typeof arrival === "object" ? arrival.gone : entry.to;
    all.moved.push({ from: id, to: encodeBytes(to) });
    if (arrival === "open") all.notDeleted.push(id);
    if (typeof arrival !== "object") continue;
    all.gone.push(id);
    if (!arrival.whole) all.withoutFiles = [...(all.withoutFiles ?? []), id];
  }
  return all;
};

/** Moves entries with files one after the other, each ended in its old vault once it arrived */
const moveHolding = async (
  deps: StoreAccess,
  files: FileCarrier | undefined,
  fromIdText: string,
  toIdText: string,
  holding: readonly MovingEntry[],
) => {
  const end = async (entry: MovingEntry) => {
    const ending = (await endOld(deps, fromIdText, [entry]))(entry.entryId);
    if (ending !== "kept") return ending;
    const known = deps.current(fromIdText)?.device.known.get(idKey(entry.entryId));
    if (!known || known.version === entry.version) return "open";
    // Any checked version above the moved one but a tombstone: ours came too late, never to count
    return known.gone ? "gone" : "changed";
  };
  const arrive = async (entry: MovingEntry): Promise<Arrival> => {
    // Without a way to take the files along the entry stays: its tombstone would delete them
    if (!files) return { error: "not-saved" };
    const loaded = await import("./move-files.ts").catch(() => undefined);
    if (!loaded)
      return isGone(deps.current(fromIdText)?.device, entry.entryId)
        ? { error: "last", again: () => arrive(entry) }
        : { error: "unreachable" };
    return loaded.moveWithFiles({ ...deps, end }, files, fromIdText, toIdText, entry);
  };
  const results: { entry: MovingEntry; arrival: Arrival }[] = [];
  for (const held of holding) {
    // As it is by now: the files of the entries before it may have taken minutes. Gone by now: as it
    // was, since this may be the only device that still knows it
    const from = deps.current(fromIdText);
    const entry = (from && leavingNow(from, held.entryId)) ?? held;
    results.push({ entry, arrival: await arrive(entry) });
  }
  return reported(results);
};

export const entryMove = (deps: StoreAccess) => ({
  /**
   * Moves the entries the vault has among these to another vault this account may edit in; `files`
   * takes attached files along
   */
  moveEntries: async (
    fromIdText: string,
    entryIdTexts: readonly string[],
    toIdText: string,
    files?: FileCarrier,
  ): Promise<Saved<Moved>> => {
    const { syncEntries, current, update } = deps;
    const from = current(fromIdText);
    if (!from || !current(toIdText)) return { ok: false, error: "unreachable" };
    if (fromIdText === toIdText) return { ok: false, error: "not-saved" };
    // Before anything is written to the target: who may not delete here does not move from here
    if (from.vault.role === "read") return { ok: false, error: "read-only" };
    if (from.vault.log.rotationDue) return { ok: false, error: "rotation-due" };
    const found = parsed(entryIdTexts).flatMap((entryId) => leavingNow(from, entryId) ?? []);
    const { holding = [], moving = [] } = Object.groupBy(found, (m) =>
      attachmentIds(m.content).length > 0 ? "holding" : "moving",
    );
    const targets = moving.map((m) => m.to);
    const added = await syncEntries(toIdText, targets, (device) =>
      moving.reduce((d, m) => moveIn(d, m.to, m.content), device),
    );
    // What the target did not take must not arrive there later, with the entry still in the old vault
    const notTaken = added.ok ? added.value.unsaved : targets;
    update(toIdText, (state) => withoutQueued(state, notTaken));
    if (!added.ok) return added;
    const left = new Set(notTaken.map(idKey));
    const arrived = moving.filter((m) => !left.has(idKey(m.to)));
    const ending = await endOld(deps, fromIdText, arrived);
    const endedAs = (as: Ending) =>
      arrived.filter((m) => ending(m.entryId) === as).map((m) => encodeBytes(m.entryId));
    const held = await moveHolding(deps, files, fromIdText, toIdText, holding);
    const notMoved = moving.filter((m) => left.has(idKey(m.to))).map((m) => encodeBytes(m.entryId));
    return {
      ok: true,
      value: {
        ...held,
        moved: [
          ...arrived.map((m) => ({ from: encodeBytes(m.entryId), to: encodeBytes(m.to) })),
          ...held.moved,
        ],
        notMoved: [...notMoved, ...held.notMoved],
        notDeleted: [...endedAs("kept"), ...held.notDeleted],
        gone: [...endedAs("gone"), ...held.gone],
      },
    };
  },

  /** Moves the entries the vault has among these to its trash, in one sync */
  trashEntries: async (
    vaultIdText: string,
    entryIdTexts: readonly string[],
  ): Promise<Saved<{ done: string[]; left: string[] }>> => {
    const now = Math.floor(Date.now() / 1000);
    const state = deps.current(vaultIdText);
    const ids = parsed(entryIdTexts).filter((id) => {
      const known = state?.device.known.get(idKey(id));
      return known !== undefined && !known.gone && known.content.trashedAt === undefined;
    });
    const synced = await writeNow(deps, vaultIdText, ids, (device) =>
      ids.reduce((d, id) => trash(d, id, now), device),
    );
    if (!synced.ok) return synced;
    const left = new Set(synced.value.unsaved.map(idKey));
    return {
      ok: true,
      value: {
        done: ids.filter((id) => !left.has(idKey(id))).map(encodeBytes),
        left: synced.value.unsaved.map(encodeBytes),
      },
    };
  },

  /** Takes these entries of the vault out of its trash, in one sync; left: what stayed or is gone */
  restoreEntries: async (
    vaultIdText: string,
    entryIdTexts: readonly string[],
  ): Promise<Saved<{ done: string[]; left: string[] }>> => {
    const ids = parsed(entryIdTexts);
    const synced = await writeNow(deps, vaultIdText, ids, (device) =>
      ids.reduce((d, id) => restore(d, id), withoutTombstones(device, ids)),
    );
    if (!synced.ok) return synced;
    const unsaved = new Set(synced.value.unsaved.map(idKey));
    const isBack = (id: Uint8Array) => {
      const known = synced.value.device.known.get(idKey(id));
      return known && !known.gone && !isTrashed(known.content) && !unsaved.has(idKey(id));
    };
    const { done = [], left = [] } = Object.groupBy(ids, (id) => (isBack(id) ? "done" : "left"));
    return { ok: true, value: { done: done.map(encodeBytes), left: left.map(encodeBytes) } };
  },
});
