/**
 * Writing entries (K-306, P-10): a new entry or a change, and the entry written anew under a new
 * entry key after a share was revoked; each is written now or not at all (write-now.ts).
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
import type { SaveError, VaultState } from "./entry-store.ts";
import { startAfter, type Unanswered } from "./lost-answers.ts";
import type { WriteEntry } from "./write-now.ts";

export type Rekeyed = { key: EntryKey; version: number };
/** An entry as saved: its ID, and its content with what others changed merged in */
export type Written = { ok: true; value: string; content: EntryContent };
/** Not saved as far as this device knows; `sent` may have reached the server without its answer */
export type Unwritten = { ok: false; error: SaveError; sent?: Unanswered };
type Saved<T> = { ok: true; value: T } | { ok: false; error: SaveError };

export const entryWrites = (
  writeEntry: WriteEntry,
  current: (vaultIdText: string) => VaultState | undefined,
  serverOf: (state: VaultState) => SyncServer | undefined,
) => {
  /**
   * A new entry (no ID) or a change, saved now or not at all; `from` is the version it started from,
   * if not the newest here (issue #321)
   */
  const save = async (
    vaultIdText: string,
    content: EntryContent,
    entryIdText?: string,
    from?: EditBase,
  ): Promise<Written | Unwritten> => {
    const given = entryIdText === undefined ? undefined : bytes(16).safeParse(entryIdText);
    if (given && !given.success) return { ok: false, error: "unreachable" };
    const entryId = given?.data ?? randomBytes(16);
    const sent: Pick<Unanswered, "record">[] = [];
    const change = (d: Device) => edit(d, entryId, content, from);
    const saved = await writeEntry(vaultIdText, entryId, change, (record) => {
      if (idKey(record.entryId) === idKey(entryId)) sent.push({ record });
    });
    if (!saved.ok) {
      // A refusal was an answer, and a lock takes the form with it
      const last = saved.error === "unreachable" ? sent.at(-1) : undefined;
      const [alone] = edit(emptyDevice(), entryId, content, from).queue;
      return last && alone ? { ...saved, sent: { ...last, content: alone.content } } : saved;
    }
    const known = saved.value.known.get(idKey(entryId));
    // A change to an entry deleted for good meanwhile leaves the queue without being written
    if (!known || known.gone) return { ok: false, error: "gone" };
    return { ok: true, value: encodeBytes(entryId), content: known.content };
  };
  return {
    save,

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
     * version, which the remaining shares are made again with. If it could not be stored,
     * the revoke is not done and is asked again as a whole, never finished later by another save
     * without making the other shares again.
     */
    rekey: async (vaultIdText: string, entryIdText: string): Promise<Saved<Rekeyed>> => {
      const entryId = bytes(16).safeParse(entryIdText);
      if (!entryId.success) return { ok: false, error: "unreachable" };
      const saved = await writeEntry(vaultIdText, entryId.data, (d) => rekey(d, entryId.data));
      if (!saved.ok) return saved;
      const known = saved.value.known.get(idKey(entryId.data));
      return known?.key
        ? { ok: true, value: { key: known.key, version: known.version } }
        : { ok: false, error: "not-saved" };
    },
  };
};
