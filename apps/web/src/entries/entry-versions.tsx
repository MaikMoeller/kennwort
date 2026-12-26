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
import { EXPIRES_FIELD } from "@kennwort/core";
import { Button, Dialog, getLocale, m, type Toasts } from "@kennwort/ui";
import { createSignal, For, onSettled, Show } from "solid-js";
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
      <legend class="sr-only">
        {m.history_content({ time: timeText(props.version.storedAt) })}
      </legend>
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

/** One row's text, whole as the `title` where the line is cut short */
const Row = (props: { version: OpenVersion; personName: HistoryDeps["personName"] }) => {
  const text = () => rowText(props.version, props.personName);
  return (
    <span class="min-w-0 flex-1 truncate" title={text()}>
      {text()}
    </span>
  );
};

/** The versions as a list of buttons, one pressed; „aktuell“ marks the newest */
const VersionRows = (props: {
  versions: OpenVersion[];
  selected: OpenVersion | undefined;
  personName: HistoryDeps["personName"];
  /** While a restore is written, the version looked at stays the one that is written */
  locked: boolean;
  onChoose: (version: OpenVersion) => void;
}) => (
  <ul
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
            class="group flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-accent aria-pressed:bg-accent aria-pressed:font-medium"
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
  onRestored: (v: OpenVersion) => void,
) => {
  const [loaded, setLoaded] = createSignal<Loaded>({ state: "loading" });
  const [chosen, setChosen] = createSignal<number>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<RestoreError>();
  /** `quiet`: refresh the list without the loading note, as after a restore that found it out of date */
  const load = (quiet = false) => {
    if (!quiet) setLoaded({ state: "loading" });
    void deps.history(entry.vault, entry.id).then((answer) => {
      setLoaded(answer.ok ? { state: "ready", ...answer.value } : { state: "failed" });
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
        setError(done.error);
        // Not the list that was shown any more: show what the server has now
        if (done.error === "changed") load(true);
        return;
      }
      onRestored(version);
    },
  };
};
type HistoryState = ReturnType<typeof createHistoryState>;

/** What the dialog says while the list is not there: loading (announced), or why it failed, with a way to try again */
const Waiting = (props: { state: HistoryState }) => {
  let status: HTMLDivElement | undefined;
  return (
    <>
      {/* Always there, so the text it gets is announced; empty it is only for a screen reader. It takes the focus the retry button had */}
      <div
        ref={status}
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
              status?.focus();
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
            onChoose={props.state.choose}
          />
          <Show when={props.state.selected()} keyed>
            {(version) => <Contents entry={props.entry} version={version} toasts={props.toasts} />}
          </Show>
          <Show when={props.state.canRestore()}>
            <p class="text-xs text-muted-foreground">{m.history_restore_hint()}</p>
          </Show>
        </Show>
        <Notes withoutKey={list().withoutKey} />
        <ErrorNote error={props.state.saveError()} />
        <Show when={props.state.error() === "changed"}>
          <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
            {m.history_changed()}
          </p>
        </Show>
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
  const state = createHistoryState(props.entry, props.deps, (version) => {
    props.toasts.show(m.history_restored({ time: timeText(version.storedAt) }), "success");
    props.onClose();
  });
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
