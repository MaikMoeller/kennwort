/**
 * Writing entries (K-306, P-10): a new entry or a change, and the entry written anew under a new
 * entry key after a share was revoked; each is synced at once by the store's syncChange.
 */
import {
  bytes,
  type Device,
  type EditBase,
  type EntryContent,
  type EntryKey,
  edit,
  emptyDevice,
  encodeBytes,
  idKey,
  rekey,
  type SyncServer,
} from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import { queuedAsBefore } from "./entry-import.ts";
import type { SaveError, SyncChange, VaultState } from "./entry-store.ts";
import { startAfter, type Unanswered } from "./lost-answers.ts";

export type Rekeyed = { key: EntryKey; version: number };
/** An entry as saved: its ID, and its content with what others changed merged in */
export type Written = { ok: true; value: string; content: EntryContent };
/** Not saved as far as this device knows; `sent` may have reached the server without its answer */
export type Unwritten = { ok: false; error: SaveError; sent?: Unanswered };
type Saved<T> = { ok: true; value: T } | { ok: false; error: SaveError };

/** The change keeps waiting, but no longer for a new entry key: that revoke was not done */
const withoutRekey = (state: VaultState, entryId: Uint8Array): VaultState => ({
  ...state,
  device: {
    ...state.device,
    queue: state.device.queue.map((op) => {
      if (idKey(op.entryId) !== idKey(entryId)) return op;
      const { rekey: _, ...rest } = op;
      return rest;
    }),
  },
});

export const entryWrites = (
  syncChange: SyncChange,
  current: (vaultIdText: string) => VaultState | undefined,
  update: (vaultIdText: string, change: (state: VaultState) => VaultState) => void,
  serverOf: (state: VaultState) => SyncServer | undefined,
) => {
  /**
   * A new entry (no ID) or a change; `from` is the version it started from, if not the newest here,
   * and `unsaved` runs when the server did not take it
   */
  const write = async (
    vaultIdText: string,
    content: EntryContent,
    entryIdText: string | undefined,
    unsaved: (entryId: Uint8Array) => void,
    from?: EditBase,
  ): Promise<Written | Unwritten> => {
    const given = entryIdText === undefined ? undefined : bytes(16).safeParse(entryIdText);
    if (given && !given.success) return { ok: false, error: "unreachable" };
    const entryId = given?.data ?? randomBytes(16);
    const sent: Pick<Unanswered, "record">[] = [];
    const change = (d: Device) => edit(d, entryId, content, from);
    const saved = await syncChange(vaultIdText, entryId, change, (record) => {
      if (idKey(record.entryId) === idKey(entryId)) sent.push({ record });
    });
    if (!saved.ok) {
      // A refusal was an answer, and a lock takes the form with it
      const last = saved.error === "unreachable" ? sent.at(-1) : undefined;
      const [alone] = edit(emptyDevice(), entryId, content, from).queue;
      unsaved(entryId);
      return last && alone ? { ...saved, sent: { ...last, content: alone.content } } : saved;
    }
    const known = saved.value.known.get(idKey(entryId));
    // A change to an entry deleted for good meanwhile leaves the queue without being written
    if (!known || known.gone) return { ok: false, error: "gone" };
    return { ok: true, value: encodeBytes(entryId), content: known.content };
  };
  return {
    /** A new entry (no ID) or a change; it stays queued if the server failed */
    save: async (
      vaultIdText: string,
      content: EntryContent,
      entryIdText?: string,
    ): Promise<Saved<string>> => {
      const saved = await write(vaultIdText, content, entryIdText, () => {});
      return saved.ok ? { ok: true, value: saved.value } : { ok: false, error: saved.error };
    },

    /**
     * The same from the entry's form, saved now or not at all: whatever the server did not take
     * (no answer, or a refusal) leaves the queue, and a change that waited before stays as it was; a
     * save takes that one along.
     * The form keeps what was typed and says it is not saved, so it must not go out later with
     * another save (docs/plan.md, “Readable offline”: no queue offline; as the import does).
     * `from` is what the form's change starts from (issue #321).
     */
    saveNow: (
      vaultIdText: string,
      content: EntryContent,
      entryIdText?: string,
      from?: EditBase,
    ) => {
      const before = current(vaultIdText)?.device.queue ?? [];
      const unsaved = (entryId: Uint8Array) =>
        update(vaultIdText, (s) => queuedAsBefore(s, before, [entryId]));
      return write(vaultIdText, content, entryIdText, unsaved, from);
    },

    /**
     * What a form's save starts from, once earlier ones got no answer (lost-answers.ts); without
     * them the entry as the form opened with it, and nothing for a new one
     */
    startOf: async (
      vaultIdText: string,
      entryIdText: string,
      opened: EditBase | undefined,
      unanswered: readonly Unanswered[],
    ): Promise<Saved<EditBase | undefined>> => {
      const mine = unanswered.filter(({ record }) => encodeBytes(record.entryId) === entryIdText);
      const [first] = mine;
      if (!first) return { ok: true, value: opened };
      const state = current(vaultIdText);
      const server = state && serverOf(state);
      if (!server) return { ok: false, error: "unreachable" };
      return startAfter(server, first.record.entryId, opened, mine).then(
        (value) => ({ ok: true, value }) as const,
        () => ({ ok: false, error: "unreachable" }) as const,
      );
    },

    /** The entry key the device holds for an entry, to share it (P-10) */
    keyOf: (vaultIdText: string, entryIdText: string): EntryKey | undefined => {
      const entryId = bytes(16).safeParse(entryIdText);
      if (!entryId.success) return undefined;
      return current(vaultIdText)?.device.known.get(idKey(entryId.data))?.key;
    },

    /**
     * The entry written anew under a new entry key, to revoke a share (P-10); gives that key and the
     * version, which the remaining shares are made again with. If it could not be stored, the queued
     * change drops its claim to a new key: the revoke is not done and is asked again as a whole,
     * never finished later by another save without making the other shares again.
     */
    rekey: async (vaultIdText: string, entryIdText: string): Promise<Saved<Rekeyed>> => {
      const entryId = bytes(16).safeParse(entryIdText);
      if (!entryId.success) return { ok: false, error: "unreachable" };
      const saved = await syncChange(vaultIdText, entryId.data, (d) => rekey(d, entryId.data));
      if (!saved.ok) {
        update(vaultIdText, (s) => withoutRekey(s, entryId.data));
        return saved;
      }
      const known = saved.value.known.get(idKey(entryId.data));
      return known?.key
        ? { ok: true, value: { key: known.key, version: known.version } }
        : { ok: false, error: "not-saved" };
    },
  };
};
