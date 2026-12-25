/**
 * The list of entries with copy buttons on every row (#270), so a password is copied without opening
 * its entry. An option of a listbox may hold no buttons (its children are presentational), so they
 * lie beside the listbox, in a toolbar laid over its rows. With a mouse, both buttons show on the
 * row under it and on keyboard focus, under xl, where the list is narrower, only the password's
 * (#272); a phone and any other touch screen show the password's button
 * on every row. Only such rows have buttons in the page, so a long list stays as quick as without
 * them: the one Tab arrives at, and the one under the mouse or, on a touch screen, those in view.
 * Every row has the same height (--row, which grows with the text), so its number says where it lies. The toolbar is one tab
 * stop with arrow keys (WAI-ARIA APG, toolbar). The password is read at the click and never stands
 * in the page.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import {
  cn,
  copyText,
  Icon,
  IconButton,
  List,
  type ListItem,
  m,
  nextIndex,
  type Toasts,
} from "@kennwort/ui";
import { Copy, KeyRound, User } from "@kennwort/ui/icons";
import { createEffect, createMemo, createSignal, For, flush, onSettled, Show } from "solid-js";

type CopyField = "username" | "password";
type CopyRow = { entry: ShownEntry; at: number };
type Place = { id: string | undefined; field: CopyField };

const fields = {
  username: { label: m.field_username, icon: User },
  password: { label: m.field_password, icon: KeyRound },
};

/** The rows with buttons change in steps of so many, with one step more above and below the screen */
const STEP = 8;

/** Where row number --at lies: the list's padding, then rows with its gap between them */
const rowClass = "absolute inset-x-1 top-[calc(0.25rem+var(--at)*(var(--row)+0.125rem))] h-(--row)";

/** A wide screen with a mouse; a tablet is wide too, but has no hover */
const MOUSE = "(width >= 48rem) and (hover: hover)";
/** From xl the list has room for both buttons beside a title */
const ROOM_FOR_BOTH = "(width >= 80rem) and (hover: hover)";

/**
 * Which row it is: an option says its place in the whole list, of which not all may be drawn yet
 * (#293), a row of buttons the number of the option it lies on
 */
const rowNumber = (
  row: HTMLElement,
  entries: ShownEntry[],
  places: ReadonlyMap<string, number>,
) => {
  if (row.getAttribute("role") !== "option") return Number(row.style.getPropertyValue("--at"));
  const place = Number(row.getAttribute("aria-posinset")) - 1;
  return entries.findIndex((entry) => places.get(entry.id) === place);
};

const createMedia = (media: string) => {
  const query = matchMedia(media);
  const [matches, setMatches] = createSignal(query.matches);
  onSettled(() => {
    const changed = () => setMatches(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  });
  return matches;
};

const CopyButton = (props: {
  field: CopyField;
  entry: ShownEntry;
  mouse: boolean;
  /** The only button of its row */
  alone: boolean;
  stop: boolean;
  onFocus: () => void;
  onKeyDown: (event: KeyboardEvent & { currentTarget: HTMLElement }) => void;
  toasts: Toasts;
}) => {
  const field = () => fields[props.field].label();
  const label = () => m.popup_copy({ field: field(), title: props.entry.title });
  return (
    <Show when={props.entry[props.field] !== ""}>
      <IconButton
        label={label()}
        title={label()}
        tabindex={props.stop ? 0 : -1}
        // md: always holds with a mouse, and is needed to win over the icon button's own size
        class={props.mouse ? "md:size-7" : "pointer-events-auto size-11"}
        onFocus={() => props.onFocus()}
        onKeyDown={(event) => props.onKeyDown(event)}
        onClick={() => void copyText(props.entry[props.field], field(), props.toasts)}
      >
        {/* Alone in its row it says „copy“, not a second key beside the one of the login */}
        <Icon icon={props.alone ? Copy : fields[props.field].icon} />
      </IconButton>
    </Show>
  );
};

/** The place itself while its button is there, else its entry's password, the first one or user name */
const stopAt = (entries: ShownEntry[], offered: readonly CopyField[], place: Place): Place => {
  const own = entries.find((e) => e.id === place.id);
  if (own && own[place.field] !== "" && offered.includes(place.field)) return place;
  const first = own && own.password !== "" ? own : entries.find((e) => e.password !== "");
  return first
    ? { id: first.id, field: "password" }
    : { id: entries.find((e) => e.username !== "")?.id, field: "username" };
};

const CopyBar = (props: {
  entries: ShownEntry[];
  selected: string | undefined;
  mouse: boolean;
  offered: readonly CopyField[];
  /** The numbers of the rows that show their buttons */
  shown: number[];
  toasts: Toasts;
}) => {
  // Where Tab arrives: where the focus was last, and after another entry opened, there
  const [last, setLast] = createSignal((): Place => ({ id: props.selected, field: "password" }));
  const stop = createMemo(() => stopAt(props.entries, props.offered, last()));
  // The stop comes first and so keeps its place, and with it the focus, whatever scrolls by. A row
  // that stays is the same object, so its buttons are not set again with every step
  const rows = createMemo((before: CopyRow[] = []) => {
    const at = props.entries.findIndex((e) => e.id === stop().id);
    return [at, ...props.shown.filter((i) => i !== at)].flatMap((i) => {
      const entry = props.entries[i];
      if (!entry) return [];
      return [before.find((row) => row.at === i && row.entry === entry) ?? { entry, at: i }];
    });
  });
  const onKeyDown = (
    event: KeyboardEvent & { currentTarget: HTMLElement },
    entry: ShownEntry,
    field: CopyField,
  ) => {
    // Left and right stay in the row, up and down on the same field
    const across = event.key === "ArrowLeft" || event.key === "ArrowRight";
    const filled = (
      across
        ? props.offered.map((other) => ({ entry, field: other }))
        : props.entries.map((other) => ({ entry: other, field }))
    ).filter((p) => p.entry[p.field] !== "");
    const from = filled.findIndex((p) => p.entry.id === entry.id && p.field === field);
    const next = nextIndex(event.key, from, filled.length, across ? "horizontal" : "vertical");
    const place = next === undefined ? undefined : filled[next];
    if (!place) return;
    event.preventDefault();
    const bar = event.currentTarget.closest('[role="toolbar"]');
    // The row may have no buttons yet: first they are made, then they take the focus
    setLast({ id: place.entry.id, field: place.field });
    flush();
    bar?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  };
  return (
    <div role="toolbar" aria-label={m.list_copy()}>
      <For each={rows()} keyed={(row) => row.entry.id}>
        {(row) => (
          <div
            style={{ "--at": String(row().at) }}
            class={cn(
              rowClass,
              "pointer-events-none flex items-center justify-end",
              props.mouse ? "pr-2" : "pr-1",
              // The stop is there for Tab, unseen until the focus or the mouse comes
              props.mouse &&
                (props.shown.includes(row().at)
                  ? "[&>button]:pointer-events-auto"
                  : "not-has-focus-visible:opacity-0"),
            )}
          >
            <For each={props.offered}>
              {(field) => (
                <CopyButton
                  field={field}
                  entry={row().entry}
                  mouse={props.mouse}
                  alone={props.offered.length === 1}
                  stop={stop().id === row().entry.id && stop().field === field}
                  // On a touch screen the row would change its place in the page under the finger
                  onFocus={() => props.mouse && setLast({ id: row().entry.id, field })}
                  onKeyDown={(event) => onKeyDown(event, row().entry, field)}
                  toasts={props.toasts}
                />
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  );
};

/** Which rows are in view, by the place of the list in the window; the first ones until it has one */
const createView = (count: () => number) => {
  const [box, setBox] = createSignal<HTMLElement>();
  const [from, setFrom] = createSignal(0);
  const [to, setTo] = createSignal(4 * STEP);
  createEffect(box, (el) => {
    if (!el) return;
    const look = () => {
      const { top, height } = el.getBoundingClientRect();
      const step = (height / count()) * STEP;
      // Not shown: on a phone while an entry is open
      if (!(step > 0)) return;
      setFrom(Math.max(0, Math.floor(-top / step) - 1) * STEP);
      setTo((Math.ceil((innerHeight - top) / step) + 1) * STEP);
    };
    // Its first call comes by itself, further ones as the list is shown again or changes its length
    const resized = new ResizeObserver(look);
    resized.observe(el);
    // Scrolling does not bubble, but whatever scrolls the list is seen on the way down
    document.addEventListener("scroll", look, { capture: true, passive: true });
    window.addEventListener("resize", look);
    return () => {
      resized.disconnect();
      document.removeEventListener("scroll", look, { capture: true });
      window.removeEventListener("resize", look);
    };
  });
  return { box, setBox, from, to };
};

/**
 * The height of a row's two lines, measured on a pair of its own: text can grow by itself (Firefox's
 * „Zoom text only“, Android's font size), and lengths in rem do not follow it
 */
const createTextHeight = () => {
  const [lines, setLines] = createSignal<HTMLElement>();
  const [height, setHeight] = createSignal(0);
  createEffect(lines, (el) => {
    if (!el) return;
    // 0 while the list is not shown: the last height holds
    const resized = new ResizeObserver(() => setHeight((last) => el.offsetHeight || last));
    resized.observe(el);
    return () => resized.disconnect();
  });
  return { setLines, height };
};

/**
 * The focus must not fall to the page when a change from another device, or a narrower window, takes
 * the button that has it. Computing comes before the page changes and sees whether the focus is on a button here;
 * afterwards, only if it was lost, the new tab stop takes it, or the list where nothing is left to copy
 */
const keepFocus = (box: () => HTMLElement | undefined, changes: () => unknown) =>
  createEffect(
    () => {
      changes();
      const bar = box()?.querySelector('[role="toolbar"]');
      return { held: bar?.contains(document.activeElement) === true, el: box() };
    },
    ({ held, el }) => {
      if (!held) return;
      // Out of the effect: the focus runs the button's own handler, which reads signals
      queueMicrotask(() => {
        if (document.activeElement !== document.body) return;
        const stop = el?.querySelector<HTMLElement>('[role="toolbar"] [tabindex="0"]');
        (stop ?? el?.querySelector<HTMLElement>('[role="listbox"]'))?.focus();
      });
    },
  );

export const CopyList = (props: {
  label: string;
  entries: ShownEntry[];
  items: ListItem[];
  /** The place of every entry in the whole list, of which `entries` may be a part yet (#293) */
  places: ReadonlyMap<string, number>;
  selected: string | undefined;
  onOpen: (id: string) => void;
  toasts: Toasts;
}) => {
  const mouse = createMedia(MOUSE);
  const roomForBoth = createMedia(ROOM_FOR_BOTH);
  const offered = createMemo((): readonly CopyField[] =>
    roomForBoth() ? ["username", "password"] : ["password"],
  );
  const view = createView(() => props.entries.length);
  const text = createTextHeight();
  keepFocus(view.box, () => [props.entries, offered()]);
  const [active, setActive] = createSignal<number>();
  const [onButton, setOnButton] = createSignal(false);
  const shown = createMemo(() => {
    const at = active();
    if (mouse()) return at === undefined ? [] : [at];
    return props.entries.slice(view.from(), view.to()).map((_, i) => view.from() + i);
  });
  return (
    <div
      ref={view.setBox}
      class="relative [--row:max(3.5rem,var(--text)+1rem)] md:[--row:max(3.25rem,var(--text)+1rem)]"
      style={{ "--text": `${text.height()}px` }}
      onPointerOver={(event) => {
        // A finger on a laptop's screen would else hit a button that shows only now
        if (event.pointerType === "touch") return;
        const target = event.target as Element;
        const row = target.closest<HTMLElement>('[role="option"], [role="toolbar"] > div');
        setActive(row ? rowNumber(row, props.entries, props.places) : undefined);
        setOnButton(target.closest('[role="toolbar"]') !== null);
      }}
      onPointerLeave={() => setActive(undefined)}
    >
      <div ref={text.setLines} aria-hidden="true" class="invisible absolute grid whitespace-pre">
        <span class="text-[13px] font-medium"> </span>
        <span class="text-xs"> </span>
      </div>
      {/* The option under a button is not hovered: its row is lit from below */}
      <Show when={mouse() && onButton() && active() !== undefined}>
        <div class={cn(rowClass, "rounded-md bg-accent/60")} style={{ "--at": String(active()) }} />
      </Show>
      <List
        label={props.label}
        selected={props.selected}
        onSelect={props.onOpen}
        items={props.items}
        places={props.places}
        near={{ from: view.from(), to: view.to() }}
        // The room for the buttons is always free, so nothing moves when they show
        optionClass={cn("h-(--row)", mouse() ? (roomForBoth() ? "pr-17.5" : "pr-10.5") : "pr-13.5")}
      />
      <Show when={props.entries.some((e) => e.password !== "" || e.username !== "")}>
        <CopyBar
          entries={props.entries}
          selected={props.selected}
          mouse={mouse()}
          offered={offered()}
          shown={shown()}
          toasts={props.toasts}
        />
      </Show>
    </div>
  );
};
