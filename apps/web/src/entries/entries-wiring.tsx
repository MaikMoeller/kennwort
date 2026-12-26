/**
 * What the opened app does with entries (K-306 parts 1, 2 and 5): the store loads them from every
 * vault the vault store opened, and the editor writes a new entry of any type into a vault this
 * account may edit in, or changes one, inline in the entry pane; after saving, the app shows the
 * entry. A star in the detail marks an entry as a favorite.
 */

import {
  type LoginInput,
  type ShownEntry,
  type StoredEntry,
  shown,
} from "@kennwort/client/entries/entries.ts";
import { gatherChanges } from "@kennwort/client/entries/entry-live.ts";
import type { EntryCopy } from "@kennwort/client/entries/entry-servers.ts";
import { createEntryStore, type ServerFor } from "@kennwort/client/entries/entry-store.ts";
import { newTries, saveTry, type Tries } from "@kennwort/client/entries/save-tries.ts";
import type { EntryContent } from "@kennwort/core";
import { m } from "@kennwort/ui";
import { createEffect, createSignal, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { createCutSave } from "./cut-save.tsx";
import { createConflictNotice, lostIn } from "./edit-conflict.tsx";
import { EntryEditor } from "./entry-editor.tsx";
import { contentOf, type EntryInput, inputOf, loginInput, newInput } from "./entry-input.ts";

/**
 * What the editor opened with: the form starts from it, a sync while editing leaves it be. It
 * also keeps its saves that got no answer, and a new entry its ID in each vault it was sent to: saved
 * again, it is the same entry and not a second one
 */
type Editing = { initial: EntryInput; tries: Tries } & (
  | { kind: "new" }
  | { kind: "change"; opened: StoredEntry }
);

const newOf = (initial: EntryInput): Editing => ({
  kind: "new",
  initial,
  tries: newTries(),
});

const changeOf = (opened: StoredEntry): Editing => ({
  kind: "change",
  opened,
  initial: inputOf(opened.content),
  tries: newTries(),
});

/** The vaults a new entry may go to: this account may write there, and no rotation is due (P-11) */
export const writableVaults = (vaults: VaultStore) => {
  const s = vaults.shown();
  return s.state === "ready"
    ? s.vaults
        .filter((v) => v.role !== "read" && !v.log.rotationDue)
        .map((v) => ({ idText: v.idText, name: v.name ?? m.vaults_unnamed() }))
    : [];
};

/** What lies in the trash of the vaults this account may write in, and its writes (issue 176) */
const trashOf = (store: ReturnType<typeof createEntryStore>) => ({
  trashed: () =>
    store
      .trashed()
      .filter((entry) => entry.role !== "read" && !entry.rotationDue)
      .map((entry) => ({
        id: entry.idText,
        title: entry.content.title,
        vault: entry.vaultIdText,
        trashedAt: entry.content.trashedAt ?? 0,
      })),
  trashEntry: store.trashEntry,
  trashEntries: store.trashEntries,
  restoreEntry: store.restoreEntry,
  restoreEntries: store.restoreEntries,
  purgeEntry: store.purgeEntry,
});

/** The vault whose entries are on screen, if it is one vault's */
const openedVault = (nav: Navigation) => {
  const route = nav.route();
  return route.page === "entries" && route.filter.kind === "vault" ? route.filter.id : undefined;
};

/**
 * Saves what the editor holds, now or not at all: the form keeps it, nothing waits on the device. A
 * change starts from the entry as the form opened with it, so what someone else saved meanwhile is
 * merged in, whether this device heard of it before the save or not (issue #321). After a save
 * without an answer it starts from that one if the server has it.
 */
const saveInput = async (
  store: ReturnType<typeof createEntryStore>,
  what: Editing,
  isThere: boolean,
  input: EntryInput,
  vaultIdText: string | undefined,
) => {
  // Deleted or taken away while it was being changed: nothing to write to
  if (what.kind === "change" && !isThere) return { ok: false, error: "gone" } as const;
  const opened = what.kind === "change" ? what.opened : undefined;
  const vault = vaultIdText ?? opened?.vaultIdText ?? "";
  const make = (from: EntryContent | undefined) =>
    contentOf(input, from, Math.floor(Date.now() / 1000));
  const { saved, from, content } = await saveTry(store, what.tries, vault, opened, make);
  if (!saved.ok || !from || !content) return saved;
  // Put into the trash at that very moment: the entry is not on screen any more, the form still is
  if (saved.content.trashedAt !== undefined) return { ok: false, error: "gone" } as const;
  const before = [...(opened ? [opened] : []), ...what.tries.unanswered].map((b) => b.content);
  return { ...saved, lost: lostIn(before, content, saved.content) };
};

/** Every stored entry as list and detail show it, worked out once and kept no longer than it (#293) */
const shownOnce = () => {
  const kept = new WeakMap<StoredEntry, ShownEntry>();
  return (entry: StoredEntry) => {
    const known = kept.get(entry) ?? shown(entry);
    kept.set(entry, known);
    return known;
  };
};

/**
 * The store, which pulls a vault anew once a write to it has ended without an answer: the server may
 * have stored it, and its live channel tells every session but the one that wrote
 */
export const pullingStore = (serverFor: ServerFor, session: Session, copy?: EntryCopy) => {
  const store = createEntryStore(
    serverFor,
    session,
    copy,
    (idText) => void store.pullVault(idText),
  );
  return store;
};

/** The import, and the live channel's news (P-21): a vault pulled anew, a burst of changes at once */
const importAndLive = (store: ReturnType<typeof createEntryStore>) => ({
  saveImport: store.saveImport,
  settled: store.settled,
  vaultChanged: gatherChanges(store.pullVault),
  pullVault: store.pullVault,
});

export const createEntries = (serverFor: ServerFor, session: Session, copy?: EntryCopy) => {
  const store = pullingStore(serverFor, session, copy);
  const cutSave = createCutSave(session);
  const conflict = createConflictNotice();
  const [editing, setEditing] = createSignal<Editing>();
  const show = shownOnce();
  const entries = () => store.entries().map(show);
  const storedOf = (id: string) => store.entries().find((e) => e.idText === id);
  const editor = (props: { nav: Navigation; vaults: VaultStore; offline?: boolean }) => {
    const close = (savedId?: string) => {
      setEditing(undefined);
      if (savedId) props.nav.go(`/entries/${savedId}`);
    };
    // Back or forward in the browser past what the editor is for closes it (links ask first)
    createEffect(
      () => {
        const what = editing();
        const route = props.nav.route();
        return (
          what !== undefined &&
          (route.page !== "entries" ||
            (what.kind === "change" && route.entry !== what.opened.idText))
        );
      },
      (away) => {
        if (away) setEditing(undefined);
      },
    );
    return (
      <Show when={editing()} keyed>
        {(what) => {
          const isThere = () => what.kind === "new" || storedOf(what.opened.idText) !== undefined;
          const save = async (input: EntryInput, vaultIdText: string | undefined) => {
            conflict.clear();
            const saved = await saveInput(store, what, isThere(), input, vaultIdText);
            if (saved.ok && "lost" in saved) conflict.tell(saved.lost);
            return saved;
          };
          return (
            <EntryEditor
              guard={props.nav.setGuard}
              offline={props.offline}
              title={what.kind === "new" ? m.entry_new_title() : m.entry_change_title()}
              initial={what.initial}
              vaults={what.kind === "new" ? writableVaults(props.vaults) : undefined}
              opened={openedVault(props.nav)}
              loading={props.vaults.shown().state === "loading"}
              onSave={(input, vaultIdText) => cutSave.watch(save(input, vaultIdText))}
              onClose={close}
            />
          );
        }}
      </Show>
    );
  };
  return {
    load: store.load,
    entries,
    incomplete: store.incomplete,
    /** What is not here or not as new as on the server: an export waits for it or names it (#293) */
    ...store.gaps,
    /** The entry keys, for sharing an entry and revoking a share (P-10) */
    keys: { keyOf: store.keyOf, refresh: store.refresh, rekey: store.rekey },
    /** After someone left: every entry written anew under the vault's new key (P-11) */
    rotate: store.rotate,
    behind: store.behind,
    /** Reducing someone to reading: their entries written anew under this device (demote.ts) */
    resave: store.resave,
    restore: store.restore,
    restorable: store.restorable,
    trash: trashOf(store),
    /** Entries sealed anew in another vault, with a tombstone where they came from */
    moveEntries: store.moveEntries,
    /** The versions of an entry and restoring one (#194) */
    versions: { history: store.history, restoreVersion: store.restoreVersion },
    /** Deletes for good what lay in the trash for longer than it keeps entries */
    purgeExpired: store.purgeExpired,
    /** The vaults and entries as this device knows them, for the exit report */
    seen: store.seen,
    /** Names an uploaded file in its entry, takes one out, and ticks one off (#195, P-29) */
    addFile: store.addFile,
    removeFile: store.removeFile,
    tickOffFile: store.tickOffFile,
    /** Every entry with its decrypted content, for the export (K-504) and its files */
    stored: store.entries,
    editor,
    /** After unlocking: the lock came before a save of the editor was through */
    cutSaveNotice: cutSave.notice,
    /** After a save someone else had changed the same field for: which values are not the entry's */
    conflictNotice: conflict.notice,
    /** Whether the editor is open, so the frame shows it in the entry pane */
    editing: () => editing() !== undefined,
    /** New entries and codes for logins from an import, a batch in one sync (K-501, K-503) */
    ...importAndLive(store),
    startNew: () => setEditing(newOf(newInput("login"))),
    /** A login to save from the mobile app's autofill (K-802): saved only from the editor */
    startNewLogin: (login: LoginInput) => setEditing(newOf(loginInput(login))),
    /** The entry as stored when "Ändern" was pressed is what the form starts from */
    startChange: (entry: ShownEntry) => {
      const opened = storedOf(entry.id);
      if (opened) setEditing(changeOf(opened));
    },
    /** Marks an entry as a favorite or no longer, saved and synced like any change */
    toggleFavorite: (entry: ShownEntry) => {
      const stored = storedOf(entry.id);
      if (!stored) return Promise.resolve({ ok: false, error: "unreachable" } as const);
      const content = { ...stored.content, favorite: !stored.content.favorite };
      return store.save(stored.vaultIdText, content, stored.idText);
    },
  };
};
