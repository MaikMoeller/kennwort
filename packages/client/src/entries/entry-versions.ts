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
  recordOpener,
  type StoredVersion,
  type SyncContext,
  type SyncServer,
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
  storedAt: number | undefined;
  content: EntryContent;
};
/** The versions the device can open, newest first, and how many it cannot for want of an old key */
export type EntryVersions = { versions: OpenVersion[]; withoutKey: number };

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
      // An epoch the log reaches, whose key this device does not hold (P-11)
      if (record.epoch < ctx.ring.epoch) keyless.add(record.version);
      continue;
    }
    const opened = open(record, ring, 0);
    if (!opened.ok || opened.value.gone) continue;
    versions.set(record.version, {
      version: record.version,
      epoch: record.epoch,
      author: record.author,
      storedAt,
      content: opened.value.content,
    });
  }
  return {
    versions: [...versions.values()].sort((a, b) => b.version - a.version),
    withoutKey: keyless.size,
  };
};

/**
 * The entry as a restore writes it: everything of the old version except the attached files, which
 * stay as the entry has them (a file the entry dropped since may be gone from the server). The
 * history of earlier passwords stays and gains what the restore replaces; the trash and the change
 * marks are the entry's now, never the old version's.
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
    fields,
    history: historyAfter(current, fields, now),
    ...(current.trashedAt !== undefined && { trashedAt: current.trashedAt }),
  };
};

/**
 * A restored version brings back secrets as they were, so whoever left and could read that version
 * (held the key of its epoch) knows them again: they are marked "to change" for that person, as
 * writing over a version of such an epoch marks it (P-11). The mark a change would carry over is
 * dropped for a field whose value changes, which a restore always does, so it is made here.
 */
export const markedForExits = (
  content: EntryContent,
  old: OpenVersion,
  exposures: readonly Exposure[],
): EntryContent =>
  exposures
    .filter((exposed) => exposed.epochs.includes(old.epoch))
    .reduce(
      (marked, exposed) => markForChange(marked, exposed.account, exposed.at, old.content),
      content,
    );

type Deps = {
  writeEntry: WriteEntry;
  current: (vaultIdText: string) => VaultState | undefined;
  serverNow: (state: VaultState) => { ctx: SyncContext; server: SyncServer } | undefined;
};
export type HistoryError = "locked" | "unreachable";
type Listed = { ok: true; value: EntryVersions } | { ok: false; error: HistoryError };
type Restored = { ok: true; value: string } | { ok: false; error: SaveError };

export const entryVersions = ({ writeEntry, current, serverNow }: Deps) => {
  /** Asks the server for the entry's versions and opens them; none while locked or offline */
  const history = async (vaultIdText: string, entryIdText: string): Promise<Listed> => {
    const entryId = bytes(16).safeParse(entryIdText);
    const state = current(vaultIdText);
    if (!entryId.success || !state) return { ok: false, error: "unreachable" };
    const open = serverNow(state);
    if (!open) return { ok: false, error: "locked" };
    const stored = await Promise.resolve(open.server.history?.(entryId.data)).catch(
      () => undefined,
    );
    return stored
      ? { ok: true, value: openVersions(open.ctx, entryId.data, stored) }
      : { ok: false, error: "unreachable" };
  };

  return {
    history,
    /**
     * Writes an earlier version as the entry's next one. The version is asked for and checked anew,
     * never taken from the screen; a reader has no write and gets "read-only" before anything is asked.
     */
    restoreVersion: async (
      vaultIdText: string,
      entryIdText: string,
      version: number,
    ): Promise<Restored> => {
      const entryId = bytes(16).safeParse(entryIdText);
      const state = current(vaultIdText);
      if (!entryId.success || !state) return { ok: false, error: "unreachable" };
      if (state.vault.role === "read") return { ok: false, error: "read-only" };
      const listed = await history(vaultIdText, entryIdText);
      if (!listed.ok) return listed;
      const chosen = listed.value.versions.find((v) => v.version === version);
      if (!chosen) return { ok: false, error: "not-saved" };
      const queued = { any: false };
      const now = Math.floor(Date.now() / 1000);
      const exposures = serverNow(state)?.ctx.exposures ?? [];
      const saved = await writeEntry(vaultIdText, entryId.data, (device: Device) => {
        const known = device.known.get(idKey(entryId.data));
        if (!known || known.gone) return device;
        queued.any = true;
        const edited = edit(
          device,
          entryId.data,
          restoredContent(known.content, chosen.content, now),
        );
        // After the edit: it keeps only the marks of the values the entry had before
        return {
          ...edited,
          queue: edited.queue.map((op) =>
            idKey(op.entryId) === idKey(entryId.data)
              ? { ...op, content: markedForExits(op.content, chosen, exposures) }
              : op,
          ),
        };
      });
      if (!saved.ok) return saved;
      const known = saved.value.known.get(idKey(entryId.data));
      return queued.any && known && !known.gone
        ? { ok: true, value: entryIdText }
        : { ok: false, error: "gone" };
    },
  };
};
