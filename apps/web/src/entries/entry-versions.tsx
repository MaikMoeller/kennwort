/**
 * The history of an entry in the open app (issue #194; DESIGN.md, Aufbau): „Frühere Stände …“ in the
 * entry's menu lists every version this device could check, with the server's time and the person
 * who signed it; one can be looked at, its secret fields covered until revealed, and, for whoever
 * may write in the vault, written again as the next version. A version that did not pass the
 * checks of a sync is not in the list (entry-versions.ts in the client).
 */
import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { OpenVersion } from "@kennwort/client/entries/entry-versions.ts";
import { saveErrorText } from "@kennwort/client/entries/save-error-text.ts";
import { EXPIRES_FIELD } from "@kennwort/core";
import { Button, Dialog, getLocale, m, type Toasts } from "@kennwort/ui";
import { createSignal, For, Show } from "solid-js";
import { Field } from "../frame/secret-field.tsx";
import { ErrorNote } from "./entry-trash.tsx";
import { createHistoryState, type HistoryDeps, type HistoryState } from "./entry-versions-state.ts";
import { shownDay } from "./expiry-text.ts";

export type { HistoryDeps };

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
      <p class="px-4 py-2 text-[13px] font-medium wrap-anywhere">{props.version.content.title}</p>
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
    name: personName(version.author) ?? m.history_unknown_name(),
  });

/** One row's text, wrapped where it is long: cut short, the person who signed could be lost, and that is the point */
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
        <li class="first:*:rounded-t-xl last:*:rounded-b-xl">
          <button
            type="button"
            aria-pressed={props.selected === version ? "true" : "false"}
            disabled={props.locked}
            class="group flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left text-[13px] enabled:hover:bg-accent aria-pressed:bg-accent aria-pressed:ring-2 aria-pressed:ring-foreground/60 aria-pressed:ring-inset focus-visible:-outline-offset-2 disabled:opacity-60 disabled:aria-pressed:opacity-100"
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
const Notes = (props: { withoutKey: number; timed: boolean }) => (
  <>
    <Show when={props.withoutKey > 0}>
      <p class="text-xs text-muted-foreground">
        {props.withoutKey === 1
          ? m.history_without_key_one()
          : m.history_without_key_many({ count: props.withoutKey })}
      </p>
    </Show>
    <Show when={props.timed}>
      <p class="text-xs text-muted-foreground">{m.history_server_time()}</p>
    </Show>
  </>
);

/** A note the focus is put on by code: it shows where it is, as every focusable thing does */
const FOCUS_NOTE =
  "rounded-lg outline-none focus-visible:ring-[3px] focus-visible:ring-foreground/25";

/** What the dialog says while the list is not there: loading (announced), or why it failed, with a way to try again */
const Waiting = (props: { state: HistoryState }) => (
  <>
    {/* Always there, so the text it gets is announced: loading, then that the list is there. Only the loading is for the eye. It takes the focus the retry button had */}
    <div
      ref={props.state.setStatus}
      role="status"
      tabindex="-1"
      class={`text-[13px] text-muted-foreground ${FOCUS_NOTE} ${props.state.loaded().state === "loading" ? "" : "sr-only"}`}
    >
      <Show when={props.state.loaded().state === "loading"}>{m.history_loading()}</Show>
      <Show when={props.state.loaded().state === "ready"}>{m.history_ready()}</Show>
    </div>
    <Show when={props.state.loaded().state === "failed"}>
      <div ref={props.state.setFailed} class="grid justify-items-start gap-2">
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
          fallback={
            <p
              ref={props.state.setList}
              tabindex="-1"
              class={`text-[13px] text-muted-foreground ${FOCUS_NOTE}`}
            >
              {m.history_empty()}
            </p>
          }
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
          <Show
            when={
              props.entry.editable !== false &&
              !props.state.canRestore() &&
              list().versions.length > 1
            }
          >
            <p class="text-xs text-muted-foreground">{m.history_pick_older()}</p>
          </Show>
          <Show when={props.entry.editable === false}>
            <p class="text-xs text-muted-foreground">
              {props.entry.rotationDue ? m.history_rotation_due() : m.history_read_only()}
            </p>
          </Show>
        </Show>
        <Notes
          withoutKey={list().withoutKey}
          timed={list().versions.some((v) => v.storedAt !== undefined)}
        />
        <ErrorNote error={props.state.saveError()} />
        <Show when={props.state.error() === "changed"}>
          <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
            {m.history_changed()}
          </p>
        </Show>
        {/* The version now looked at, said once more where the cards change under the finger or the cursor */}
        <p aria-live="polite" class="sr-only">
          {props.state.selected() ? contentText(props.state.selected()?.storedAt) : ""}
        </p>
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
                ref={state.setRestoreButton}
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
