/**
 * What the history dialog of an entry holds (entry-versions.tsx): the list as it is loaded, the
 * version looked at, and a restore under way. No markup here, but the focus the dialog moves (to the
 * list, the retry button, the restore button) is part of the state, as it depends on when an answer
 * comes: it asks the DOM for the pressed row of the list (`aria-pressed`) and for the buttons handed in.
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
  const asked = { latest: 0 };
  const refs: { status?: HTMLElement; list?: HTMLElement; failed?: HTMLElement } = {};
  /**
   * The retry button handed its focus to the status note, which says nothing visible once the answer
   * is there: the focus goes to the version looked at (or the note that says there is none), or, if
   * the answer failed, back to the retry button
   */
  const settleFocus = (ok: boolean) => {
    if (document.activeElement !== refs.status) return;
    flush();
    const target = ok
      ? (refs.list?.querySelector<HTMLElement>('[aria-pressed="true"]') ?? refs.list)
      : refs.failed?.querySelector<HTMLElement>("button");
    target?.focus();
  };
  /** `quiet`: refresh the list without the loading note, as after a restore that found it out of date */
  const load = (quiet = false) => {
    if (!quiet) setLoaded({ state: "loading" });
    const mine = ++asked.latest;
    void deps.history(entry.vault, entry.id).then((answer) => {
      // Only the newest ask counts: an older answer coming late would show an older list
      if (mine !== asked.latest) return;
      // A quiet refresh that fails leaves the list as it was: the note that explains it stays
      if (quiet && !answer.ok) return;
      setLoaded(answer.ok ? { state: "ready", ...answer.value } : { state: "failed" });
      settleFocus(answer.ok);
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
      refs.status = el;
    },
    focusStatus: () => refs.status?.focus(),
    setList: (el: HTMLElement) => {
      refs.list = el;
    },
    setFailed: (el: HTMLElement) => {
      refs.failed = el;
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
  const dialog = { closed: false };
  onCleanup(() => {
    dialog.closed = true;
  });
  const refs: { restore?: HTMLElement } = {};
  return {
    ...list,
    busy,
    error,
    setRestoreButton: (el: HTMLElement) => {
      refs.restore = el;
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
      // On a phone the button lies below the card: bring it into view
      flush();
      refs.restore?.scrollIntoView?.({ block: "nearest" });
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
        if (dialog.closed) return onLate(done.error);
        setError(done.error);
        // The button that had the focus was off meanwhile: it is the one to try again, and the alert says why
        flush();
        refs.restore?.focus();
        // Not the list that was shown any more: show what the server has now
        if (done.error === "changed") list.load(true);
        return;
      }
      onRestored(version, dialog.closed);
    },
  };
};
export type HistoryState = ReturnType<typeof createHistoryState>;
