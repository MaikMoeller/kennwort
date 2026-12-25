/**
 * A new entry or a change to one (K-306 parts 1, 2 and 5), inline in the entry's pane instead of a
 * dialog (DESIGN.md, Eintrag bearbeiten): for a new entry the vault (only vaults this account may
 * edit in) and the type; the title, the type's fields and the owner's own, which can be added,
 * renamed and removed, and the tags. A sticky bar holds „Abbrechen“ and „Speichern“; Esc cancels,
 * Ctrl or Cmd+Enter saves, and leaving with unsaved changes asks first.
 */

import { entryMark } from "@kennwort/client/entries/entry-icon.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import { type EntryType, typeChoices, typeLabel } from "@kennwort/client/entries/entry-types.ts";
import { encodeBytes } from "@kennwort/core";
import { randomBytes } from "@kennwort/crypto";
import { Badge, Button, cn, Icon, Input, limitText, Mark, m } from "@kennwort/ui";
import { Plus } from "@kennwort/ui/icons";
import { createEffect, createSignal, createUniqueId, For, onSettled, Show } from "solid-js";
import { paneGridClass, paneMainClass, sectionTitleClass } from "../frame/pane-layout.ts";
import { Choice } from "./choice.tsx";
import { DiscardDialog } from "./entry-discard.tsx";
import { FieldValue, OwnField } from "./entry-fields.tsx";
import { type EntryInput, type InputField, withType } from "./entry-input.ts";
import { TagsInput } from "./entry-tags.tsx";
import { createTarget, TargetChoice, type TargetVault } from "./target-vault.tsx";

/** `gone`: the entry changed here, or its vault, is not there any more */
type EditorError = SaveError | "gone";
type Saved = { ok: true; value: string } | { ok: false; error: EditorError };
/** Set before a link leaves the page; returns its removal (Navigation.setGuard) */
export type EditorGuard = (check: (proceed: () => void) => boolean) => () => void;

const errorText = (error: EditorError) =>
  error === "gone"
    ? m.entry_editor_gone()
    : error === "read-only"
      ? m.entry_editor_read_only()
      : error === "rotation-due"
        ? m.entry_editor_rotation_due()
        : error === "unreachable"
          ? m.entry_editor_unreachable()
          : (limitText(error) ?? m.entry_editor_failed());

const newOwnField = (): InputField => ({
  id: `c-${encodeBytes(randomBytes(9))}`,
  name: "",
  value: "",
  kind: "text",
  own: true,
  added: true,
});

/** Esc outside a nested dialog cancels; Ctrl or Cmd+Enter saves, also from a text area */
const editorKeys = (event: KeyboardEvent, cancel: () => void) => {
  const inDialog = (event.target as Element | null)?.closest("dialog");
  if (event.defaultPrevented || inDialog) return;
  if (event.key === "Escape") {
    event.preventDefault();
    cancel();
  } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    (event.currentTarget as HTMLFormElement).requestSubmit();
  }
};

/**
 * Leaving the editor: at once without changes, else after the question; a link elsewhere in the
 * app asks the same through the navigation's guard, closing the tab through the browser's own
 */
const createLeaving = (opts: {
  changed: () => boolean;
  onClose: (savedId?: string) => void;
  guard: EditorGuard | undefined;
}) => {
  const [asking, setAsking] = createSignal<() => void>();
  let release = () => {};
  const close = (savedId?: string) => {
    release();
    opts.onClose(savedId);
  };
  const leave = (then: () => void) => {
    if (!opts.changed()) return then();
    setAsking(() => then);
  };
  onSettled(() => {
    release =
      opts.guard?.((proceed) => {
        if (!opts.changed()) {
          close();
          return false;
        }
        setAsking(() => () => {
          close();
          proceed();
        });
        return true;
      }) ?? (() => {});
    const unload = (event: BeforeUnloadEvent) => {
      if (opts.changed()) event.preventDefault();
    };
    addEventListener("beforeunload", unload);
    return () => {
      release();
      removeEventListener("beforeunload", unload);
    };
  });
  return { asking, setAsking, leave, close };
};

/**
 * Saving from the form: one try at a time and none offline, where the app's notice „Offline – nur
 * lesen“ is the one message (issue 199); the form's own would say the same a second time
 */
const createSaving = (opts: {
  offline: () => boolean;
  save: () => Promise<Saved>;
  onSaved: (id: string) => void;
}) => {
  const [failed, setFailed] = createSignal<EditorError>();
  const [busy, setBusy] = createSignal(false);
  // Back online that try is history: its message must not come up now that the server answers
  createEffect(opts.offline, (offline) => {
    if (!offline) setFailed((e) => (e === "unreachable" ? undefined : e));
  });
  return {
    locked: () => busy() || opts.offline(),
    error: () => (opts.offline() && failed() === "unreachable" ? undefined : failed()),
    run: async () => {
      if (busy() || opts.offline()) return;
      setFailed(undefined);
      setBusy(true);
      const saved = await opts.save();
      setBusy(false);
      if (saved.ok) opts.onSaved(saved.value);
      else setFailed(saved.error);
    },
  };
};

/**
 * The body of an editor section: the rows of the entry's cards (frame, dividers, muted labels),
 * so that reading and editing an entry look alike
 */
const sectionBodyClass =
  "divide-y divide-border rounded-xl border border-border *:px-4 *:py-3 [&_label]:text-muted-foreground [&_legend]:text-muted-foreground";

/** The fields of the entry: the type's, then the owner's own, and a way to add one */
const FieldsPanel = (props: {
  id: string;
  fields: InputField[];
  update: (change: (now: EntryInput) => EntryInput) => void;
}) => {
  const setField = (field: InputField) =>
    props.update((now) => ({
      ...now,
      fields: now.fields.map((f) => (f.id === field.id ? field : f)),
    }));
  const remove = (id: string) =>
    props.update((now) => ({ ...now, fields: now.fields.filter((f) => f.id !== id) }));
  return (
    <section class="grid gap-1" aria-labelledby={props.id}>
      <h2 id={props.id} class={sectionTitleClass}>
        {m.entry_editor_fields()}
      </h2>
      <div class={sectionBodyClass}>
        <For each={props.fields} keyed={(f) => f.id}>
          {(field) => (
            <Show
              when={field().own}
              fallback={
                <FieldValue
                  field={field()}
                  label={field().name}
                  onValue={(value) => setField({ ...field(), value })}
                />
              }
            >
              <OwnField field={field()} onChange={setField} onRemove={() => remove(field().id)} />
            </Show>
          )}
        </For>
        <Button
          type="button"
          variant="ghost"
          class="w-fit"
          onClick={() =>
            props.update((now) => ({ ...now, fields: [...now.fields, newOwnField()] }))
          }
        >
          <Icon icon={Plus} /> {m.entry_editor_add_field()}
        </Button>
      </div>
      <p class="text-xs text-muted-foreground">{m.file_editor_hint()}</p>
    </section>
  );
};

/** The sticky bar at the bottom of the pane: whether something is unsaved, cancel and save */
const ActionBar = (props: { unsaved: boolean; locked: boolean; onCancel: () => void }) => (
  <div class="sticky bottom-0 mt-auto border-t border-border bg-background/95 backdrop-blur">
    <div class={cn(paneGridClass, "py-3 md:py-3")}>
      <div class="flex w-full items-center gap-2">
        <Show when={props.unsaved}>
          <Badge tone="warning">{m.entry_editor_unsaved()}</Badge>
        </Show>
        <Button class="ml-auto h-11 md:h-8" onClick={() => props.onCancel()}>
          {m.entry_editor_cancel()}
        </Button>
        {/* Locked it still takes the tap that would hit it: a tap must not fall through to what lies
            under the bar, and a test can tell that the offline notice does not cover it */}
        <Button
          type="submit"
          variant="primary"
          class="h-11 disabled:pointer-events-auto! md:h-8"
          disabled={props.locked}
        >
          {m.entry_editor_save()}
        </Button>
      </div>
    </div>
  </div>
);

export const EntryEditor = (props: {
  title: string;
  initial: EntryInput;
  /** The vaults to choose from for a new entry; none for a change, whose type stays */
  vaults?: TargetVault[] | undefined;
  /** The vault on screen: a new entry goes there, or where the user says if it cannot */
  opened?: string | undefined;
  /** The vaults still load: having none to choose from says nothing yet */
  loading?: boolean | undefined;
  onSave: (input: EntryInput, vaultIdText: string | undefined) => Promise<Saved>;
  onClose: (savedId?: string) => void;
  /** Holds a link back while there are unsaved changes */
  guard?: EditorGuard | undefined;
  /**
   * The app reads from its offline copy and says so (offline-notice.tsx): nothing is saved until
   * the server answers again, and what was typed stays (issue 199)
   */
  offline?: boolean | undefined;
}) => {
  const titleId = createUniqueId();
  const [input, setInput] = createSignal(props.initial);
  // A plain mirror: Solid 2 hands back the old value until the next flush, and quick changes to
  // two fields must build on each other
  let latest = props.initial;
  const started = JSON.stringify(props.initial);
  const update = (change: (now: EntryInput) => EntryInput) => {
    latest = change(latest);
    setInput(latest);
  };
  const target = createTarget(
    () => props.vaults ?? [],
    () => props.opened,
    () => props.loading === true,
  );
  const { asking, setAsking, leave, close } = createLeaving({
    changed: () => target.chosen() || JSON.stringify(latest) !== started,
    onClose: (savedId) => props.onClose(savedId),
    guard: props.guard,
  });
  const saving = createSaving({
    offline: () => props.offline === true,
    save: () => props.onSave(latest, props.vaults ? target.id() : undefined),
    onSaved: close,
  });
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (latest.title.trim() && (!props.vaults || target.id())) void saving.run();
  };
  return (
    <>
      <form
        aria-labelledby={titleId}
        class="flex min-h-full flex-col"
        onSubmit={submit}
        onKeyDown={(event) => editorKeys(event, () => leave(() => close()))}
      >
        <div class={paneGridClass}>
          <div class={paneMainClass}>
            <div class="flex items-center gap-3">
              <span class="grid size-12 shrink-0 place-items-center rounded-xl border border-border md:size-10">
                <Mark mark={entryMark(input())} size={22} class="text-[22px] md:text-lg" />
              </span>
              <div class="grid min-w-0 flex-1 gap-0.5">
                <h1 id={titleId} class="truncate text-[22px] font-semibold md:text-lg">
                  {props.title}
                </h1>
                {/* Only where there is a keyboard, like the search's shortcut: from md */}
                <p class="hidden truncate text-xs text-muted-foreground md:block">
                  {m.entry_editor_keys()}
                </p>
              </div>
            </div>
            <section class="grid gap-1" aria-label={m.entry_editor_basics()}>
              <h2 class={sectionTitleClass}>{m.entry_editor_basics()}</h2>
              <div class={sectionBodyClass}>
                <Show when={props.vaults}>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <TargetChoice
                      label={m.entry_editor_vault()}
                      target={target}
                      none={m.entry_editor_no_vault()}
                    />
                    <Choice
                      label={m.entry_editor_type()}
                      value={input().type}
                      options={typeChoices(input().type).map((t) => ({
                        value: t,
                        label: typeLabel(t),
                      }))}
                      onChange={(type) => update((now) => withType(now, type as EntryType))}
                    />
                  </div>
                </Show>
                <Input
                  label={m.entry_editor_title()}
                  value={input().title}
                  required
                  onInput={(event) =>
                    update((now) => ({ ...now, title: event.currentTarget.value }))
                  }
                />
              </div>
            </section>
            <FieldsPanel id={`${titleId}-fields`} fields={input().fields} update={update} />
            <section class={sectionBodyClass}>
              <TagsInput
                tags={input().tags}
                onChange={(tags) => update((now) => ({ ...now, tags }))}
              />
            </section>
            <Show when={saving.error()}>
              {(e) => (
                <p
                  class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger"
                  role="alert"
                >
                  {errorText(e())}
                </p>
              )}
            </Show>
          </div>
        </div>
        <ActionBar
          unsaved={JSON.stringify(input()) !== started || target.chosen()}
          locked={saving.locked()}
          onCancel={() => leave(() => close())}
        />
      </form>
      <Show when={asking()}>
        {(then) => (
          <DiscardDialog
            open
            onKeep={() => setAsking(undefined)}
            onDiscard={() => {
              setAsking(undefined);
              then()();
            }}
          />
        )}
      </Show>
    </>
  );
};
