/**
 * The history of an entry in the open app (issue #194; DESIGN.md, Aufbau): „Verlauf …“ in the
 * entry's menu lists every version this device could check, with the server's time and the person
 * who signed it; one can be looked at, its secret fields covered until revealed, and, for whoever
 * may write in the vault, written again as the next version. A version that did not pass the
 * checks of a sync is not in the list (entry-versions.ts in the client).
 */
import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import type {
  EntryVersions,
  HistoryError,
  OpenVersion,
} from "@kennwort/client/entries/entry-versions.ts";
import { saveErrorText } from "@kennwort/client/entries/save-error-text.ts";
import { EXPIRES_FIELD } from "@kennwort/core";
import { Button, Dialog, getLocale, m, type Toasts } from "@kennwort/ui";
import { createSignal, For, flush, onCleanup, onSettled, Show } from "solid-js";
import { Field } from "../frame/secret-field.tsx";
import { ErrorNote } from "./entry-trash.tsx";
import { shownDay } from "./expiry-text.ts";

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

type RestoreError = SaveError | "changed";
type Loaded = { state: "loading" } | { state: "failed" } | ({ state: "ready" } & EntryVersions);

const timeText = (storedAt: number | undefined) =>
  storedAt === undefined
    ? m.history_time_unknown()
    : new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium", timeStyle: "short" }).format(
        storedAt,
      );

/** The sentences that name a version by its time say it without one where the server gave none */
const contentText = (storedAt: number | undefined) =>
  storedAt === undefined
    ? m.history_content_untimed()
    : m.history_content({ time: timeText(storedAt) });
const restoredText = (storedAt: number | undefined) =>
  storedAt === undefined
    ? m.history_restored_untimed()
    : m.history_restored({ time: timeText(storedAt) });

/** What a version holds, as the entry's detail shows its fields: secrets covered until revealed */
const Contents = (props: { entry: ShownEntry; version: OpenVersion; toasts: Toasts }) => {
  const fields = () =>
    shown({
      idText: props.entry.id,
      vaultIdText: props.entry.vault,
      role: "read",
      version: props.version.version,
      content: props.version.content,
    }).fields.filter((field) => field.value !== "");
  return (
    <fieldset class="max-h-64 min-w-0 divide-y divide-border overflow-y-auto rounded-xl border border-border">
      <legend class="sr-only">{contentText(props.version.storedAt)}</legend>
      <p class="px-4 py-2 text-sm font-medium wrap-anywhere">{props.version.content.title}</p>
      <For each={fields()}>
        {(field) => (
          <Field
            label={field.label}
            value={field.id === EXPIRES_FIELD ? shownDay(field.value) : field.value}
            secret={field.kind === "secret" || field.kind === "totp"}
            multiline={field.kind === "note"}
            toasts={props.toasts}
          />
        )}
      </For>
    </fieldset>
  );
};

const rowText = (version: OpenVersion, personName: HistoryDeps["personName"]) =>
  m.history_row({
    time: timeText(version.storedAt),
    name: personName(version.author) ?? m.share_unnamed(),
  });

/** One row's text, wrapped where it is long: on a phone there is no `title`, and who signed is the point */
const Row = (props: { version: OpenVersion; personName: HistoryDeps["personName"] }) => (
  <span class="min-w-0 flex-1 wrap-anywhere">{rowText(props.version, props.personName)}</span>
);

/** The versions as a list of buttons, one pressed; „aktuell“ marks the newest */
const VersionRows = (props: {
  versions: OpenVersion[];
  selected: OpenVersion | undefined;
  personName: HistoryDeps["personName"];
  /** While a restore is written, the version looked at stays the one that is written */
  locked: boolean;
  listRef: (el: HTMLElement) => void;
  onChoose: (version: OpenVersion) => void;
}) => (
  <ul
    ref={props.listRef}
    aria-label={m.history_list()}
    class="max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border"
  >
    <For each={props.versions}>
      {(version) => (
        <li>
          <button
            type="button"
            aria-pressed={props.selected === version ? "true" : "false"}
            disabled={props.locked}
            class="group flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-sm enabled:hover:bg-accent aria-pressed:bg-accent aria-pressed:font-medium disabled:opacity-60"
            onClick={() => props.onChoose(version)}
          >
            <Row version={version} personName={props.personName} />
            <Show when={version === props.versions[0]}>
              {/* On the accent background of the pressed row the muted text is too pale (DESIGN.md) */}
              <span class="shrink-0 text-xs text-muted-foreground group-hover:text-foreground group-aria-pressed:text-foreground">
                {m.history_current()}
              </span>
            </Show>
          </button>
        </li>
      )}
    </For>
  </ul>
);

/** What the list leaves out or cannot vouch for: versions without a key, and the unsigned time */
const Notes = (props: { withoutKey: number }) => (
  <>
    <Show when={props.withoutKey > 0}>
      <p class="text-xs text-muted-foreground">
        {props.withoutKey === 1
          ? m.history_without_key_one()
          : m.history_without_key_many({ count: props.withoutKey })}
      </p>
    </Show>
    <p class="text-xs text-muted-foreground">{m.history_server_time()}</p>
  </>
);

/** The history of one entry as the dialog holds it: the list, the version looked at, a restore under way */
const createHistoryState = (
  entry: ShownEntry,
  deps: HistoryDeps,
  /** `late`: the dialog was closed meanwhile, and what it was to close is no longer this one's */
  onRestored: (v: OpenVersion, late: boolean) => void,
  onLate: (error: RestoreError) => void,
) => {
  const [loaded, setLoaded] = createSignal<Loaded>({ state: "loading" });
  const [chosen, setChosen] = createSignal<number>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<RestoreError>();
  let latest = 0;
  let closed = false;
  onCleanup(() => {
    closed = true;
  });
  let errorBox: HTMLElement | undefined;
  let status: HTMLElement | undefined;
  let list: HTMLElement | undefined;
  /** The retry button handed its focus to the status note; with the list there, it goes to the list */
  const focusList = () => {
    if (document.activeElement !== status) return;
    flush();
    list?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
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
  const selected = () => {
    const versions = ready()?.versions ?? [];
    return versions.find((v) => v.version === chosen()) ?? versions[0];
  };
  return {
    loaded,
    ready,
    selected,
    busy,
    error,
    load,
    setErrorBox: (el: HTMLElement) => {
      errorBox = el;
    },
    setStatus: (el: HTMLElement) => {
      status = el;
    },
    focusStatus: () => status?.focus(),
    setList: (el: HTMLElement) => {
      list = el;
    },
    /** The error of a restore as the write's own kinds know it; "changed" has a text of its own */
    saveError: () => {
      const failed = error();
      return failed === "changed" ? undefined : failed;
    },
    /** Only an earlier version is written again, and only where this account may write */
    canRestore: () => entry.editable !== false && selected() !== ready()?.versions[0],
    choose: (version: OpenVersion) => {
      setChosen(version.version);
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
        if (done.error === "changed") load(true);
        return;
      }
      onRestored(version, closed);
    },
  };
};
type HistoryState = ReturnType<typeof createHistoryState>;

/** What the dialog says while the list is not there: loading (announced), or why it failed, with a way to try again */
const Waiting = (props: { state: HistoryState }) => {
  return (
    <>
      {/* Always there, so the text it gets is announced; empty it is only for a screen reader. It takes the focus the retry button had */}
      <div
        ref={props.state.setStatus}
        role="status"
        tabindex="-1"
        class="text-[13px] text-muted-foreground outline-none empty:sr-only"
      >
        <Show when={props.state.loaded().state === "loading"}>{m.history_loading()}</Show>
      </div>
      <Show when={props.state.loaded().state === "failed"}>
        <div class="grid justify-items-start gap-2">
          <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
            {m.history_failed()}
          </p>
          <Button
            onClick={() => {
              props.state.load();
              props.state.focusStatus();
            }}
          >
            {m.history_retry()}
          </Button>
        </div>
      </Show>
    </>
  );
};

const Body = (props: {
  entry: ShownEntry;
  state: HistoryState;
  deps: HistoryDeps;
  toasts: Toasts;
}) => (
  <Show when={props.state.ready()}>
    {(list) => (
      <div class="grid gap-4">
        <Show
          when={list().versions.length > 0}
          fallback={<p class="text-[13px] text-muted-foreground">{m.history_empty()}</p>}
        >
          <VersionRows
            versions={list().versions}
            selected={props.state.selected()}
            personName={props.deps.personName}
            locked={props.state.busy()}
            listRef={props.state.setList}
            onChoose={props.state.choose}
          />
          <Show when={props.state.selected()} keyed>
            {(version) => <Contents entry={props.entry} version={version} toasts={props.toasts} />}
          </Show>
          <Show when={props.state.canRestore()}>
            <p class="text-xs text-muted-foreground">{m.history_restore_hint()}</p>
          </Show>
          <Show when={props.entry.editable === false}>
            <p class="text-xs text-muted-foreground">{m.history_read_only()}</p>
          </Show>
        </Show>
        <Notes withoutKey={list().withoutKey} />
        {/* Always there, so the focus can go to it after a failed restore; empty it is only for a screen reader */}
        <div
          ref={props.state.setErrorBox}
          tabindex="-1"
          class="grid gap-2 outline-none empty:sr-only"
        >
          <ErrorNote error={props.state.saveError()} />
          <Show when={props.state.error() === "changed"}>
            <p
              role="alert"
              class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger"
            >
              {m.history_changed()}
            </p>
          </Show>
        </div>
      </div>
    )}
  </Show>
);

const HistoryDialog = (props: {
  entry: ShownEntry;
  deps: HistoryDeps;
  toasts: Toasts;
  onClose: () => void;
}) => {
  const state = createHistoryState(
    props.entry,
    props.deps,
    (version, late) => {
      props.toasts.show(restoredText(version.storedAt), "success");
      // Closed meanwhile: another dialog may be open under the same signal by now
      if (!late) props.onClose();
    },
    (error) =>
      props.toasts.show(
        error === "changed" ? m.history_changed_late() : saveErrorText(error),
        "danger",
      ),
  );
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={m.history_title({ title: props.entry.title })}
      description={m.history_intro()}
      size="lg"
      footer={
        <>
          <Button onClick={props.onClose}>{m.ui_close()}</Button>
          <Show when={state.canRestore() ? state.selected() : undefined}>
            {(version) => (
              <Button
                variant="primary"
                disabled={state.busy()}
                onClick={() => void state.restore(version())}
              >
                {state.busy() ? m.history_restoring() : m.history_restore()}
              </Button>
            )}
          </Show>
        </>
      }
    >
      <Waiting state={state} />
      <Body entry={props.entry} state={state} deps={props.deps} toasts={props.toasts} />
    </Dialog>
  );
};

export const createHistory = (deps: HistoryDeps, toasts: Toasts) => {
  const [opened, setOpened] = createSignal<ShownEntry>();
  return {
    start: (entry: ShownEntry) => setOpened(entry),
    dialog: () => (
      <Show when={opened()} keyed>
        {(entry) => (
          <HistoryDialog
            entry={entry}
            deps={deps}
            toasts={toasts}
            onClose={() => setOpened(undefined)}
          />
        )}
      </Show>
    ),
  };
};
