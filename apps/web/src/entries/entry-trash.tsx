/**
 * Deleting entries in the open app (issue 176; DESIGN.md, Aufbau): „Löschen …“ in an entry's menu
 * asks first and moves the entry to the trash of its vault; „Papierkorb · N“ under the list opens
 * the trash, where an entry comes back or, after a second question, is deleted for good (P-09).
 * Only for vaults this account may write in: a reader sees neither.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import { TRASH_DAYS } from "@kennwort/client/entries/entry-trash.ts";
import { Button, Dialog, getLocale, Icon, IconButton, m, type Toasts } from "@kennwort/ui";
import { Trash2 } from "@kennwort/ui/icons";
import { createSignal, For, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { type ListFilter, routePath } from "../routes.ts";

/** done: how many of several entries were written all the same */
type Done = { ok: true } | { ok: false; error: SaveError; done?: number };
type Write = (vaultIdText: string, entryIdText: string) => Promise<Done>;
type Many =
  | { ok: true; value: { done: string[]; left: string[] } }
  | { ok: false; error: SaveError };

/** An entry in the trash, as its dialog lists it */
export type TrashedEntry = { id: string; title: string; vault: string; trashedAt: number };

export type TrashDeps = {
  /** What lies in the trash of the vaults this account may write in now */
  trashed: () => TrashedEntry[];
  trashEntry: Write;
  /** Several entries of one vault to its trash, in one step */
  trashEntries: (vaultIdText: string, entryIdTexts: string[]) => Promise<Many>;
  restoreEntry: Write;
  /** Several entries of one vault out of its trash, in one step */
  restoreEntries: (vaultIdText: string, entryIdTexts: string[]) => Promise<Many>;
  purgeEntry: Write;
  vaultName: (id: string) => string;
};

/** The trash a list leads to: a vault's own, every vault's under „Alle Einträge“, else none */
export const trashOf = (entries: readonly TrashedEntry[], filter: ListFilter) =>
  filter.kind === "all"
    ? [...entries]
    : filter.kind === "vault"
      ? entries.filter((entry) => entry.vault === filter.id)
      : [];

const errorText = (error: SaveError) =>
  error === "read-only"
    ? m.trash_error_read_only()
    : error === "rotation-due"
      ? m.trash_error_rotation_due()
      : error === "not-saved"
        ? m.trash_error_not_saved()
        : m.trash_error_unreachable();

/** Why a write did not work; `text` in place of the reason where it was not all or nothing */
export const ErrorNote = (props: { error: SaveError | undefined; text?: string | undefined }) => (
  <Show when={props.error}>
    {(error) => (
      <p role="alert" class="rounded-lg border border-danger px-3 py-2 text-[13px] text-danger">
        {props.text ?? errorText(error())}
      </p>
    )}
  </Show>
);

/** The day the trash deletes an entry for good */
const lastDay = (trashedAt: number) =>
  new Intl.DateTimeFormat(getLocale(), { dateStyle: "medium" }).format(
    (trashedAt + TRASH_DAYS * 24 * 60 * 60) * 1000,
  );

/**
 * A question before something is deleted: „Abbrechen“ is the safe choice and has the focus; the
 * dialog stays open and says why when the write did not work
 */
const Confirm = (props: {
  title: string;
  text: string;
  confirm: string;
  /** Of how many entries, where the question is about several */
  count?: number;
  write: () => Promise<Done>;
  /** done: something was written, if not all */
  onClose: (done: boolean) => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<SaveError>();
  const [some, setSome] = createSignal(0);
  const run = async () => {
    setBusy(true);
    setError(undefined);
    const done = await props.write();
    setBusy(false);
    if (done.ok) return props.onClose(true);
    setSome((before) => before + (done.done ?? 0));
    setError(done.error);
  };
  const partly = () =>
    some() > 0 ? m.trash_partial({ done: some(), count: props.count ?? 0 }) : undefined;
  return (
    <Dialog
      open
      onClose={() => props.onClose(some() > 0)}
      title={props.title}
      description={props.text}
      variant="destructive"
      size="sm"
      role="alertdialog"
      footer={
        <>
          <Button autofocus onClick={() => props.onClose(some() > 0)}>
            {m.ui_cancel()}
          </Button>
          <Button variant="danger" disabled={busy()} onClick={() => void run()}>
            {props.confirm}
          </Button>
        </>
      }
    >
      <ErrorNote error={error()} text={partly()} />
    </Dialog>
  );
};

const TrashRow = (props: {
  entry: TrashedEntry;
  deps: TrashDeps;
  onError: (error: SaveError | undefined) => void;
  onPurge: () => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const restore = async () => {
    setBusy(true);
    props.onError(undefined);
    const done = await props.deps.restoreEntry(props.entry.vault, props.entry.id);
    setBusy(false);
    if (!done.ok) props.onError(done.error);
  };
  return (
    <li class="flex items-center gap-2 px-3.5 py-2">
      <div class="grid min-w-0 flex-1 gap-0.5">
        <span class="truncate font-medium">{props.entry.title}</span>
        <span class="truncate text-xs text-muted-foreground">
          {m.trash_item_until({
            vault: props.deps.vaultName(props.entry.vault),
            date: lastDay(props.entry.trashedAt),
          })}
        </span>
      </div>
      <Button
        size="sm"
        class="h-11 md:h-7"
        disabled={busy()}
        aria-label={m.trash_restore_of({ title: props.entry.title })}
        onClick={() => void restore()}
      >
        {m.trash_restore()}
      </Button>
      <IconButton
        label={m.trash_purge_of({ title: props.entry.title })}
        class="size-11 text-danger md:size-7"
        disabled={busy()}
        onClick={() => props.onPurge()}
      >
        <Icon icon={Trash2} />
      </IconButton>
    </li>
  );
};

const TrashDialog = (props: { entries: TrashedEntry[]; deps: TrashDeps; onClose: () => void }) => {
  const [error, setError] = createSignal<SaveError>();
  const [purging, setPurging] = createSignal<TrashedEntry>();
  return (
    <Dialog
      open
      onClose={props.onClose}
      title={m.trash_title()}
      description={m.trash_intro({ days: TRASH_DAYS })}
    >
      <ErrorNote error={error()} />
      <Show
        when={props.entries.length > 0}
        fallback={
          <p class="rounded-xl border border-dashed border-border px-4 py-8 text-center text-muted-foreground">
            {m.trash_empty()}
          </p>
        }
      >
        <ul
          aria-label={m.trash_title()}
          class="grid divide-y divide-border rounded-xl border border-border"
        >
          <For each={props.entries}>
            {(entry) => (
              <TrashRow
                entry={entry}
                deps={props.deps}
                onError={setError}
                onPurge={() => setPurging(entry)}
              />
            )}
          </For>
        </ul>
      </Show>
      <Show when={purging()} keyed>
        {(entry) => (
          <Confirm
            title={m.trash_purge_title({ title: entry.title })}
            text={m.trash_purge_text()}
            confirm={m.trash_purge_confirm()}
            write={() => props.deps.purgeEntry(entry.vault, entry.id)}
            onClose={() => setPurging(undefined)}
          />
        )}
      </Show>
    </Dialog>
  );
};

/**
 * Each vault's entries among these to its trash or back. Done when every vault took all of them;
 * else the first failure, or "not-saved" for an entry a vault did not take, and how many it took
 */
const writeAll = async (
  write: TrashDeps["trashEntries"],
  entries: readonly ShownEntry[],
  done: Set<string>,
): Promise<Done> => {
  const byVault = Map.groupBy(entries, (entry) => entry.vault);
  const results = await Promise.all(
    [...byVault].map(([vault, inVault]) =>
      write(
        vault,
        inVault.map((entry) => entry.id),
      ),
    ),
  );
  const before = done.size;
  for (const result of results) if (result.ok) for (const id of result.value.done) done.add(id);
  const failed = results.find((result) => !result.ok);
  const left = results.some((result) => result.ok && result.value.left.length > 0);
  if (!failed && !left) return { ok: true };
  return { ok: false, error: failed?.error ?? "not-saved", done: done.size - before };
};

/** Says what is in the trash now, and takes back exactly that on „Rückgängig“ (#326) */
const createTold = (deps: TrashDeps, toasts: Toasts) => {
  const undo = async (entries: readonly ShownEntry[]) => {
    const [first] = entries;
    const count = entries.length;
    const back = await writeAll(deps.restoreEntries, entries, new Set());
    if (back.ok)
      return toasts.show(
        count === 1 && first
          ? m.trash_restored_one({ title: first.title })
          : m.trash_restored_many({ count }),
        "success",
      );
    const done = back.done ?? 0;
    toasts.show(
      done > 0 ? m.trash_restored_partial({ done, count }) : errorText(back.error),
      "danger",
    );
  };
  return (entries: readonly ShownEntry[]) => {
    const [first] = entries;
    if (!first) return;
    const text =
      entries.length === 1
        ? m.trash_done_one({ title: first.title })
        : m.trash_done_many({ count: entries.length });
    toasts.show(text, "success", undefined, { label: m.ui_undo(), run: () => void undo(entries) });
  };
};

export const createTrash = (deps: TrashDeps, nav: Navigation, toasts: Toasts) => {
  const tell = createTold(deps, toasts);
  const [deleting, setDeleting] = createSignal<ShownEntry>();
  const [deletingMany, setDeletingMany] = createSignal<ShownEntry[]>();
  const [shown, setShown] = createSignal<ListFilter>();
  /** The entry is in no list any more: back to the list it was opened from */
  const leaveEntry = (gone = (_id: string) => true) => {
    const route = nav.route();
    if (route.page === "entries" && route.entry && gone(route.entry))
      nav.go(routePath({ page: "entries", filter: route.filter }));
  };
  return {
    startDelete: (entry: ShownEntry) => setDeleting(entry),
    /** The same question for several entries chosen in the list */
    startDeleteMany: (entries: ShownEntry[]) => {
      const [only] = entries;
      // One entry is asked about by its name
      if (entries.length === 1 && only) setDeleting(only);
      else setDeletingMany(entries);
    },
    /** How many entries the trash of a list holds; the list links to it only when it holds any */
    count: (filter: ListFilter) => trashOf(deps.trashed(), filter).length,
    /** How many the trash of every vault holds */
    total: () => deps.trashed().length,
    open: (filter: ListFilter) => setShown(filter),
    dialogs: () => (
      <>
        <Show when={deleting()} keyed>
          {(entry) => (
            <Confirm
              title={m.trash_delete_title({ title: entry.title })}
              text={m.trash_delete_text({ vault: deps.vaultName(entry.vault), days: TRASH_DAYS })}
              confirm={m.trash_delete_confirm()}
              write={() => deps.trashEntry(entry.vault, entry.id)}
              onClose={(done) => {
                setDeleting(undefined);
                if (!done) return;
                leaveEntry();
                tell([entry]);
              }}
            />
          )}
        </Show>
        <Show when={deletingMany()} keyed>
          {(entries) => {
            const done = new Set<string>();
            return (
              <Confirm
                title={m.trash_delete_many_title({ count: entries.length })}
                text={m.trash_delete_many_text({ days: TRASH_DAYS })}
                confirm={m.trash_delete_confirm()}
                count={entries.length}
                // The question stays open while some are left; asking again sends only those
                write={() => writeAll(deps.trashEntries, entries, done)}
                onClose={() => {
                  setDeletingMany(undefined);
                  leaveEntry((id) => done.has(id));
                  tell(entries.filter((entry) => done.has(entry.id)));
                }}
              />
            );
          }}
        </Show>
        <Show when={shown()} keyed>
          {(filter) => (
            <TrashDialog
              entries={trashOf(deps.trashed(), filter)}
              deps={deps}
              onClose={() => setShown(undefined)}
            />
          )}
        </Show>
      </>
    ),
  };
};
