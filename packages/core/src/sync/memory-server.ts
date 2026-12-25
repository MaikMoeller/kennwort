/**
 * A server stand-in that keeps records in memory (P-21): it accepts a record only as the next
 * version of its entry and answers a conflict with the current one. A tombstone ends an entry: the
 * versions before it are dropped, and only another tombstone follows one (P-09). The tests use it;
 * K-207 grows it into the browser stand-in for the demo.
 */
import { idKey } from "../membership/verify-log.ts";
import { type EntryRecord, isTombstone } from "./record.ts";

/**
 * Why the server takes no such record however often it is sent: its size, a limit (#181), or a file
 * it newly names is not there whole (P-29)
 */
export type PushRefusal = "too-large" | "versions" | "storage" | "missing-file";
export type PushResult =
  | { ok: true }
  | { ok: false; current: EntryRecord | undefined }
  | { ok: false; refused: PushRefusal }
  /** The files the version names that the server does not have whole; it stored nothing (P-29) */
  | { ok: false; missing: Uint8Array[] };
/** How long ago, by the server's own clock, it stored an entry's newest version */
export type Age = { entryId: Uint8Array; version: number; seconds: number };
/** What a device needs from a server: the memory stand-in answers at once, HTTP later (K-204) */
export type SyncServer = {
  /**
   * attachments: the IDs of every file this version names (P-29); without them the server leaves
   * the entry's files as they are, and takes no tombstone for an entry that has some
   */
  push: (
    record: EntryRecord,
    attachments?: readonly Uint8Array[],
  ) => PushResult | Promise<PushResult>;
  pull: () => EntryRecord[] | Promise<EntryRecord[]>;
  /** Every version of one entry the server keeps, oldest first: a re-save after a demotion (P-09) */
  versions?: (entryId: Uint8Array) => EntryRecord[] | Promise<EntryRecord[]>;
  /**
   * The age of every entry's newest version: a second clock before the trash is emptied (P-09). A
   * server's word, so it may only keep an entry longer, never have one deleted
   */
  ages?: () => Age[] | Promise<Age[]>;
};
type MemoryServer = {
  push: (record: EntryRecord) => { ok: true } | { ok: false; current: EntryRecord | undefined };
  pull: () => EntryRecord[];
  versions: (entryId: Uint8Array) => EntryRecord[];
  ages: () => Age[];
};

export const memoryServer = (): MemoryServer => {
  const records = new Map<string, EntryRecord>();
  const history = new Map<string, EntryRecord[]>();
  const storedAt = new Map<string, number>();
  return {
    push: (record) => {
      const key = idKey(record.entryId);
      const current = records.get(key);
      if ((current?.version ?? 0) + 1 !== record.version) return { ok: false, current };
      if (current && isTombstone(current) && !isTombstone(record)) return { ok: false, current };
      records.set(key, record);
      storedAt.set(key, Date.now());
      history.set(key, isTombstone(record) ? [record] : [...(history.get(key) ?? []), record]);
      return { ok: true };
    },
    pull: () => [...records.values()],
    versions: (entryId) => history.get(idKey(entryId)) ?? [],
    ages: () =>
      [...records].map(([key, { entryId, version }]) => ({
        entryId,
        version,
        seconds: Math.floor((Date.now() - (storedAt.get(key) as number)) / 1000),
      })),
  };
};
