/**
 * The history of one entry (issue #194, P-09, P-21): the server keeps every version, and this device
 * shows those it can open. Each version goes through the checks a sync makes of a record (vault,
 * epoch, certificate, signature, role, the ciphertext bound to vault, entry and version), and one
 * that fails them is left out, never shown. A version of an epoch whose key this device lacks is
 * only counted, so the app can say so. The time is the server's word: nothing signs it.
 *
 * Restoring writes the old content as the entry's next version, through the same write as any
 * change. Nothing is overwritten: the versions before stay on the server, and so does the history
 * of earlier passwords, to which the values the restore replaces are added.
 */
import {
  bytes,
  type Device,
  type EntryContent,
  type Exposure,
  edit,
  idKey,
  isAttachment,
  markForChange,
  marksOf,
  recordOpener,
  type StoredVersion,
  type SyncContext,
  type SyncServer,
  secretFieldIds,
  TimeWire,
  withMarks,
} from "@kennwort/core";
import { historyAfter } from "./entry-history.ts";
import type { SaveError, VaultState } from "./entry-store.ts";
import type { WriteEntry } from "./write-now.ts";

/** A version this device opened; `storedAt` is the server's time in Unix milliseconds, if it gave one */
export type OpenVersion = {
  version: number;
  /** The epoch whose key the version was sealed under: who left could read it if they held that key */
  epoch: number;
  author: Uint8Array;
  /** Names the signed record shown, so a restore can tell it from another record of the same number */
  seal: string;
  storedAt: number | undefined;
  content: EntryContent;
};
/** The versions the device can open, newest first, and how many it cannot for want of an old key */
export type EntryVersions = { versions: OpenVersion[]; withoutKey: number };

/** The server's time as the wire allows it (a whole number a `Date` can show); any other is not shown */
const timeOf = (storedAt: number | undefined) => {
  const time = TimeWire.safeParse(storedAt);
  return time.success ? time.data : undefined;
};

/**
 * The versions of one entry that open under this context. The ID of the entry and the vault are
 * checked here as well: a server that answers with another entry's records gets none of them shown.
 */
export const openVersions = (
  ctx: SyncContext,
  entryId: Uint8Array,
  stored: readonly StoredVersion[],
): EntryVersions => {
  const open = recordOpener(ctx.log, ctx.trust);
  const rings = [ctx.ring, ...(ctx.older ?? [])];
  const versions = new Map<number, OpenVersion>();
  const keyless = new Set<number>();
  for (const { record, storedAt } of stored) {
    const here =
      idKey(record.entryId) === idKey(entryId) && idKey(record.vaultId) === idKey(ctx.ring.vaultId);
    if (!here || versions.has(record.version)) continue;
    const ring = rings.find((r) => r.epoch === record.epoch);
    if (!ring) {
      // An older epoch whose key this device does not hold (P-11)
      if (record.epoch < ctx.ring.epoch) keyless.add(record.version);
      continue;
    }
    const opened = open(record, ring, 0);
    if (!opened.ok || opened.value.gone) continue;
    versions.set(record.version, {
      version: record.version,
      epoch: record.epoch,
      author: record.author,
      seal: idKey(record.signature),
      storedAt: timeOf(storedAt),
      content: opened.value.content,
    });
  }
  // An entry's epoch never goes back (take.ts): a newer version under an older key comes from a
  // writer kept from the key change, and a sync refuses it (P-11)
  const oldestFirst = [...versions.values()].sort((a, b) => a.version - b.version);
  const accepted = oldestFirst.filter((v, i) =>
    oldestFirst.slice(0, i).every((before) => before.epoch <= v.epoch),
  );
  return { versions: accepted.reverse(), withoutKey: keyless.size };
};

/**
 * The entry as a restore writes it: everything of the old version except the attached files, which
 * stay as the entry has them (a file the entry dropped since may be gone from the server), and the
 * favorite mark, which says how the entry is kept and not what it holds. The history of earlier
 * passwords stays and gains what the restore replaces; the trash is the entry's
 * now, never the old version's. The old version's change marks are not taken over here: they are
 * made anew by `markedForExits`, for the secrets that still hold the value they had.
 */
export const restoredContent = (
  current: EntryContent,
  old: EntryContent,
  now: number,
): EntryContent => {
  const { trashedAt: _t, toChange: _c, ...kept } = old;
  const fields = [
    ...old.fields.filter((f) => !isAttachment(f)),
    ...current.fields.filter(isAttachment),
  ];
  return {
    ...kept,
    favorite: current.favorite,
    fields,
    history: historyAfter(current, fields, now),
    ...(current.trashedAt !== undefined && { trashedAt: current.trashedAt }),
  };
};

/** The marks the old version carried, for the secrets it brings back: they stay marked */
const withMarksOf = (content: EntryContent, old: EntryContent): EntryContent =>
  marksOf(old).reduce((marked, mark) => {
    const secret = new Set(secretFieldIds(marked));
    const fields = mark.fields.filter((id) => secret.has(id));
    if (fields.length === 0) return marked;
    const marks = marksOf(marked);
    const own = marks.find((m) => m.account === mark.account);
    return withMarks(
      marked,
      own
        ? marks.map((m) =>
            m === own
              ? {
                  ...m,
                  at: Math.min(m.at, mark.at),
                  fields: [...new Set([...m.fields, ...fields])],
                }
              : m,
          )
        : [...marks, { ...mark, fields }],
    );
  }, content);

/**
 * A restored version brings back secrets as they were, so whoever left and knew them knows them
 * again, and they are marked "to change" for that person (P-11): for whoever held the key of the
 * version's epoch, as writing over such a version marks it, and for whoever the version itself was
 * marked for (a version the exit sealed under the new key has no reader of its epoch, yet carries the
 * marks of those who read the same values before). The mark a change would carry over is dropped for
 * a field whose value changes, which a restore usually does, so it is made here.
 */
export const markedForExits = (
  content: EntryContent,
  old: OpenVersion,
  exposures: readonly Exposure[],
): EntryContent =>
  withMarksOf(
    exposures
      .filter((exposed) => exposed.epochs.includes(old.epoch))
      .reduce(
        (marked, exposed) => markForChange(marked, exposed.account, exposed.at, old.content),
        content,
      ),
    old.content,
  );

/** An entry without its change marks, to tell whether it is the one a restore queued */
const unmarked = ({ toChange: _, ...content }: EntryContent) => JSON.stringify(content);

type Deps = {
  writeEntry: WriteEntry;
  current: (vaultIdText: string) => VaultState | undefined;
  serverNow: (state: VaultState) => { ctx: SyncContext; server: SyncServer } | undefined;
  /** Takes the account open now; the returned function says whether it is locked since (P-03) */
  lockedSince: () => () => boolean;
};
export type HistoryError = "locked" | "unreachable";
type Listed = { ok: true; value: EntryVersions } | { ok: false; error: HistoryError };
/**
 * "changed": what was shown is not what could be written: the server holds another record under that
 * version (a number is not an identity), or the entry moved on since, so nothing was written
 */
type Restored = { ok: true; value: string } | { ok: false; error: SaveError | "changed" };

export const entryVersions = ({ writeEntry, current, serverNow, lockedSince }: Deps) => {
  /** Asks the server for the entry's versions and opens them; none while locked or offline */
  const history = async (vaultIdText: string, entryIdText: string): Promise<Listed> => {
    const entryId = bytes(16).safeParse(entryIdText);
    const state = current(vaultIdText);
    if (!entryId.success || !state) return { ok: false, error: "unreachable" };
    const open = serverNow(state);
    if (!open) return { ok: false, error: "locked" };
    const locked = lockedSince();
    const stored = await Promise.resolve(open.server.history?.(entryId.data)).catch(
      () => undefined,
    );
    // A lock while the server answered: nothing is opened any more, nothing is shown
    if (locked()) return { ok: false, error: "locked" };
    return stored
      ? { ok: true, value: openVersions(open.ctx, entryId.data, stored) }
      : { ok: false, error: "unreachable" };
  };

  return {
    history,
    /**
     * Writes an earlier version as the entry's next one. The version is asked for and checked anew,
     * never taken from the screen, and must be the very record that was shown (`seal`): a server that
     * keeps two signed records under one number cannot swap one for the other between look and
     * write. A reader has no write and gets "read-only" before anything is asked.
     */
    restoreVersion: async (
      vaultIdText: string,
      entryIdText: string,
      version: number,
      seal: string,
    ): Promise<Restored> => {
      const entryId = bytes(16).safeParse(entryIdText);
      const state = current(vaultIdText);
      if (!entryId.success || !state) return { ok: false, error: "unreachable" };
      if (state.vault.role === "read") return { ok: false, error: "read-only" };
      const listed = await history(vaultIdText, entryIdText);
      if (!listed.ok) return listed;
      const chosen = listed.value.versions.find((v) => v.version === version);
      if (!chosen) return { ok: false, error: "not-saved" };
      if (chosen.seal !== seal) return { ok: false, error: "changed" };
      // The vault as it is after the wait for the server: a change of its log (an exit) meanwhile counts
      const fresh = current(vaultIdText);
      if (!fresh) return { ok: false, error: "unreachable" };
      const open = serverNow(fresh);
      if (!open) return { ok: false, error: "locked" };
      const now = Math.floor(Date.now() / 1000);
      const queued: { base?: number; content?: EntryContent } = {};
      const saved = await writeEntry(vaultIdText, entryId.data, (device: Device) => {
        const known = device.known.get(idKey(entryId.data));
        if (!known || known.gone) return device;
        const restored = restoredContent(known.content, chosen.content, now);
        queued.base = known.version;
        queued.content = restored;
        const edited = edit(device, entryId.data, restored);
        // After the edit: it keeps only the marks of the values the entry had before. And exact:
        // written onto the version this device knows and onto no other, never merged with a newer one
        // (a merge could drop the marks made here); if the entry moved on, nothing is written
        return {
          ...edited,
          queue: edited.queue.map((op) =>
            idKey(op.entryId) === idKey(entryId.data)
              ? {
                  ...op,
                  exact: true as const,
                  content: markedForExits(op.content, chosen, open.ctx.exposures ?? []),
                }
              : op,
          ),
        };
      });
      if (!saved.ok) return saved;
      const known = saved.value.known.get(idKey(entryId.data));
      if (!queued.content || queued.base === undefined || !known || known.gone)
        return { ok: false, error: "gone" };
      // Written, and as the next version of the one it was made for: else the entry moved on first
      const written =
        known.version === queued.base + 1 && unmarked(known.content) === unmarked(queued.content);
      return written ? { ok: true, value: entryIdText } : { ok: false, error: "changed" };
    },
  };
};
