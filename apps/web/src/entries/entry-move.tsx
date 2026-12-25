/**
 * Moving entries to another vault in the open app (issue 176): asks for the target among the vaults
 * this account may write in, and says what a move means: sealed anew there, deleted for good here,
 * shares and labels gone. Loaded apart from the start file (parts.ts), opened by move-wiring.tsx.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { Moved } from "@kennwort/client/entries/entry-move.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import type { FileMoveError } from "@kennwort/client/entries/move-files.ts";
import { Button, Dialog, DialogFooter, m } from "@kennwort/ui";
import { createSignal, For, flush, onCleanup, Show } from "solid-js";
import { ErrorNote } from "./entry-trash.tsx";
import { createTarget, TargetChoice, type TargetVault } from "./target-vault.tsx";

type MoveResult = { ok: true; value: Moved } | { ok: false; error: SaveError };
/** How the person sees attached files go along, and ends it (#195) */
export type MoveWatch = { signal: AbortSignal; onFile: (name: string) => void };
export type MoveDeps = {
  /** The vaults this account may write in now */
  targets: () => TargetVault[];
  moveEntries: (
    from: string,
    entryIds: string[],
    to: string,
    watch?: MoveWatch,
  ) => Promise<MoveResult>;
};
/** Every move made, what did not move, is in both vaults now or was gone meanwhile, and the first failure of a vault */
export type MoveOutcome = Moved & { error?: SaveError };

/** Where these entries can go: a vault to write in that not all of them are in already */
export const targetsFor = (entries: readonly ShownEntry[], vaults: MoveDeps["targets"]) =>
  vaults().filter((vault) => entries.some((entry) => entry.vault !== vault.idText));

const addTo = (all: MoveOutcome, more: Moved) => {
  all.moved.push(...more.moved);
  all.notMoved.push(...more.notMoved);
  all.notDeleted.push(...more.notDeleted);
  all.gone.push(...more.gone);
  if (more.withoutFiles) all.withoutFiles = [...(all.withoutFiles ?? []), ...more.withoutFiles];
  if (more.filesLeft) all.filesLeft = [...(all.filesLeft ?? []), ...more.filesLeft];
};
/** Whether entries wait here that may be in no vault any more */
const holdsLast = (outcome: MoveOutcome) => outcome.filesLeft?.some((one) => one.again) === true;
/** The outcome after another try with what may be the last of its entries */
const triedAgain = async (outcome: MoveOutcome): Promise<MoveOutcome> => {
  const { filesLeft = [], ...rest } = outcome;
  const waiting = filesLeft.filter((one) => one.again).map((one) => one.id);
  const all: MoveOutcome = {
    ...rest,
    moved: [...rest.moved],
    notDeleted: [...rest.notDeleted],
    gone: [...rest.gone],
    notMoved: rest.notMoved.filter((id) => !waiting.includes(id)),
  };
  const others = filesLeft.filter((one) => !one.again);
  if (others.length > 0) all.filesLeft = others;
  for (const one of filesLeft) if (one.again) addTo(all, await one.again());
  return all;
};

/**
 * Moves each vault's entries among these to the target, one vault after the other; what is in the
 * target already stays. A vault that fails leaves its entries where they are, and the next goes on.
 */
export const moveAll = async (
  deps: MoveDeps,
  entries: readonly ShownEntry[],
  to: string,
  watch?: MoveWatch,
): Promise<MoveOutcome> => {
  const elsewhere = entries.filter((entry) => entry.vault !== to);
  const all: MoveOutcome = { moved: [], notMoved: [], notDeleted: [], gone: [] };
  for (const [from, inVault] of Map.groupBy(elsewhere, (entry) => entry.vault)) {
    const ids = inVault.map((entry) => entry.id);
    if (watch?.signal.aborted) {
      all.notMoved.push(...ids);
      continue;
    }
    const done = await deps.moveEntries(from, ids, to, ...(watch ? [watch] : []));
    if (!done.ok) {
      all.notMoved.push(...ids);
      all.error ??= done.error;
      continue;
    }
    addTo(all, done.value);
  }
  return all;
};

/** The titles of these entries, quoted, in the order the person chose them */
const titlesOf = (entries: readonly ShownEntry[], ids: readonly string[]) =>
  entries
    .filter((entry) => ids.includes(entry.id))
    .map((entry) => m.move_quoted({ title: entry.title }))
    .join(", ");

/** Why entries stayed that could not take their files along; any other reason needs no words */
const FILES_LEFT: Partial<Record<FileMoveError, (titles: { titles: string }) => string>> = {
  unreachable: m.move_files_unreachable,
  "no-room": m.move_files_no_room,
  unreadable: m.move_files_unreadable,
  changed: m.move_files_changed,
  last: m.move_files_last,
  "target-changed": m.move_files_target_changed,
};
/** A sentence for each such reason with the entries it kept, and the entries it explains */
const filesReport = (entries: readonly ShownEntry[], { filesLeft = [] }: MoveOutcome) => {
  const told = filesLeft.filter((one) => FILES_LEFT[one.error]);
  const texts = [...Map.groupBy(told, (one) => one.error)].flatMap(([error, left]) => {
    const ids = left.map((one) => one.id);
    return FILES_LEFT[error]?.({ titles: titlesOf(entries, ids) }) ?? [];
  });
  return { texts, ids: told.map((one) => one.id) };
};

/** Where to look for what a move that broke off could not take back: a sentence for each place */
const copiesReport = (
  entries: readonly ShownEntry[],
  { filesLeft = [] }: MoveOutcome,
  vault: string,
) =>
  [...Map.groupBy(filesLeft, (one) => one.copy?.in)].flatMap(([place, left]) => {
    if (!place) return [];
    const titles = titlesOf(
      entries,
      left.map((one) => one.id),
    );
    return place === "trash"
      ? m.move_copy_trash({ vault, titles })
      : m.move_copy_vault({ vault, titles });
  });

/** What a move that worked in part did: what is in both vaults now, what stayed, what was gone */
const MoveReport = (props: {
  entries: ShownEntry[];
  outcome: MoveOutcome;
  /** The target's name */
  vault: string;
  busy: boolean;
  onAgain: () => void;
  onClose: () => void;
}) => {
  const files = () => filesReport(props.entries, props.outcome);
  const rest = () => props.outcome.notMoved.filter((id) => !files().ids.includes(id));
  return (
    <>
      <div role="status" class="grid gap-2">
        <Show when={props.outcome.notDeleted.length > 0}>
          <p>{m.move_not_deleted({ titles: titlesOf(props.entries, props.outcome.notDeleted) })}</p>
        </Show>
        <Show when={rest().length > 0}>
          <p>{m.move_not_moved({ titles: titlesOf(props.entries, rest()) })}</p>
        </Show>
        <Show when={props.outcome.gone.length > 0}>
          <p>{m.move_gone({ titles: titlesOf(props.entries, props.outcome.gone) })}</p>
        </Show>
        <Show when={props.outcome.withoutFiles}>
          {(ids) => <p>{m.move_files_gone({ titles: titlesOf(props.entries, ids()) })}</p>}
        </Show>
        <For each={[...files().texts, ...copiesReport(props.entries, props.outcome, props.vault)]}>
          {(text) => <p>{text}</p>}
        </For>
      </div>
      <DialogFooter>
        <Show
          when={holdsLast(props.outcome)}
          fallback={
            <Button variant="primary" onClick={() => props.onClose()}>
              {m.ui_close()}
            </Button>
          }
        >
          <Button disabled={props.busy} onClick={() => props.onClose()}>
            {m.move_close_anyway()}
          </Button>
          <Button variant="primary" disabled={props.busy} onClick={() => props.onAgain()}>
            {m.move_again()}
          </Button>
        </Show>
      </DialogFooter>
    </>
  );
};

const MoveForm = (props: {
  targets: TargetVault[];
  busy: boolean;
  /** The file on its way to the target, by name */
  file: string | undefined;
  /** Ended by the person, and not through with taking back what is there */
  stopping: boolean;
  error: SaveError | undefined;
  onSubmit: (to: string) => void;
  onCancel: () => void;
}) => {
  const target = createTarget(() => props.targets);
  return (
    <form
      class="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const to = target.id();
        if (to) props.onSubmit(to);
      }}
    >
      <TargetChoice label={m.move_target()} target={target} none={m.move_no_vault()} />
      {/* Nothing was sent to the old vault when the target did not answer: it may have the entry */}
      <ErrorNote
        error={props.error}
        text={props.error === "unreachable" ? m.move_error_unreachable() : undefined}
      />
      <p role="status" class="text-[13px] text-muted-foreground wrap-anywhere empty:hidden">
        {props.stopping
          ? m.move_stopping()
          : props.file === undefined
            ? ""
            : m.move_file_progress({ name: props.file })}
      </p>
      <DialogFooter>
        <Button disabled={props.stopping} onClick={() => props.onCancel()}>
          {m.ui_cancel()}
        </Button>
        <Button type="submit" variant="primary" disabled={props.busy || target.id() === ""}>
          {m.move_confirm()}
        </Button>
      </DialogFooter>
    </form>
  );
};

/**
 * Asks for the target and moves. Nothing moved: the form stays and says why. All of it moved and
 * deleted: closed. Some of it: the dialog says what is in both vaults now, did not move
 * or was gone.
 */
export const MoveDialog = (props: {
  entries: ShownEntry[];
  deps: MoveDeps;
  onClose: (moved?: { to: string; value: Moved }) => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<SaveError>();
  const [partly, setPartly] = createSignal<{ to: string; value: MoveOutcome; vault: string }>();
  const [stopping, setStopping] = createSignal(false);
  const [file, setFile] = createSignal<string>();
  const stop = new AbortController();
  const screen = { open: true };
  // Gone or locked: files on their way end, and their entry stays where it was
  onCleanup(() => {
    screen.open = false;
    stop.abort();
  });
  const [shown, setShown] = createSignal(true);
  const cancel = () => {
    if (file() === undefined) return props.onClose();
    setStopping(true);
    stop.abort();
  };
  /**
   * Esc and × have closed the dialog already. With files on their way it comes back until it can
   * say what became of them, and with what may be the last of an entry until a button is pressed.
   */
  const closed = () => {
    const outcome = partly();
    if (outcome ? !holdsLast(outcome.value) : file() === undefined) return props.onClose(outcome);
    if (!outcome) cancel();
    setShown(false);
    flush();
    setShown(true);
  };
  const again = async () => {
    const before = partly();
    if (!before) return;
    setBusy(true);
    const value = await triedAgain(before.value);
    setBusy(false);
    setPartly({ ...before, value });
  };
  const submit = async (to: string) => {
    // Read now: the vault may be gone from the list once the move ends
    const vault = props.deps.targets().find((one) => one.idText === to)?.name ?? "";
    setBusy(true);
    setError(undefined);
    const done = await moveAll(props.deps, props.entries, to, {
      signal: stop.signal,
      onFile: setFile,
    });
    setBusy(false);
    setFile(undefined);
    // Ended by the person before anything moved: there is nothing to tell
    const { moved, notMoved, notDeleted, gone } = done;
    const copies = done.filesLeft?.some((one) => one.copy);
    if (moved.length === 0 && stop.signal.aborted && !copies && !holdsLast(done))
      return screen.open ? props.onClose() : undefined;
    const told = copies || filesReport(props.entries, done).ids.length > 0;
    if (moved.length === 0 && !told) return setError(done.error ?? "not-saved");
    const whole = notMoved.length + notDeleted.length + gone.length === 0;
    if (!whole) return setPartly({ to, value: done, vault });
    props.onClose({ to, value: done });
  };
  const [first] = props.entries;
  return (
    <Dialog
      open={shown()}
      onClose={closed}
      title={
        props.entries.length === 1 && first
          ? m.move_title_one({ title: first.title })
          : m.move_title_many({ count: props.entries.length })
      }
      description={m.move_intro()}
    >
      <Show
        when={partly()}
        fallback={
          <MoveForm
            targets={targetsFor(props.entries, props.deps.targets)}
            busy={busy()}
            file={file()}
            stopping={stopping()}
            error={error()}
            onSubmit={(to) => void submit(to)}
            onCancel={cancel}
          />
        }
      >
        {(moved) => (
          <MoveReport
            entries={props.entries}
            outcome={moved().value}
            vault={moved().vault}
            busy={busy()}
            onAgain={() => void again()}
            onClose={() => props.onClose(moved())}
          />
        )}
      </Show>
    </Dialog>
  );
};
