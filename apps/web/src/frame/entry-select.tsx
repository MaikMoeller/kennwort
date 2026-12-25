/**
 * Choosing several entries in the list (issue 176): each row is a checkbox with the entry's title,
 * and a bar under them says how many are chosen and moves them to the trash or to another vault.
 * Only entries this account may change can be chosen; the others stay in view, greyed out.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { Button, Checkbox, cn, m } from "@kennwort/ui";
import { createSignal, For, Show } from "solid-js";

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
      class="h-11 px-2 md:h-8"
      aria-pressed={props.on ? "true" : "false"}
      onClick={() => props.onToggle()}
    >
      {props.on ? m.list_select_done() : m.list_select()}
    </Button>
  </Show>
);

export const SelectList = (props: {
  label: string;
  entries: ShownEntry[];
  bulk: Bulk;
  /** An action was started: the list goes back to opening entries */
  onDone: () => void;
}) => {
  const [picked, setPicked] = createSignal<ReadonlySet<string>>(new Set());
  // What is chosen and still in view: a search that hides an entry takes it out of the action
  const chosen = () => props.entries.filter((entry) => picked().has(entry.id));
  const toggle = (id: string, on: boolean) =>
    setPicked((before) => {
      const next = new Set(before);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const run = (action: (entries: ShownEntry[]) => void) => {
    action(chosen());
    props.onDone();
  };
  return (
    <>
      <ul aria-label={props.label} class="grid gap-0.5 p-1">
        <For each={props.entries}>
          {(entry) => (
            <li>
              <label
                class={cn(
                  "flex min-h-11 items-center gap-2.5 rounded-md p-2 md:min-h-0",
                  selectable(entry) ? "cursor-pointer hover:bg-accent/60" : "opacity-50",
                )}
              >
                <Checkbox
                  checked={picked().has(entry.id)}
                  disabled={!selectable(entry)}
                  onChange={(event) => toggle(entry.id, event.currentTarget.checked)}
                />
                <span class="grid min-w-0 flex-1">
                  <span class="truncate text-[13px] font-medium">{entry.title}</span>
                  <Show when={entry.subtitle}>
                    <span class="truncate text-xs text-muted-foreground" aria-hidden="true">
                      {entry.subtitle}
                    </span>
                  </Show>
                </span>
              </label>
            </li>
          )}
        </For>
      </ul>
      <div class="sticky bottom-0 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-background p-2">
        {/* Never narrower than its text: the buttons go below it rather than over it */}
        <span class="min-w-max flex-1 px-1 text-[13px]" role="status">
          {m.list_selected({ count: chosen().length })}
        </span>
        <div class="flex gap-2">
          <Show when={props.bulk.onMove}>
            {(onMove) => (
              <Button
                class="h-11 md:h-8"
                disabled={chosen().length === 0}
                onClick={() => run(onMove())}
              >
                {m.detail_move()}
              </Button>
            )}
          </Show>
          <Button
            variant="danger"
            class="h-11 md:h-8"
            disabled={chosen().length === 0}
            onClick={() => run(props.bulk.onDelete)}
          >
            {m.detail_delete()}
          </Button>
        </div>
      </div>
    </>
  );
};
