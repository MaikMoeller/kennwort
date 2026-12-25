/**
 * Choosing several entries in the list (issue 176): each row is a checkbox with the entry's title,
 * and a bar above them says how many are chosen, chooses all of them and moves them to the trash or
 * to another vault.
 * Only entries this account may change can be chosen; the others stay in view, greyed out.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { Button, Checkbox, cn, m } from "@kennwort/ui";
import { createMemo, createSignal, For, Show } from "solid-js";

export type Bulk = {
  onDelete: (entries: ShownEntry[]) => void;
  /** Left out where there is no other vault to move to */
  onMove?: ((entries: ShownEntry[]) => void) | undefined;
};

/** An entry of a vault this account may write in; one shared with it is another vault's */
export const selectable = (entry: ShownEntry) =>
  entry.editable !== false && entry.sharedBy === undefined;

/** „Auswählen“, and „Fertig“ while choosing: also once the list shows nothing to choose any more */
export const SelectToggle = (props: { on: boolean; any: boolean; onToggle: () => void }) => (
  <Show when={props.on || props.any}>
    <Button
      variant="ghost"
      class="px-2"
      aria-pressed={props.on ? "true" : "false"}
      onClick={() => props.onToggle()}
    >
      {props.on ? m.list_select_done() : m.list_select()}
    </Button>
  </Show>
);

/**
 * What is chosen of the list. With Shift, every row from the last one that was ticked to this one
 * goes the way of this one (#325)
 */
const createChoice = (all: () => readonly ShownEntry[]) => {
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set());
  const last: { id?: string } = {};
  const set = (ids: ReadonlySet<string>, on: boolean) =>
    setPicked(
      (before) => new Set(on ? [...before, ...ids] : [...before].filter((id) => !ids.has(id))),
    );
  const pick = (id: string, on: boolean, range: boolean) => {
    const order = all().map((entry) => entry.id);
    const from = range ? order.indexOf(last.id ?? "") : -1;
    const [start, end] = [from, order.indexOf(id)].sort((a, b) => a - b) as [number, number];
    const run = all().slice(start, end + 1);
    set(new Set(from < 0 ? [id] : run.filter(selectable).map((entry) => entry.id)), on);
    last.id = id;
  };
  return { picked, setPicked, pick };
};
type Choice = ReturnType<typeof createChoice>;

const Row = (props: { entry: ShownEntry; choice: Choice; shift: { held: boolean } }) => {
  const on = () => props.choice.picked().has(props.entry.id);
  return (
    <li>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the checkbox in it takes the keys */}
      <label
        class={cn(
          "flex min-h-11 items-center gap-2.5 rounded-md p-2 md:min-h-0",
          selectable(props.entry) ? "cursor-pointer hover:bg-accent/60" : "opacity-50",
        )}
        onClick={(event) => {
          if (event.target instanceof HTMLInputElement) {
            props.shift.held ||= event.shiftKey;
          } else if (event.shiftKey) {
            // Firefox passes a click with Shift on a label on to no checkbox
            event.preventDefault();
            if (selectable(props.entry)) props.choice.pick(props.entry.id, !on(), true);
          }
        }}
      >
        <Checkbox
          checked={on()}
          disabled={!selectable(props.entry)}
          onChange={(event) => {
            props.choice.pick(props.entry.id, event.currentTarget.checked, props.shift.held);
            props.shift.held = false;
          }}
        />
        <span class="grid min-w-0 flex-1">
          <span class="truncate text-[13px] font-medium">{props.entry.title}</span>
          <Show when={props.entry.subtitle}>
            <span class="truncate text-xs text-muted-foreground" aria-hidden="true">
              {props.entry.subtitle}
            </span>
          </Show>
        </span>
      </label>
    </li>
  );
};

/** How many are chosen, all or none of them, and what can be done with them */
const SelectBar = (props: {
  choice: Choice;
  chosen: ShownEntry[];
  /** Every entry of the list that may be chosen */
  possible: ShownEntry[];
  bulk: Bulk;
  onDone: () => void;
}) => {
  const full = () => props.chosen.length === props.possible.length;
  const run = (action: (entries: ShownEntry[]) => void) => {
    action(props.chosen);
    props.onDone();
  };
  return (
    <div class="sticky top-0 z-10 mb-1 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-2">
      {/* Never narrower than its text: the buttons go below it rather than over it */}
      <span class="min-w-max flex-1 px-1 text-[13px]" role="status">
        {m.list_selected({ count: props.chosen.length })}
      </span>
      <Show when={props.possible.length > 1}>
        <Button
          variant="ghost"
          onClick={() =>
            props.choice.setPicked(new Set(full() ? [] : props.possible.map((entry) => entry.id)))
          }
        >
          {full() ? m.list_select_none() : m.list_select_all({ count: props.possible.length })}
        </Button>
      </Show>
      <div class="flex gap-2">
        <Show when={props.bulk.onMove}>
          {(onMove) => (
            <Button disabled={props.chosen.length === 0} onClick={() => run(onMove())}>
              {m.detail_move()}
            </Button>
          )}
        </Show>
        <Button
          variant="danger"
          disabled={props.chosen.length === 0}
          onClick={() => run(props.bulk.onDelete)}
        >
          {m.detail_delete()}
        </Button>
      </div>
    </div>
  );
};

export const SelectList = (props: {
  label: string;
  /** The entries to draw, while a long list is still being drawn only a part of `all` (#293) */
  entries: ShownEntry[];
  all: ShownEntry[];
  bulk: Bulk;
  /** An action was started: the list goes back to opening entries */
  onDone: () => void;
}) => {
  const choice = createChoice(() => props.all);
  // What is chosen and still in view: a search that hides an entry takes it out of the action
  const chosen = createMemo(() => props.all.filter((entry) => choice.picked().has(entry.id)));
  const possible = createMemo(() => props.all.filter(selectable));
  /** Whether Shift is held at the key or click that ticks a box, whose change event does not say so */
  const shift = { held: false };
  return (
    <>
      {/* Before the list: with the keyboard, the rows would else lie between choosing all and what to do */}
      <SelectBar
        choice={choice}
        chosen={chosen()}
        possible={possible()}
        bulk={props.bulk}
        onDone={props.onDone}
      />
      <ul
        aria-label={props.label}
        // The bar covers the top of the list: a row focused with Shift+Tab stops below it
        class="grid gap-0.5 p-1 select-none [&_input]:scroll-mt-40"
        onKeyDown={(event) => {
          shift.held = event.key === " " && event.shiftKey;
        }}
      >
        <For each={props.entries}>
          {(entry) => <Row entry={entry} choice={choice} shift={shift} />}
        </For>
      </ul>
    </>
  );
};
