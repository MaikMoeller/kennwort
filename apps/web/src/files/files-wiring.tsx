/**
 * The files of an entry in the open app (#195): what the card needs, handed to it once it is loaded
 * (parts.ts), and the end of all it runs when the account locks. The little that is here is in the
 * start file; sealing, uploading, moving and showing files are not.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { FileCarrier } from "@kennwort/client/entries/move-files.ts";
import type { EntryContent } from "@kennwort/core";
import type { Toasts } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { onCleanup, Show } from "solid-js";
import type { MoveWatch } from "../entries/entry-move.tsx";
import { FilesCard, loadCarry } from "../parts/parts.ts";
import type { Session } from "../session/session.ts";
import type { FileDeps } from "./file-deps.ts";
import type { FileStore } from "./file-store.ts";
import { type LockTold, lockTold } from "./lock-told.ts";

/**
 * How the entry's detail shows its files; nothing for an entry without any that takes none. `entry`
 * gives it as it is now: the card stays when a reload makes a new object for the same entry.
 */
export type FilesView = (entry: () => ShownEntry, toasts: Toasts) => JSX.Element;
/** What the card makes its store from, and where the store stays while the app is open */
export type FilesHost = {
  deps: Pick<FileDeps, "connection" | "contentOf" | "addFile" | "removeFile" | "tickOffFile">;
  store?: FileStore;
};

/** Whether this account may attach files to the entry and delete them */
export const mayAttach = (entry: ShownEntry) =>
  entry.editable !== false && entry.sharedBy === undefined;

/**
 * Files taken out of the entry that the server still has: the entry was worked out once, maybe days
 * ago. Through a share the server gives only those it names (P-10)
 */
export const earlierFiles = (entry: ShownEntry) =>
  entry.sharedBy === undefined
    ? (entry.removedFiles ?? []).filter((file) => file.until * 1000 > Date.now())
    : [];

/** Takes files along when entries move; its parts are loaded with the first one that has any */
const createCarrier = (connection: FileDeps["connection"], locked: AbortSignal) => {
  const loaded = async () => {
    const [{ carryFiles }, { inWorker }] = await loadCarry();
    return carryFiles({ connection, work: inWorker() });
  };
  return (watch: MoveWatch): FileCarrier => ({
    carry: (...file) =>
      loaded().then(
        (files) => files.carry(...file),
        () => ({ ok: false, error: "unreachable" }),
      ),
    drop: async (place, files) => (await loaded()).drop(place, files),
    signal: AbortSignal.any([watch.signal, locked]),
    onFile: watch.onFile,
  });
};

type Stored = { idText: string; content: EntryContent };
export const createFiles = (
  props: { session: Session; api: { syncFetch: typeof fetch } },
  stores: {
    entries: Pick<FileDeps, "addFile" | "removeFile" | "tickOffFile"> & {
      stored: () => readonly Stored[];
    };
    shared: () => readonly Stored[];
    offline: () => boolean;
  },
): {
  view: FilesView;
  carrier: (watch: MoveWatch) => FileCarrier;
  /** For the export and the import, which take files along too */
  transfer: Pick<FileDeps, "connection" | "addFile"> & { lock: LockTold };
} => {
  const locked = new AbortController();
  const host: FilesHost = {
    deps: {
      connection: () => {
        const token = props.session.opened()?.token;
        return token === undefined ? undefined : { fetch: props.api.syncFetch, baseUrl: "", token };
      },
      contentOf: (entry) =>
        (entry.sharedBy === undefined ? stores.entries.stored() : stores.shared()).find(
          (stored) => stored.idText === entry.id,
        )?.content,
      addFile: stores.entries.addFile,
      removeFile: stores.entries.removeFile,
      tickOffFile: stores.entries.tickOffFile,
    },
  };
  onCleanup(() => {
    host.store?.close();
    locked.abort();
  });
  const view: FilesView = (entry, toasts) => (
    <Show
      when={mayAttach(entry()) || (entry().files?.length ?? 0) + earlierFiles(entry()).length > 0}
    >
      <FilesCard entry={entry()} host={host} offline={stores.offline()} toasts={toasts} />
    </Show>
  );
  const carrier = createCarrier(host.deps.connection, locked.signal);
  return { view, transfer: { ...host.deps, lock: lockTold(props.session) }, carrier };
};
