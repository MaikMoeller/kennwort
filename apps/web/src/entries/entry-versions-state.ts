/**
 * What the history dialog of an entry holds (entry-versions.tsx): the list as it is loaded, the
 * version looked at, and a restore under way. No markup here: the focus the dialog moves between its
 * notes and its list is part of the state, as it depends on when an answer comes.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import type {
  EntryVersions,
  HistoryError,
  OpenVersion,
} from "@kennwort/client/entries/entry-versions.ts";
import { createSignal, flush, onCleanup, onSettled } from "solid-js";

export type HistoryDeps = {
  history: (
    vaultIdText: string,
    entryIdText: string,
  ) => Promise<{ ok: true; value: EntryVersions } | { ok: false; error: HistoryError }>;
  restoreVersion: (
    vaultIdText: string,
    entryIdText: string,
    version: number,
    seal: string,
  ) => Promise<{ ok: true; value: string } | { ok: false; error: SaveError | "changed" }>;
  /** The name the company's member list gives an account, if any */
  personName: (accountId: Uint8Array) => string | null;
};

export type RestoreError = SaveError | "changed";
type Loaded = { state: "loading" } | { state: "failed" } | ({ state: "ready" } & EntryVersions);

/** The list as the server gave it, the version chosen in it, and where the focus goes when it is there */
const createList = (entry: ShownEntry, deps: HistoryDeps) => {
  const [loaded, setLoaded] = createSignal<Loaded>({ state: "loading" });
  const [chosen, setChosen] = createSignal<number>();
  let latest = 0;
  let status: HTMLElement | undefined;
  let list: HTMLElement | undefined;
  /**
   * The retry button handed its focus to the status note, which is empty once the list is there:
   * the focus goes to the version looked at, or to the note that says there is none
   */
  const focusList = () => {
    if (document.activeElement !== status) return;
    flush();
    (list?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? list)?.focus();
  };
  /** `quiet`: refresh the list without the loading note, as after a restore that found it out of date */
  const load = (quiet = false) => {
    if (!quiet) setLoaded({ state: "loading" });
    const mine = ++latest;
    void deps.history(entry.vault, entry.id).then((answer) => {
      // Only the newest ask counts: an older answer coming late would show an older list
      if (mine !== latest) return;
      setLoaded(answer.ok ? { state: "ready", ...answer.value } : { state: "failed" });
      if (answer.ok) focusList();
    });
  };
  onSettled(load);
  const ready = () => {
    const now = loaded();
    return now.state === "ready" ? now : undefined;
  };
  return {
    loaded,
    ready,
    load,
    choose: (version: OpenVersion) => setChosen(version.version),
    selected: () => {
      const versions = ready()?.versions ?? [];
      return versions.find((v) => v.version === chosen()) ?? versions[0];
    },
    setStatus: (el: HTMLElement) => {
      status = el;
    },
    focusStatus: () => status?.focus(),
    setList: (el: HTMLElement) => {
      list = el;
    },
  };
};

/** The history of one entry as the dialog holds it: the list, the version looked at, a restore under way */
export const createHistoryState = (
  entry: ShownEntry,
  deps: HistoryDeps,
  /** `late`: the dialog was closed meanwhile, and what it was to close is no longer this one's */
  onRestored: (v: OpenVersion, late: boolean) => void,
  onLate: (error: RestoreError) => void,
) => {
  const list = createList(entry, deps);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<RestoreError>();
  let closed = false;
  onCleanup(() => {
    closed = true;
  });
  let errorBox: HTMLElement | undefined;
  return {
    ...list,
    busy,
    error,
    setErrorBox: (el: HTMLElement) => {
      errorBox = el;
    },
    /** The error of a restore as the write's own kinds know it; "changed" has a text of its own */
    saveError: () => {
      const failed = error();
      return failed === "changed" ? undefined : failed;
    },
    /** Only an earlier version is written again, and only where this account may write */
    canRestore: () => entry.editable !== false && list.selected() !== list.ready()?.versions[0],
    choose: (version: OpenVersion) => {
      list.choose(version);
      setError(undefined);
    },
    restore: async (version: OpenVersion) => {
      setBusy(true);
      setError(undefined);
      const done = await deps
        .restoreVersion(entry.vault, entry.id, version.version, version.seal)
        .catch((): { ok: false; error: RestoreError } => ({ ok: false, error: "unreachable" }));
      setBusy(false);
      if (!done.ok) {
        // The dialog was closed meanwhile (Esc, ×): nobody would see the error in it
        if (closed) return onLate(done.error);
        setError(done.error);
        // The button that had the focus is off and the rows may be built anew: the focus goes to the error
        errorBox?.focus();
        // Not the list that was shown any more: show what the server has now
        if (done.error === "changed") list.load(true);
        return;
      }
      onRestored(version, closed);
    },
  };
};
export type HistoryState = ReturnType<typeof createHistoryState>;
