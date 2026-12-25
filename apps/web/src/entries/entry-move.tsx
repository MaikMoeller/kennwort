/**
 * Moving entries to another vault in the open app (issue 176): „Verschieben …“ in an entry's menu
 * or for the entries chosen in the list asks for the target among the vaults this account may write
 * in, and says what a move means: sealed anew there, deleted for good here, shares and labels gone.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { Moved } from "@kennwort/client/entries/entry-move.ts";
import type { SaveError } from "@kennwort/client/entries/entry-store.ts";
import { Button, Dialog, DialogFooter, m } from "@kennwort/ui";
import { createSignal, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import { routePath } from "../routes.ts";
import { ErrorNote } from "./entry-trash.tsx";
import { createTarget, TargetChoice, type TargetVault } from "./target-vault.tsx";

type MoveResult = { ok: true; value: Moved } | { ok: false; error: SaveError };
export type MoveDeps = {
  /** The vaults this account may write in now */
  targets: () => TargetVault[];
  moveEntries: (from: string, entryIds: string[], to: string) => Promise<MoveResult>;
};
/** Every move made, what did not move, is in both vaults now or was gone meanwhile, and the first failure of a vault */
export type MoveOutcome = Moved & { error?: SaveError };

/** Where these entries can go: a vault to write in that not all of them are in already */
export const targetsFor = (entries: readonly ShownEntry[], vaults: MoveDeps["targets"]) =>
  vaults().filter((vault) => entries.some((entry) => entry.vault !== vault.idText));

/**
 * Moves each vault's entries among these to the target, one vault after the other; what is in the
 * target already stays. A vault that fails leaves its entries where they are, and the next goes on.
 */
export const moveAll = async (
  deps: MoveDeps,
  entries: readonly ShownEntry[],
  to: string,
): Promise<MoveOutcome> => {
  const elsewhere = entries.filter((entry) => entry.vault !== to);
  const all: MoveOutcome = { moved: [], notMoved: [], notDeleted: [], gone: [] };
  for (const [from, inVault] of Map.groupBy(elsewhere, (entry) => entry.vault)) {
    const ids = inVault.map((entry) => entry.id);
    const done = await deps.moveEntries(from, ids, to);
    if (!done.ok) {
      all.notMoved.push(...ids);
      all.error ??= done.error;
      continue;
    }
    all.moved.push(...done.value.moved);
    all.notMoved.push(...done.value.notMoved);
    all.notDeleted.push(...done.value.notDeleted);
    all.gone.push(...done.value.gone);
  }
  return all;
};

/** The titles of these entries, quoted, in the order the person chose them */
const titlesOf = (entries: readonly ShownEntry[], ids: readonly string[]) =>
  entries
    .filter((entry) => ids.includes(entry.id))
    .map((entry) => m.move_quoted({ title: entry.title }))
    .join(", ");

/** Those of these entries that hold files, which a move does not take along yet (#195) */
const idsWithFiles = (entries: readonly ShownEntry[], ids: readonly string[]) =>
  entries
    .filter((entry) => ids.includes(entry.id) && (entry.files?.length ?? 0) > 0)
    .map((entry) => entry.id);

/** What a move that worked in part did: what is in both vaults now, what stayed, what was gone */
const MoveReport = (props: {
  entries: ShownEntry[];
  outcome: MoveOutcome;
  onClose: () => void;
}) => {
  const withFiles = () => idsWithFiles(props.entries, props.outcome.notMoved);
  const rest = () => props.outcome.notMoved.filter((id) => !withFiles().includes(id));
  return (
    <>
      <div role="status" class="grid gap-2">
        <Show when={props.outcome.notDeleted.length > 0}>
          <p>{m.move_not_deleted({ titles: titlesOf(props.entries, props.outcome.notDeleted) })}</p>
        </Show>
        <Show when={rest().length > 0}>
          <p>{m.move_not_moved({ titles: titlesOf(props.entries, rest()) })}</p>
        </Show>
        <Show when={withFiles().length > 0}>
          <p>{m.move_files({ titles: titlesOf(props.entries, withFiles()) })}</p>
        </Show>
        <Show when={props.outcome.gone.length > 0}>
          <p>{m.move_gone({ titles: titlesOf(props.entries, props.outcome.gone) })}</p>
        </Show>
      </div>
      <DialogFooter>
        <Button variant="primary" onClick={() => props.onClose()}>
          {m.ui_close()}
        </Button>
      </DialogFooter>
    </>
  );
};

const MoveForm = (props: {
  targets: TargetVault[];
  busy: boolean;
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
      <DialogFooter>
        <Button onClick={() => props.onCancel()}>{m.ui_cancel()}</Button>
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
const MoveDialog = (props: {
  entries: ShownEntry[];
  deps: MoveDeps;
  onClose: (moved?: { to: string; value: Moved }) => void;
}) => {
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<SaveError>();
  const [partly, setPartly] = createSignal<{ to: string; value: MoveOutcome }>();
  const submit = async (to: string) => {
    setBusy(true);
    setError(undefined);
    const done = await moveAll(props.deps, props.entries, to);
    setBusy(false);
    const { notMoved, notDeleted, gone } = done;
    const files = !done.error && idsWithFiles(props.entries, notMoved).length > 0;
    if (done.moved.length === 0 && !files) return setError(done.error ?? "not-saved");
    const whole = notMoved.length + notDeleted.length + gone.length === 0;
    if (!whole) return setPartly({ to, value: done });
    props.onClose({ to, value: done });
  };
  const [first] = props.entries;
  return (
    <Dialog
      open
      onClose={() => props.onClose(partly())}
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
            error={error()}
            onSubmit={(to) => void submit(to)}
            onCancel={() => props.onClose()}
          />
        }
      >
        {(moved) => (
          <MoveReport
            entries={props.entries}
            outcome={moved().value}
            onClose={() => props.onClose(moved())}
          />
        )}
      </Show>
    </Dialog>
  );
};

export const createMove = (deps: MoveDeps, nav: Navigation) => {
  const [moving, setMoving] = createSignal<ShownEntry[]>();
  /** The entry on screen moved: on to where it is now; any other move leaves the screen as it is */
  const follow = (to: string, value: Moved) => {
    const route = nav.route();
    const open = route.page === "entries" ? route.entry : undefined;
    const now = value.moved.find((move) => move.from === open);
    if (now)
      nav.go(routePath({ page: "entries", filter: { kind: "vault", id: to }, entry: now.to }));
  };
  return {
    start: (entries: ShownEntry[]) => setMoving(entries),
    dialog: () => (
      <Show when={moving()} keyed>
        {(entries) => (
          <MoveDialog
            entries={entries}
            deps={deps}
            onClose={(moved) => {
              setMoving(undefined);
              if (moved) follow(moved.to, moved.value);
            }}
          />
        )}
      </Show>
    ),
  };
};
