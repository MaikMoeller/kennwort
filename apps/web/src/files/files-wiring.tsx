/**
 * The files of an entry in the open app (#195): what the card needs, handed to it once it is loaded
 * (parts.ts), and the end of all it runs when the account locks. The little that is here is in the
 * start file; sealing, uploading and showing files are not.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { EntryContent } from "@kennwort/core";
import type { Toasts } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { onCleanup, Show } from "solid-js";
import { FilesCard } from "../parts/parts.ts";
import type { Session } from "../session/session.ts";
import type { FileDeps } from "./file-deps.ts";
import type { FileStore } from "./file-store.ts";

/** How the entry's detail shows its files; nothing for an entry without any that takes none */
export type FilesView = (entry: ShownEntry, toasts: Toasts) => JSX.Element;
/** What the card makes its store from, and where the store stays while the app is open */
export type FilesHost = {
  deps: Pick<FileDeps, "connection" | "contentOf" | "addFile" | "removeFile">;
  store?: FileStore;
};

/** Whether this account may attach files to the entry and delete them */
export const mayAttach = (entry: ShownEntry) =>
  entry.editable !== false && entry.sharedBy === undefined;

type Stored = { idText: string; content: EntryContent };
export const createFiles = (
  props: { session: Session; api: { syncFetch: typeof fetch } },
  stores: {
    entries: Pick<FileDeps, "addFile" | "removeFile"> & { stored: () => readonly Stored[] };
    shared: () => readonly Stored[];
    offline: () => boolean;
  },
): FilesView => {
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
    },
  };
  onCleanup(() => host.store?.close());
  return (entry, toasts) => (
    <Show when={mayAttach(entry) || (entry.files?.length ?? 0) > 0}>
      <FilesCard entry={entry} host={host} offline={stores.offline()} toasts={toasts} />
    </Show>
  );
};
