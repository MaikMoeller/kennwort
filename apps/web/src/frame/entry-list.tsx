/**
 * The list of entries: title of the list, search ("/"), below lg, where there is no sidebar, the
 * filter chips with the choice of a vault, and on the phone in every row the entry's vault, which
 * wider screens have in the sidebar or the detail; choosing an entry opens it in the URL, so the
 * phone shows it on its own screen (DESIGN.md, Aufbau)
 */

import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { entryMark } from "@kennwort/client/entries/entry-icon.ts";
import {
  Badge,
  Button,
  buttonClass,
  cn,
  Icon,
  type ListItem,
  Mark,
  m,
  SearchInput,
  selectClass,
  type Toasts,
  toggleVariants,
} from "@kennwort/ui";
import { Plus, Trash2, Users } from "@kennwort/ui/icons";
import { createMemo, createSignal, For, Show } from "solid-js";
import { expiresUrgently, toChange } from "../entries/to-change.ts";
import { shownEntries, toChangeCount } from "../filter.ts";
import type { Waiting } from "../members/own-status.ts";
import type { Navigation } from "../navigation.ts";
import { type ListFilter, routePath } from "../routes.ts";
import { CopyList } from "./entry-copy.tsx";
import { type Bulk, SelectList, SelectToggle, selectable } from "./entry-select.tsx";
import { FirstSteps, WaitingNotice } from "./first-start.tsx";
import { Link } from "./link.tsx";

/** A vault the app loaded (K-305) */
export type ShownVault = { idText: string; name: string | undefined };

/** How many people a vault has, where the app loaded its log; one (personal) where not */
export const membersOf = (vault: ShownVault) =>
  (vault as { log?: { members?: ReadonlyMap<string, unknown> } }).log?.members?.size ?? 1;

/** A loaded vault as sidebar and phone name it; `members` counts its people where the app loaded its log */
type ListedVault = { id: string; name: string; members: number };

/**
 * The vaults the app loaded, none before: the personal vault (only this account in it) first, then
 * the shared ones
 */
export const listedVaults = (loaded: ShownVault[] | undefined): ListedVault[] => {
  const all = (loaded ?? []).map((v) => ({
    id: v.idText,
    name: v.name ?? m.vaults_unnamed(),
    members: membersOf(v),
  }));
  return [...all.filter((v) => v.members <= 1), ...all.filter((v) => v.members > 1)];
};

/** A shared vault's „Zugriff“: who sees it, on its tab of the team page */
const VaultAccess = (props: {
  nav: Navigation;
  filter: ListFilter;
  vaults?: ShownVault[] | undefined;
}) => {
  const vault = () => {
    const f = props.filter;
    return f.kind === "vault" ? props.vaults?.find((v) => v.idText === f.id) : undefined;
  };
  return (
    <Show when={vault() && membersOf(vault() as ShownVault) > 1 ? vault() : undefined}>
      {(shared) => (
        <Link
          nav={props.nav}
          href="/vaults"
          label={m.vault_access_of({ name: shared().name ?? m.vaults_unnamed() })}
          class={cn(buttonClass({ size: "sm" }), "h-11 md:h-7")}
        >
          <Icon icon={Users} /> {m.vault_access()} · {membersOf(shared())}
        </Link>
      )}
    </Show>
  );
};

export const listTitle = (filter: ListFilter, vaults: ShownVault[] = []) =>
  filter.kind === "all"
    ? m.nav_all()
    : filter.kind === "favorites"
      ? m.nav_favorites()
      : filter.kind === "to-change"
        ? m.nav_to_change()
        : filter.kind === "shared"
          ? m.nav_shared()
          : (vaults.find((v) => v.idText === filter.id)?.name ?? m.vaults_unnamed());

/** The filters below lg; "Mit mir geteilt" only once something is shared with this account */
const chips = (entries: readonly ShownEntry[], security: boolean) => [
  { href: "/entries", kind: "all", label: m.chip_all() },
  { href: "/favorites", kind: "favorites", label: m.nav_favorites() },
  {
    href: "/to-change",
    kind: "to-change",
    // The same number as in the sidebar, and like there none while it is 0 (issue 199)
    label:
      toChangeCount(entries) > 0
        ? m.chip_to_change({ count: toChangeCount(entries) })
        : m.nav_to_change(),
  },
  ...(entries.some((e) => e.sharedBy !== undefined)
    ? [{ href: "/shared", kind: "shared", label: m.nav_shared() }]
    : []),
  // The security overview in the flow of the list, as in the sidebar (K-603)
  ...(security ? [{ href: "/security", kind: "security", label: m.nav_security() }] : []),
];

/** The way to one vault below lg: a native selection beside the chips, chosen by the URL like them */
const VaultChoice = (props: {
  nav: Navigation;
  filter: ListFilter;
  vaults?: ShownVault[] | undefined;
}) => {
  const chosen = () => (props.filter.kind === "vault" ? props.filter.id : "");
  return (
    <select
      aria-label={m.list_vault()}
      // Chosen like a chip that is on, by the attribute and not by a second background class
      // 44 px up to lg: a tablet is tapped too, where selectClass alone is 32 px from md
      class={cn(selectClass, "max-w-full data-[state=on]:bg-accent md:max-lg:h-11")}
      data-state={chosen() ? "on" : "off"}
      value={chosen()}
      onChange={(event) => {
        const id = event.currentTarget.value;
        // The URL says what is chosen: a guard (unsaved changes beside the list) may keep it
        event.currentTarget.value = chosen();
        props.nav.go(
          routePath({ page: "entries", filter: id ? { kind: "vault", id } : { kind: "all" } }),
        );
      }}
    >
      <option value="" selected={chosen() === ""}>
        {m.vaults_all()}
      </option>
      <For each={listedVaults(props.vaults)}>
        {(vault) => (
          <option value={vault.id} selected={vault.id === chosen()}>
            {vault.name}
          </option>
        )}
      </For>
    </select>
  );
};

/** A row of the list; under md it names where the entry lies: its vault, or who shared it */
const rowOf = (entry: ShownEntry, nameOf: (vaultId: string) => string): ListItem => ({
  id: entry.id,
  label: entry.title,
  description: () => (
    <>
      <span class="md:hidden">
        {entry.sharedBy === undefined
          ? nameOf(entry.vault)
          : m.detail_shared_by({ name: entry.sharedBy })}
        {entry.subtitle ? " · " : ""}
      </span>
      {entry.subtitle}
    </>
  ),
  leading: () => {
    // Found once: written into the JSX, each of its uses would look through the title again
    const mark = entryMark(entry);
    return (
      <span class="grid size-10 shrink-0 place-items-center rounded-lg border border-border md:size-8">
        <Mark mark={mark} />
      </span>
    );
  },
  // Red in the last week before an entry expires and after it (#193)
  trailing: toChange(entry)
    ? () => <Badge tone={expiresUrgently(entry) ? "danger" : "warning"}>{m.badge_change()}</Badge>
    : undefined,
});

/** The chips and the choice of a vault, which the sidebar replaces from lg */
const Filters = (props: {
  nav: Navigation;
  filter: ListFilter;
  chips: ReturnType<typeof chips>;
  vaults?: ShownVault[] | undefined;
}) => (
  <nav aria-label={m.list_filters()} class="flex flex-wrap gap-2 lg:hidden">
    <For each={props.chips}>
      {(chip) => (
        <Link
          nav={props.nav}
          href={chip.href}
          current={props.filter.kind === chip.kind}
          class="flex min-h-11 items-center"
        >
          <span
            class={toggleVariants()}
            data-state={props.filter.kind === chip.kind ? "on" : "off"}
          >
            {chip.label}
          </span>
        </Link>
      )}
    </For>
    <VaultChoice nav={props.nav} filter={props.filter} vaults={props.vaults} />
  </nav>
);

/** An empty list: an owner's first steps while there is no entry at all (#179), else „Keine Einträge“ */
const ListEmpty = (props: {
  nav: Navigation;
  firstSteps: boolean;
  onNew?: (() => void) | undefined;
}) => (
  <Show
    when={props.firstSteps}
    fallback={
      <p class="m-2 rounded-xl border border-dashed border-border px-4 py-10 text-center text-[13px] text-muted-foreground">
        {m.list_empty()}
      </p>
    }
  >
    <FirstSteps nav={props.nav} onNew={props.onNew} />
  </Show>
);

/** The entries to open or, while choosing several (issue 176), to tick */
const Rows = (props: {
  label: string;
  entries: ShownEntry[];
  items: ListItem[];
  selected: string | undefined;
  onOpen: (id: string) => void;
  bulk: Bulk | undefined;
  onDone: () => void;
  toasts: Toasts;
}) => (
  <Show
    when={props.bulk}
    fallback={
      <CopyList
        label={props.label}
        entries={props.entries}
        selected={props.selected}
        onOpen={props.onOpen}
        items={props.items}
        toasts={props.toasts}
      />
    }
  >
    {(bulk) => (
      <SelectList label={props.label} entries={props.entries} bulk={bulk()} onDone={props.onDone} />
    )}
  </Show>
);

/** „Papierkorb · N“ under the list, while the trash of the list holds anything (issue 176) */
const TrashLink = (props: { trash?: { count: number; onOpen: () => void } | undefined }) => (
  <Show when={props.trash && props.trash.count > 0 ? props.trash : undefined}>
    {(trash) => (
      <Button
        variant="ghost"
        class="mt-2 h-11 w-full justify-start gap-2 px-2 text-muted-foreground md:h-8"
        onClick={() => trash().onOpen()}
      >
        <Icon icon={Trash2} /> {m.trash_open({ count: trash().count })}
      </Button>
    )}
  </Show>
);

export const EntryList = (props: {
  nav: Navigation;
  filter: ListFilter;
  selected: string | undefined;
  vaults?: ShownVault[] | undefined;
  /** A vault's name by its ID; the demo's while the app gives none */
  vaultName?: ((id: string) => string) | undefined;
  /** The entries from the vaults (K-306); the demo's while the app gives none */
  entries?: ShownEntry[] | undefined;
  /** Where a copy from a row says what was copied (#270) */
  toasts: Toasts;
  onNew?: (() => void) | undefined;
  /** The editor has the screen on a phone (a new entry): the list steps aside */
  covered?: boolean | undefined;
  /** Whether the security overview is there to link to, as a chip below lg */
  security?: boolean | undefined;
  /** The trash of this list (issue 176): how many entries it holds and how to open it */
  trash?: { count: number; onOpen: () => void } | undefined;
  /** What can be done with several entries at once (issue 176); none offline and in the demo */
  bulk?: Bulk | undefined;
  /** An owner's first steps instead of „Keine Einträge“, while there is no entry at all (#179) */
  firstSteps?: boolean | undefined;
  /** The account waits for its confirmation: the notice above the list says for whom (#179) */
  waiting?: Waiting | undefined;
}) => {
  const [search, setSearch] = createSignal("");
  const [selecting, setSelecting] = createSignal(false);
  const all = () => props.entries ?? [];
  const shown = createMemo(() => shownEntries(all(), props.filter, search()));
  const items = createMemo(() =>
    shown().map((entry) => rowOf(entry, props.vaultName ?? (() => m.vaults_unnamed()))),
  );
  return (
    <section
      aria-labelledby="list-title"
      class={cn(
        "min-h-0 w-full flex-col border-border md:w-85 md:shrink-0 md:border-r",
        // One display class only: with flex and hidden both set, the CSS order decides
        props.selected || props.covered ? "hidden md:flex" : "flex",
      )}
    >
      {/* One column that never grows with its content: a long vault name in the title or in the
          choice of a vault would else push the search and the filters out of a phone's screen */}
      <div class="grid grid-cols-1 gap-3 p-4 pb-2 md:p-3">
        <div class="flex items-center gap-2">
          <h1
            id="list-title"
            class="min-w-0 flex-1 truncate text-[28px] font-semibold md:text-[15px]"
            title={listTitle(props.filter, props.vaults)}
          >
            {listTitle(props.filter, props.vaults)}
          </h1>
          <VaultAccess nav={props.nav} filter={props.filter} vaults={props.vaults} />
          <Show when={props.bulk}>
            <SelectToggle
              on={selecting()}
              any={shown().some(selectable)}
              onToggle={() => setSelecting((on) => !on)}
            />
          </Show>
          <Show when={props.onNew}>
            {(onNew) => (
              <Button class="h-11 md:h-8" onClick={() => onNew()()}>
                <Icon icon={Plus} /> {m.entry_new()}
              </Button>
            )}
          </Show>
        </div>
        <SearchInput
          label={m.list_search()}
          placeholder={m.list_search_placeholder()}
          shortcut="/"
          value={search()}
          onInput={(event) => setSearch(event.currentTarget.value)}
          onKeyDown={(event) => {
            // Enter or ArrowDown from the search opens the first hit (issue 199)
            const first = shown()[0];
            if ((event.key !== "Enter" && event.key !== "ArrowDown") || !first) return;
            event.preventDefault();
            props.nav.go(routePath({ page: "entries", filter: props.filter, entry: first.id }));
          }}
        />
        <Filters
          nav={props.nav}
          filter={props.filter}
          chips={chips(all(), props.security === true)}
          vaults={props.vaults}
        />
      </div>
      <div class="min-h-0 flex-1 overflow-auto px-2 pb-2">
        <WaitingNotice waiting={props.waiting} />
        <Show
          when={shown().length > 0}
          fallback={
            <ListEmpty
              nav={props.nav}
              firstSteps={props.firstSteps === true && all().length === 0}
              onNew={props.onNew}
            />
          }
        >
          <Rows
            label={listTitle(props.filter, props.vaults)}
            entries={shown()}
            items={items()}
            selected={props.selected}
            onOpen={(id) =>
              props.nav.go(routePath({ page: "entries", filter: props.filter, entry: id }))
            }
            bulk={selecting() ? props.bulk : undefined}
            onDone={() => setSelecting(false)}
            toasts={props.toasts}
          />
        </Show>
        <TrashLink trash={props.trash} />
      </div>
    </section>
  );
};
