/**
 * Moving an entry with attached files to another vault (#195, docs/sicherheitsdesign.md P-29). Each
 * file is sealed for its entry (F-16), so the device opens every one, seals it anew for the entry in
 * the target and uploads it; then the entry arrives there, and only once the server shows it there
 * whole does a tombstone end the old one, at the very version that was moved. Whatever breaks off
 * before leaves the entry where it was; what the target has of it by then is deleted there, or named
 * to the person. Loaded with the first move that needs it.
 */
import {
  bytes,
  type EntryContent,
  encodeBytes,
  type Field,
  idKey,
  isAttachment,
  marksOf,
  moveOn,
  type Pending,
  type Pulled,
  purgeVersion,
  withMarks,
  withoutAttachments,
} from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import { fileLabel } from "./entry-files.ts";
import type { SaveError, SyncEntries, VaultState } from "./entry-store.ts";

/**
 * unreachable: no answer, also when the app locked. no-room: the company's storage for files, or
 * the uploads at one time. unreadable: a file that is gone, damaged or changed. changed: someone
 * else wrote the entry meanwhile. last: the old entry ended, and what this
 * device holds of it may be all that is left, as the target did not confirm that it has it. target-changed: someone changed, restored or deleted what had
 * arrived in the target. stopped: the person ended it
 */
export type FileMoveError =
  | "unreachable"
  | "no-room"
  | "unreadable"
  | "changed"
  | "last"
  | "target-changed"
  | "not-saved"
  | "stopped";
/**
 * What may still lie in the target of an entry that did not move, and where a person looks for it:
 * once the whole entry was sent and the answer got lost, it may be among the entries or in the trash
 */
export type LeftCopy = { id: string; in: "trash" | "vault" };
export type FilePlace = { vaultId: Uint8Array; entryId: Uint8Array };
/** How the app takes files along; the bytes and their keys never come here (apps/web, carry.ts) */
export type FileCarrier = {
  /** Opens a file, seals and uploads it for the other entry; gives the field that names it there */
  carry: (
    field: Field,
    from: FilePlace,
    to: FilePlace,
    signal: AbortSignal,
  ) => Promise<{ ok: true; value: Field } | { ok: false; error: FileMoveError }>;
  /** Takes back uploads no entry names yet */
  drop: (place: FilePlace, files: readonly Field[]) => Promise<void>;
  signal: AbortSignal;
  /** Told the name of each file before it goes */
  onFile?: ((name: string) => void) | undefined;
};

/**
 * Uploads no entry names yet: the server takes 20 at a time from an account (P-29), and the person
 * may be attaching others meanwhile. After as many the entry goes to the target's trash with them.
 */
const OPEN_UPLOADS = 10;

/** The entry as the device knew it when the move began: its version and the change that waited */
export type Seen = { version: number; queued: Pending | undefined };
export type MovingEntry = { entryId: Uint8Array; to: Uint8Array; content: EntryContent } & Seen;
type Deps = {
  syncEntries: SyncEntries;
  current: (vaultIdText: string) => VaultState | undefined;
  update: (vaultIdText: string, change: (state: VaultState) => VaultState) => void;
  pullNow: (state: VaultState) => Promise<Pulled | undefined>;
  /** Ends the old entry if it is still the one that was moved; changed: it certainly is not */
  end: (entry: MovingEntry) => Promise<"ended" | "changed" | "gone" | "open">;
};
/**
 * open: whole in the target, and the old vault did not say that it deleted the entry. gone: in the
 * target under this ID, and the old entry had ended already; whole: with all of its files, which
 * went with the old one. again: tries once more to write what may be the last of the entry
 */
export type Arrival =
  | "ended"
  | "open"
  | { gone: Uint8Array; whole: boolean }
  | { error: FileMoveError; copy?: LeftCopy; again?: () => Promise<Arrival> };

const knownOf = (state: VaultState | undefined, entryId: Uint8Array) =>
  state?.device.known.get(idKey(entryId));
const queuedOf = (state: VaultState | undefined, entryId: Uint8Array) =>
  state?.device.queue.find((op) => idKey(op.entryId) === idKey(entryId));

/** All an entry says but its marks, which any write may add to (P-11), whatever order its parts are in */
const said = ({ toChange: _, ...content }: EntryContent) =>
  JSON.stringify(content, (_key, value: unknown) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
const same = (a: EntryContent, b: EntryContent) => said(a) === said(b);

/**
 * The entry as it arrives with its new files, marks included: a file keeps its place among the
 * fields, and whoever left could read it still. Files taken out of the entry before stay behind.
 */
const arrivingWith = (content: EntryContent, carried: ReadonlyMap<string, Field>): EntryContent => {
  const { trashedAt: _, ...plain } = withoutAttachments(content);
  const named = (id: string) => (isAttachment({ id }) ? carried.get(id)?.id : id);
  const marks = marksOf(content).flatMap((mark) => {
    const fields = mark.fields.flatMap((id) => named(id) ?? []);
    return fields.length > 0 ? [{ ...mark, fields }] : [];
  });
  const fields = content.fields.flatMap((field) =>
    isAttachment(field) ? (carried.get(field.id) ?? []) : field,
  );
  return withMarks({ ...plain, fields }, marks);
};

/**
 * What lies in the target's trash until all files are there: the title, so a person recognizes it,
 * and the IDs of the files, so the server keeps them. No other field, and no file's name or key: if
 * the move breaks off, nobody in the target learns what the entry holds.
 */
const placeholder = (content: EntryContent, files: Iterable<Field>): EntryContent => ({
  type: content.type,
  title: content.title,
  fields: [...files].map((file) => ({ ...file, name: "", value: "{}" })),
  tags: [],
  favorite: false,
  history: [],
  trashedAt: Math.floor(Date.now() / 1000),
});

/** Whether the entry is still the one that is moving, on the server too */
const checkSource = async (deps: Deps, from: string, entry: MovingEntry) => {
  const before = deps.current(from);
  // What has ended stays ended (P-09): that needs no answer
  if (knownOf(before, entry.entryId)?.gone) return "gone";
  if (!before || !(await deps.pullNow(before))) return "unreachable";
  const now = deps.current(from);
  if (knownOf(now, entry.entryId)?.gone) return "gone";
  return knownOf(now, entry.entryId)?.version === entry.version &&
    queuedOf(now, entry.entryId) === entry.queued
    ? undefined
    : "changed";
};

/** The entry in the target: written version by version by this device alone, or not at all */
const targetEntry = (deps: Deps, vault: string, to: Uint8Array) => {
  const written = { version: 0 };
  const sent: EntryContent[] = [];
  const known = () => knownOf(deps.current(vault), to);
  /** Nothing of a move waits on the device: the person hears that it was not done */
  const sync = async (change: Parameters<SyncEntries>[2]) => {
    const synced = await deps.syncEntries(vault, [to], change);
    deps.update(vault, (s) => {
      const queue = s.device.queue.filter((op) => idKey(op.entryId) !== idKey(to));
      return { ...s, device: { ...s.device, queue } };
    });
    return synced;
  };
  const holds = (content: EntryContent) => {
    const now = known();
    return now !== undefined && !now.gone && same(now.content, content);
  };
  const write = async (content: EntryContent): Promise<FileMoveError | undefined> => {
    sent.push(content);
    const synced = await sync((device) => moveOn(device, to, content, written.version));
    const silent: readonly SaveError[] = ["unreachable", "locked"];
    if (!synced.ok) return silent.includes(synced.error) ? "unreachable" : "not-saved";
    if (synced.value.unsaved.length > 0) return "not-saved";
    if (!holds(content)) return "target-changed";
    written.version = known()?.version ?? 0;
    return undefined;
  };
  const pulled = async () => {
    const state = deps.current(vault);
    return state && (await deps.pullNow(state));
  };
  /** Asks the server once more: the entry is there, out of the trash, with all it should have */
  const check = async (content: EntryContent): Promise<FileMoveError | undefined> => {
    const answer = await pulled();
    if (!answer) return "unreachable";
    if (answer.refused.some((one) => idKey(one.entryId) === idKey(to))) return "not-saved";
    return holds(content) ? undefined : "target-changed";
  };
  /**
   * Writes it onto whatever of this move the server has by now, though the answer to it was lost;
   * asks first whether it is there already
   */
  const save = async (content: EntryContent): Promise<FileMoveError | undefined> => {
    const asked = sent.length > 0 ? await check(content) : "target-changed";
    if (!asked || asked === "unreachable") return asked;
    const now = known();
    if (now?.gone || (now && !sent.some((one) => same(one, now.content)))) return "target-changed";
    written.version = now?.version ?? 0;
    return write(content);
  };
  /** Deletes what arrived, unless someone else had a hand in it; gives what may be left */
  const clear = async (): Promise<LeftCopy | undefined> => {
    const last = sent.at(-1);
    if (!last) return undefined;
    const answer = await pulled();
    const found = known();
    if (answer && (!found || found.gone)) return undefined;
    if (answer && found && sent.some((one) => same(one, found.content))) {
      await sync((device) => purgeVersion(device, to, found.version));
      if (known()?.gone) return undefined;
    }
    const { trashedAt } = (answer && known()?.content) || last;
    return { id: encodeBytes(to), in: trashedAt === undefined ? "vault" : "trash" };
  };
  return { write, check, save, clear };
};

/** Moves one entry with its files: into the target whole, and only then out of the old vault */
export const moveWithFiles = async (
  deps: Deps,
  files: FileCarrier,
  fromIdText: string,
  toIdText: string,
  entry: MovingEntry,
): Promise<Arrival> => {
  const { entryId, to, content } = entry;
  const from = { vaultId: bytes(16).parse(fromIdText), entryId };
  const target = { vaultId: bytes(16).parse(toIdText), entryId: to };
  const arriving = targetEntry(deps, toIdText, to);
  const attached = content.fields.filter(isAttachment);
  const carried = new Map<string, Field>();
  /** Uploaded, and named by nothing yet */
  const open: Field[] = [];
  const write = async (as: EntryContent) => {
    const refused = await arriving.write(as);
    if (!refused) open.length = 0;
    return refused;
  };

  const carryAll = async (): Promise<FileMoveError | undefined> => {
    for (const field of attached) {
      if (files.signal.aborted) return "stopped";
      const refused =
        open.length >= OPEN_UPLOADS && (await write(placeholder(content, carried.values())));
      if (refused) return refused;
      files.onFile?.(fileLabel(field));
      const done = await files.carry(field, from, target, files.signal);
      if (files.signal.aborted) return "stopped";
      if (!done.ok) return done.error;
      carried.set(field.id, done.value);
      open.push(done.value);
    }
    return undefined;
  };
  const last = { to, arriving, carried };
  /**
   * The old entry ended, whoever did it, and its files went with it: what this device holds may be
   * all that is left, so it is not given up before the target has it, with the files there are.
   * Whatever refuses it, the person can try again.
   */
  const rescue = async (): Promise<Arrival> => {
    const save = () => last.arriving.save(arrivingWith(content, last.carried));
    const first = await save();
    if (first === "target-changed") {
      // Someone else has what lay there: a new entry, without the files sealed for the other
      const fresh = randomBytes(16);
      last.to = fresh;
      last.arriving = targetEntry(deps, toIdText, fresh);
      last.carried = new Map();
    }
    // One lost answer is no reason to ask the person
    const again = first === "target-changed" || first === "unreachable";
    if (again ? await save() : first) return { error: "last", again: rescue };
    return { gone: last.to, whole: last.carried.size === attached.length };
  };
  const arrive = async (): Promise<FileMoveError | "gone" | undefined> => {
    const broke = await carryAll();
    const source = await checkSource(deps, fromIdText, entry);
    if (source === "gone") return source;
    if (broke ?? source) return broke ?? source;
    if (files.signal.aborted) return "stopped";
    const whole = arrivingWith(content, carried);
    return (await write(whole)) ?? (await arriving.check(whole));
  };
  const failed = await arrive();
  const ended = failed ? undefined : await deps.end(entry);
  if (ended === "gone") return { gone: to, whole: true };
  if (ended && ended !== "changed") return ended;
  if (knownOf(deps.current(fromIdText), entryId)?.gone)
    // Whoever ended the move decides whether the entry should still arrive
    return files.signal.aborted ? { error: "last", again: rescue } : rescue();
  await files.drop(target, open).catch(() => {});
  const copy = await arriving.clear();
  return { error: failed && failed !== "gone" ? failed : "changed", ...(copy && { copy }) };
};
