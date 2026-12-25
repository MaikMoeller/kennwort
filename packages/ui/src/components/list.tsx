/**
 * A list to choose from, such as the entries (WAI-ARIA listbox): one stop in the tab order, arrows,
 * Home and End move the selection, the focused option is named by aria-activedescendant.
 */
import type { JSX } from "@solidjs/web";
import { createMemo, createProjection, createUniqueId, For, Show } from "solid-js";
import { ariaBoolean } from "../lib/aria.ts";
import { cn } from "../lib/cn.ts";
import { nextIndex } from "../lib/keys.ts";

/**
 * What an option shows before and after its text is rendered by a function: `items` is read again
 * by the handlers, and elements made there would have no owner and be made anew on every read
 */
export type ListItem = {
  id: string;
  label: string;
  /** A function where the line is more than a text, such as a part only a phone shows */
  description?: string | (() => JSX.Element);
  leading?: () => JSX.Element;
  trailing?: (() => JSX.Element) | undefined;
};
export type ListProps = {
  label: string;
  items: ListItem[];
  selected?: string | undefined;
  onSelect: (id: string) => void;
  /** More classes for every option, such as a fixed height */
  optionClass?: string;
  /**
   * The options on the screen and some around it, by number: only they get what stands before their
   * text. The fewer elements a long list has, the faster everything else on the page changes (#292)
   */
  near?: { from: number; to: number } | undefined;
};

/**
 * So many options share a block, and the browser skips the blocks far from the screen. Skipping every
 * option by itself leaves the browser thousands of boxes to place and watch in each frame (#292)
 */
const BLOCK = 16;
const blocksOf = (items: ListItem[]) =>
  Array.from({ length: Math.ceil(items.length / BLOCK) }, (_, i) =>
    items.slice(i * BLOCK, (i + 1) * BLOCK),
  );

export const optionId = (base: string, id: string) => `${base}-${id}`;

type OptionProps = {
  id: string;
  item: ListItem;
  /** Changes only for the two options a new choice concerns, not for all */
  chosen: boolean;
  /** Its place in the whole list and the length of that: counting must not depend on the blocks */
  position: number;
  size: number;
  drawn: boolean;
  class: string | undefined;
};
const Option = (props: OptionProps) => (
  // biome-ignore lint/a11y/useFocusableInteractive: Biome looks for React's tabIndex; Solid writes the attribute tabindex, which is set here
  <div
    role="option"
    tabindex={-1}
    id={props.id}
    aria-selected={ariaBoolean(props.chosen)}
    aria-posinset={props.position}
    aria-setsize={props.size}
    class={cn(
      "flex cursor-default items-center gap-2.5 rounded-md p-2 transition-colors",
      props.chosen ? "bg-accent" : "hover:bg-accent/60",
      props.class,
    )}
  >
    {/* The text always stays: find in page and screen readers reach it far from the screen too */}
    <Show when={props.drawn}>{props.item.leading?.()}</Show>
    <div class="grid min-w-0 flex-1">
      <span class="truncate text-[13px] font-medium">{props.item.label}</span>
      {props.item.description && (
        <span
          class={cn(
            "truncate text-xs",
            // On the accent surface the muted grey falls below 4.5:1 (DESIGN.md, Farben)
            props.chosen ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {typeof props.item.description === "function"
            ? props.item.description()
            : props.item.description}
        </span>
      )}
    </div>
    {props.item.trailing?.()}
  </div>
);

/** How long after a key the browser holds no row: until it has drawn where the key led */
const DRAWN_MS = 300;

/**
 * For the moment a key scrolls the list, the browser must not hold a row in its place: after a
 * change of width, Firefox does so with places from before and takes the row back out of view that
 * the key has just brought in (#292). Else it has to: a new entry above then moves nothing away.
 */
const createRelease = () => {
  const keys = { pressed: 0 };
  return (list: HTMLElement) => {
    keys.pressed += 1;
    const key = keys.pressed;
    list.style.setProperty("overflow-anchor", "none");
    const holdAgain = () => {
      if (key === keys.pressed) list.style.removeProperty("overflow-anchor");
    };
    // From the next frame on: on a slow device the page may take longer than that to get there
    requestAnimationFrame(() => setTimeout(holdAgain, DRAWN_MS));
  };
};

export const List = (props: ListProps) => {
  const base = createUniqueId();
  const selectedIndex = () => props.items.findIndex((item) => item.id === props.selected);
  const blocks = createMemo(() => blocksOf(props.items));
  // A memo: the options read it, and a list made anew with as many items must not change them all
  const size = createMemo(() => props.items.length);
  // Changed in place, so only the option that was chosen and the one that is now hear of it
  const chosen = createProjection<Record<string, boolean>>((draft) => {
    const { selected } = props;
    for (const id of Object.keys(draft)) if (id !== selected) delete draft[id];
    if (selected !== undefined) draft[selected] = true;
  }, {});
  const release = createRelease();
  const onKeyDown = (event: KeyboardEvent) => {
    const next = nextIndex(event.key, selectedIndex(), props.items.length);
    if (next === undefined) return;
    event.preventDefault();
    const item = props.items[next];
    release(event.currentTarget as HTMLElement);
    if (item) props.onSelect(item.id);
    document.getElementById(optionId(base, item?.id ?? ""))?.scrollIntoView?.({ block: "nearest" });
  };
  return (
    // biome-ignore lint/a11y/useAriaActivedescendantWithTabindex: Biome looks for React's tabIndex; Solid writes the attribute tabindex, which is set here
    <div
      role="listbox"
      aria-label={props.label}
      tabindex={0}
      // Only an option that is shown can be active: a filtered list may hide the selected one
      aria-activedescendant={
        selectedIndex() >= 0 ? optionId(base, props.selected ?? "") : undefined
      }
      class="grid grid-cols-[minmax(0,1fr)] gap-0.5 rounded-lg p-1 focus-visible:outline-2"
      onKeyDown={onKeyDown}
      onClick={(event) => {
        // The click focused the option, and its element goes when it moves to another block
        event.currentTarget.focus({ preventScroll: true });
        // One handler for all options: the listbox takes the keys, the options only show the choice
        const option = (event.target as Element).closest<HTMLElement>('[role="option"]');
        const item = props.items.find((entry) => optionId(base, entry.id) === option?.id);
        if (item) props.onSelect(item.id);
      }}
    >
      <For each={blocks()} keyed={false}>
        {(block, at) => {
          const drawn = createMemo(() => {
            const { near } = props;
            return !near || (at * BLOCK < near.to && (at + 1) * BLOCK > near.from);
          });
          return (
            // With --row from the caller a block has the height of its rows also before the browser has
            // drawn it. A set one: a skipped block would else keep the height it had when last drawn,
            // and after turning a phone every row below would lie apart from its place. Without --row
            // the height is not valid, the rows set it, and until then the browser takes the estimate.
            // The column is as wide as the list: by itself it would keep the width the list had before
            <div
              role="none"
              style={{ "--rows": String(block().length) }}
              class="grid h-[calc(var(--rows)*(var(--row)+0.125rem)-0.125rem)] grid-cols-[minmax(0,1fr)] gap-0.5 [content-visibility:auto] [contain-intrinsic-height:calc(var(--rows)*3.625rem-0.125rem)]"
            >
              <For each={block()}>
                {(item, i) => (
                  <Option
                    id={optionId(base, item.id)}
                    item={item}
                    chosen={chosen[item.id] === true}
                    position={at * BLOCK + i() + 1}
                    size={size()}
                    drawn={drawn()}
                    class={props.optionClass}
                  />
                )}
              </For>
            </div>
          );
        }}
      </For>
    </div>
  );
};
