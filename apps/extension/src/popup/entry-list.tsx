/**
 * Entries in the popup (DESIGN.md, Extension-Popup): icon, title and what is shown under it, and
 * copy buttons for the user name, the password and the one-time code. Copying needs a click; the
 * popup fills nothing in, the inline menu does (menu/inline-menu.tsx, P-17). The password never
 * shows in the popup. A match for the page also shows its current one-time code with the seconds it
 * holds (#183), as the web app's detail does; the key behind it shows nowhere.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { entryMark } from "@kennwort/client/entries/entry-icon.ts";
import { copyText, Icon, IconButton, Mark, m, type Toasts } from "@kennwort/ui";
import { Clock, type IconNode, KeyRound, Star, User } from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { createUniqueId, For, Show } from "solid-js";
import { CodeLine } from "../totp/code-line.tsx";
import { codeOf, hasCode } from "../totp/entry-code.ts";

/** What a section needs to show and copy one-time codes */
export type Codes = {
  /** The time the shown codes are for, moving on every second */
  time: () => number;
  /** The time at a click (Date.now) */
  now: () => number;
  /** Whether the rows show their code, or only offer to copy it */
  show: boolean;
};

const CopyButton = (props: {
  field: string;
  icon: IconNode;
  title: string;
  /** The value at the click: a one-time code is the one of that moment */
  value: () => string | undefined;
  toasts: Toasts;
}) => (
  <IconButton
    label={m.popup_copy({ field: props.field, title: props.title })}
    onClick={() => {
      const value = props.value();
      if (value !== undefined) void copyText(value, props.field, props.toasts);
    }}
  >
    <Icon icon={props.icon} />
  </IconButton>
);

const EntryRow = (props: { entry: ShownEntry; toasts: Toasts; codes: Codes }) => (
  <li class="group flex items-center gap-2.5 rounded-lg px-2 py-2 transition-colors [contain-intrinsic-size:auto_52px] [content-visibility:auto] hover:bg-accent">
    <span class="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-background">
      <Mark mark={entryMark(props.entry)} size={15} class="text-sm" />
    </span>
    <span class="grid min-w-0 flex-1">
      <span class="flex items-center gap-1 text-[13px] font-medium">
        {/* An element of its own: a text right in a flex row is cut off without the ellipsis */}
        <span class="truncate" title={props.entry.title}>
          {props.entry.title}
        </span>
        <Show when={props.entry.favorite}>
          <Icon icon={Star} size={12} label={m.detail_favorite()} class="shrink-0 text-warning" />
        </Show>
      </span>
      <span class="truncate text-xs text-muted-foreground group-hover:text-foreground">
        {props.entry.subtitle}
      </span>
      <Show when={props.codes.show}>
        <CodeLine entry={props.entry} time={props.codes.time()} />
      </Show>
    </span>
    <Show when={props.entry.username}>
      {(username) => (
        <CopyButton
          field={m.field_username()}
          icon={User}
          title={props.entry.title}
          value={username}
          toasts={props.toasts}
        />
      )}
    </Show>
    <Show when={props.entry.password}>
      {(password) => (
        <CopyButton
          field={m.field_password()}
          icon={KeyRound}
          title={props.entry.title}
          value={password}
          toasts={props.toasts}
        />
      )}
    </Show>
    <Show when={hasCode(props.entry)}>
      <CopyButton
        field={m.field_totp()}
        icon={Clock}
        title={props.entry.title}
        value={() => codeOf(props.entry, props.codes.now())?.code}
        toasts={props.toasts}
      />
    </Show>
  </li>
);

/** The line of a group that has no entries */
export const NoEntries = (props: { text: string }) => (
  <p class="mx-2 rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
    {props.text}
  </p>
);

/** A titled group of entries, or what says why there are none */
export const EntrySection = (props: {
  title: string;
  entries: readonly ShownEntry[];
  empty: JSX.Element;
  toasts: Toasts;
  codes: Codes;
}) => {
  const id = createUniqueId();
  return (
    <section aria-labelledby={id} class="grid gap-1 pb-2">
      <h2
        id={id}
        class="px-2 pt-2 text-[11px] font-medium tracking-[.04em] wrap-anywhere text-muted-foreground uppercase"
      >
        {props.title}
      </h2>
      <Show when={props.entries.length > 0} fallback={props.empty}>
        <ul class="grid gap-0.5">
          <For each={props.entries}>
            {(entry) => <EntryRow entry={entry} toasts={props.toasts} codes={props.codes} />}
          </For>
        </ul>
      </Show>
    </section>
  );
};
