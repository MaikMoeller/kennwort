/**
 * „Zu ändern“ of the security overview (K-603, #273): every entry once with all its reasons, the
 * most urgent first (overview.ts), above it the numbers per reason, which filter the list. A row is
 * a link to the entry (never a password) and „Jetzt ändern“ to the site's page for changing a
 * password (change-password.ts) in a new tab, without opener or referrer, so the site neither
 * reaches back into Kennwort nor learns where the person came from.
 */
import { changeLink } from "@kennwort/client/entries/change-password.ts";
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { Button, buttonClass, cn, getLocale, m, toggleVariants } from "@kennwort/ui";
import { createMemo, createSignal, For, flush, Show } from "solid-js";
import { expiryNote } from "../entries/expiry-text.ts";
import { expiresUrgently, passwordSharers } from "../entries/to-change.ts";
import { Link } from "../frame/link.tsx";
import type { Navigation } from "../navigation.ts";
import { keepRowFocus } from "./keep-row-focus.ts";
import { foundBy, type LeakState } from "./leaks.ts";
import {
  itemsToChange,
  type LeakedEntries,
  needsNewPassword,
  type Reason,
  type ToChange,
} from "./overview.ts";

/** How many rows show at once, as in the audit log */
const PAGE = 50;

const NONE: LeakedEntries = new Map();

/** The numbers above the list, in the order of urgency */
const labels: Record<Reason, () => string> = {
  leaked: () => m.security_leaked(),
  marked: () => m.security_marked(),
  reused: () => m.security_reused(),
  weak: () => m.security_weak(),
  expiring: () => m.security_expiring(),
};
const REASONS = Object.keys(labels) as Reason[];

const withReason = (items: readonly ToChange[], reason: Reason) =>
  items.filter((item) => item.reasons.includes(reason));

const ChangeNow = (props: { entry: ShownEntry }) => (
  <Show when={changeLink(props.entry.website)}>
    {(link) => (
      <a
        href={link().url}
        target="_blank"
        rel="noopener noreferrer"
        referrerpolicy="no-referrer"
        aria-label={m.security_change_now_of({ title: props.entry.title })}
        class={cn(buttonClass({ size: "sm" }), "min-h-11 shrink-0 md:min-h-0")}
      >
        {m.security_change_now()}
      </a>
    )}
  </Show>
);

/** „Gleiches Passwort wie A, B und 3 weitere“: up to three by name, of more the first two */
const reusedNote = (others: readonly ShownEntry[]) => {
  const named = others.length > 3 ? 2 : 3;
  const rest = others.length > 3 ? [m.security_reused_more({ count: others.length - named })] : [];
  const titles = [...others.slice(0, named).map((other) => other.title), ...rest];
  return m.security_reused_with({
    titles: new Intl.ListFormat(getLocale(), { type: "conjunction" }).format(titles),
  });
};

type Notes = { leaked: (id: string) => number; sharers: (entry: ShownEntry) => ShownEntry[] };

const noteOf = (reason: Reason, entry: ShownEntry, notes: Notes) =>
  reason === "leaked"
    ? m.security_leaked_count({ count: notes.leaked(entry.id) })
    : reason === "reused"
      ? reusedNote(notes.sharers(entry))
      : reason === "expiring"
        ? expiryNote(entry)
        : labels[reason]();

const Row = (props: { nav: Navigation; item: ToChange; notes: Notes }) => (
  <li class="flex flex-wrap items-center gap-2 px-3 py-2">
    <Link
      nav={props.nav}
      href={`/entries/${encodeURIComponent(props.item.entry.id)}`}
      class="grid min-h-11 min-w-0 shrink grow basis-40 content-center gap-0.5 hover:underline md:min-h-0"
    >
      <span class="line-clamp-2 font-medium wrap-anywhere">{props.item.entry.title}</span>
      <Show when={props.item.entry.subtitle}>
        <span class="truncate text-xs text-muted-foreground">{props.item.entry.subtitle}</span>
      </Show>
      <span class="grid gap-0.5 text-xs">
        <For each={props.item.reasons}>
          {(reason) => (
            <span
              data-urgent={
                reason === "leaked" || (reason === "expiring" && expiresUrgently(props.item.entry))
                  ? ""
                  : undefined
              }
              class="relative line-clamp-2 pl-3 wrap-anywhere before:absolute before:top-[5px] before:left-0 before:size-1.5 before:rounded-full before:bg-warning before:content-[''] data-urgent:text-danger data-urgent:before:bg-danger"
            >
              {noteOf(reason, props.item.entry, props.notes)}
            </span>
          )}
        </For>
      </span>
    </Link>
    <Show when={needsNewPassword(props.item)}>
      <ChangeNow entry={props.item.entry} />
    </Show>
  </li>
);

/** One number as a toggle; on a phone the target is 44 px high, as for the chips of the entries */
const NumberToggle = (props: {
  label: string;
  value: string | number;
  on: boolean;
  onToggle: () => void;
}) => (
  <button
    type="button"
    aria-pressed={props.on ? "true" : "false"}
    class="flex min-h-11 max-w-full cursor-pointer items-center rounded-md py-1.5 md:min-h-0 md:py-0"
    onClick={() => props.onToggle()}
  >
    <span class={toggleVariants({ fit: "wrap" })} data-state={props.on ? "on" : "off"}>
      {props.label} · {props.value}
    </span>
  </button>
);

/** The numbers: „Alle“ and one per reason, one of them on at a time */
const Numbers = (props: {
  items: readonly ToChange[];
  leaks: LeakState;
  chosen: Reason | undefined;
  onChoose: (reason: Reason | undefined) => void;
}) => {
  const numberOf = (reason: Reason) =>
    reason === "leaked" && props.leaks.kind !== "done"
      ? props.leaks.kind === "checking"
        ? m.security_leak_checking()
        : m.security_not_checked()
      : withReason(props.items, reason).length;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields; these are toggles
    <div role="group" aria-label={m.security_filter()} class="flex flex-wrap gap-x-2 md:gap-y-2">
      <NumberToggle
        label={m.chip_all()}
        value={props.items.length}
        on={props.chosen === undefined}
        onToggle={() => props.onChoose(undefined)}
      />
      <For each={REASONS}>
        {(reason) => (
          <NumberToggle
            label={labels[reason]()}
            value={numberOf(reason)}
            on={props.chosen === reason}
            onToggle={() => props.onChoose(props.chosen === reason ? undefined : reason)}
          />
        )}
      </For>
    </div>
  );
};

/** What the list shows, as `resultText` says it */
type Result = {
  loaded: boolean;
  notice: string | undefined;
  count: number;
  chosen: Reason | undefined;
  leaks: LeakState["kind"];
};

/** One sentence for an empty list; what is unchecked or missing never reads like no finding */
const emptyText = ({ notice, chosen, leaks }: Result) => {
  if ((chosen === undefined && !notice) || chosen === "leaked") {
    if (leaks === "checking") return m.security_leaked_checking();
    if (leaks !== "done")
      return chosen ? m.security_leaked_unchecked() : m.security_none_unchecked();
  }
  if (chosen) return m.security_none_of({ reason: labels[chosen]() });
  return notice ? "" : m.security_none();
};

/** What the list holds, or why it is empty, and what could not be loaded */
const resultText = (result: Result) => {
  const { loaded, notice, count, chosen } = result;
  if (!loaded) return notice ?? m.popup_loading();
  const entries = m.security_count({ count });
  const text =
    count === 0 ? emptyText(result) : chosen ? `${labels[chosen]()}: ${entries}` : entries;
  return [text, notice].filter(Boolean).join(" · ");
};

const ResultLine = (props: Result) => (
  <p
    role="status"
    data-empty={props.count === 0 ? "" : undefined}
    class="text-xs text-muted-foreground data-empty:rounded-xl data-empty:border data-empty:border-dashed data-empty:px-4 data-empty:py-6 data-empty:text-center data-empty:text-[13px]"
  >
    {resultText(props)}
  </p>
);

/** What the reasons of a row need to know beyond the entry itself */
const createNotes = (entries: () => readonly ShownEntry[], leaked: () => LeakedEntries): Notes => {
  const sharers = createMemo(() => passwordSharers(entries()));
  return {
    leaked: (id) => leaked().get(id) ?? 0,
    sharers: (entry) => sharers()(entry),
  };
};

export const ToChangeList = (props: {
  nav: Navigation;
  /** Undefined while they load */
  entries: readonly ShownEntry[] | undefined;
  /** Why entries are missing */
  notice: string | undefined;
  leaks: LeakState;
}) => {
  const [chosen, setChosen] = createSignal<Reason>();
  const [limit, setLimit] = createSignal(PAGE);
  const refs: { list?: HTMLUListElement; title?: HTMLHeadingElement } = {};
  const leaked = createMemo(() => foundBy(props.leaks) ?? NONE);
  const items = createMemo(() => itemsToChange(props.entries ?? [], leaked()));
  const matching = createMemo(() => {
    const reason = chosen();
    return reason ? withReason(items(), reason) : items();
  });
  const shown = createMemo(() => matching().slice(0, limit()));
  const notes = createNotes(() => props.entries ?? [], leaked);
  const choose = (reason: Reason | undefined) => {
    setChosen(reason);
    setLimit(PAGE);
  };
  const showMore = () => {
    const first = shown().length;
    setLimit((now) => now + PAGE);
    // The new rows must be there to take the focus, before the button may go with the last of them
    flush();
    refs.list?.children[first]?.querySelector("a")?.focus();
  };
  keepRowFocus(
    shown,
    () => refs.list,
    () => refs.title,
  );
  return (
    <section aria-labelledby="security-to-change" class="grid gap-3">
      <h2
        id="security-to-change"
        tabindex={-1}
        ref={(el) => {
          refs.title = el;
        }}
        class="text-sm font-semibold"
      >
        {m.security_to_change()}
      </h2>
      <Show when={props.entries}>
        <Numbers items={items()} leaks={props.leaks} chosen={chosen()} onChoose={choose} />
      </Show>
      <ResultLine
        loaded={props.entries !== undefined}
        notice={props.notice}
        count={matching().length}
        chosen={chosen()}
        leaks={props.leaks.kind}
      />
      <Show when={shown().length > 0}>
        <ul
          aria-label={m.security_to_change()}
          ref={(el) => {
            refs.list = el;
          }}
          class="divide-y divide-border rounded-xl border border-border"
        >
          <For each={shown()} keyed={(item) => item.entry.id}>
            {(item) => <Row nav={props.nav} item={item()} notes={notes} />}
          </For>
        </ul>
      </Show>
      <Show when={matching().length > shown().length}>
        <Button class="h-11 w-fit md:h-8" onClick={showMore}>
          {m.audit_more()}
        </Button>
      </Show>
    </section>
  );
};
