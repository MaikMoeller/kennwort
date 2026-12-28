/**
 * The list of entries: title of the list, search ("/"), below lg, where there is no sidebar, the
 * filter chips with the choice of a vault, and on the phone in every row the entry's vault, which
 * wider screens have in the sidebar or the detail; choosing an entry opens it in the URL, so the
 * phone shows it on its own screen (DESIGN.md, Aufbau)
 */

import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import {
  Button,
  cn,
  Icon,
  type ListItem,
  m,
  SearchInput,
  selectClass,
  type Toasts,
  toggleVariants,
} from "@kennwort/ui";
import { Plus, Trash2 } from "@kennwort/ui/icons";
import { createMemo, createSignal, For, Show } from "solid-js";
import { shownEntries, toChangeCount } from "../filter.ts";
import type { Waiting } from "../members/own-status.ts";
import type { Navigation } from "../navigation.ts";
import { type ListFilter, routePath, sameFilter } from "../routes.ts";
import { CopyList } from "./entry-copy.tsx";
import { createPortions } from "./entry-portions.ts";
import { createRows } from "./entry-rows.tsx";
import { type Bulk, SelectList, SelectToggle, selectable } from "./entry-select.tsx";
import { WaitingNotice } from "./first-start.tsx";
import { Link } from "./link.tsx";
import { ListEmpty, MoreLoading } from "./list-empty.tsx";
import { membersOf, type ShownVault, VaultAccess } from "./vault-access.tsx";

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

/** No vault has this ID: it opens the trash instead of a list */
const TRASH = "trash";

/** The way to one vault below lg: a native selection beside the chips, chosen by the URL like them */
const VaultChoice = (props: {
  nav: Navigation;
  filter: ListFilter;
  vaults?: ShownVault[] | undefined;
  trash?: TrashOfList | undefined;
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
        if (id === TRASH) return props.trash?.open({ kind: "all" });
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
      {/* Here it takes no room of its own; its link is below the list, far down with many entries */}
      <Show when={props.trash?.total()}>
        <option value={TRASH}>{m.trash_title()}</option>
      </Show>
    </select>
  );
};

/** The chips and the choice of a vault, which the sidebar replaces from lg */
const Filters = (props: {
  nav: Navigation;
  filter: ListFilter;
  chips: ReturnType<typeof chips>;
  vaults?: ShownVault[] | undefined;
  trash?: TrashOfList | undefined;
}) => (
  <nav aria-label={m.list_filters()} class="flex flex-wrap gap-2 lg:hidden">
    {/* By kind: a chip built anew with every sync would lose the focus and a click under way */}
    <For each={props.chips} keyed={(chip) => chip.kind}>
      {(chip) => (
        <Link
          nav={props.nav}
          href={chip().href}
          current={props.filter.kind === chip().kind}
          class="flex min-h-11 items-center"
        >
          <span
            class={toggleVariants()}
            data-state={props.filter.kind === chip().kind ? "on" : "off"}
          >
            {chip().label}
          </span>
        </Link>
      )}
    </For>
    <VaultChoice nav={props.nav} filter={props.filter} vaults={props.vaults} trash={props.trash} />
  </nav>
);

/** The entries to open or, while choosing several (issue 176), to tick */
const Rows = (props: {
  label: string;
  entries: ShownEntry[];
  /** The whole list, of which `entries` are only a part while it is still being drawn */
  all: ShownEntry[];
  items: ListItem[];
  places: ReadonlyMap<string, number>;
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
        places={props.places}
        toasts={props.toasts}
      />
    }
  >
    {(bulk) => (
      <SelectList
        label={props.label}
        entries={props.entries}
        all={props.all}
        bulk={bulk()}
        onDone={props.onDone}
      />
    )}
  </Show>
);

/** The trash of a list (issue 176): how many entries it holds and how to open it */
export type TrashOfList = {
  count: (filter: ListFilter) => number;
  /** How many the trash of every vault holds: the way there without the list (#326) */
  total: () => number;
  open: (filter: ListFilter) => void;
};

/** „Papierkorb · N“ under the list, while the trash of the list holds anything (issue 176) */
const TrashLink = (props: { trash?: TrashOfList | undefined; filter: ListFilter }) => {
  const count = createMemo(() => props.trash?.count(props.filter) ?? 0);
  return (
    <Show when={count() > 0}>
      <Button
        variant="ghost"
        class="mt-2 w-full justify-start gap-2 px-2 text-muted-foreground hover:text-foreground"
        onClick={() => props.trash?.open(props.filter)}
      >
        <Icon icon={Trash2} /> {m.trash_open({ count: count() })}
      </Button>
    </Show>
  );
};

/** The search and, for an open vault, the way to its people beside it (#274) */
const SearchRow = (props: {
  nav: Navigation;
  filter: ListFilter;
  vaults?: ShownVault[] | undefined;
  search: string;
  onSearch: (text: string) => void;
  /** The first hit: Enter or ArrowDown opens it (issue 199) */
  first: ShownEntry | undefined;
}) => (
  <div class="flex gap-2">
    <div class="min-w-0 flex-1">
      <SearchInput
        label={m.list_search()}
        placeholder={m.list_search_placeholder()}
        shortcut="/"
        value={props.search}
        onInput={(event) => props.onSearch(event.currentTarget.value)}
        onKeyDown={(event) => {
          const first = props.first;
          if ((event.key !== "Enter" && event.key !== "ArrowDown") || !first) return;
          event.preventDefault();
          props.nav.go(routePath({ page: "entries", filter: props.filter, entry: first.id }));
        }}
      />
    </div>
    <VaultAccess nav={props.nav} filter={props.filter} vaults={props.vaults} />
  </div>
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
  trash?: TrashOfList | undefined;
  /** What can be done with several entries at once (issue 176); none offline and in the demo */
  bulk?: Bulk | undefined;
  /** An owner's first steps instead of „Keine Einträge“, while there is no entry at all (#179) */
  firstSteps?: boolean | undefined;
  /** The account waits for its confirmation: the notice above the list says for whom (#179) */
  waiting?: Waiting | undefined;
  /** The first load still runs: the entries there are may not be all (#325) */
  loading?: boolean | undefined;
}) => {
  const [search, setSearch] = createSignal("");
  const [selecting, setSelecting] = createSignal(false);
  const all = () => props.entries ?? [];
  // Opening an entry makes the filter's object anew. Kept while it says the same, it does not make
  // the list go through all entries again, nor the choice of a vault set its value, which has the
  // browser place the whole page once more
  const filter = createMemo(() => props.filter, { equals: sameFilter });
  const shown = createMemo(() => shownEntries(all(), filter(), search()));
  const row = createRows(
    (id) => props.vaultName?.(id) ?? m.vaults_unnamed(),
    () => filter().kind === "to-change",
  );
  const drawn = createPortions(shown);
  const items = createMemo(() => drawn().map(row));
  const places = createMemo(() => new Map(shown().map((entry, at) => [entry.id, at])));
  return (
    <section
      aria-labelledby="list-title"
      class={cn(
        "min-h-0 w-full flex-col border-border md:w-78 md:border-r xl:w-85",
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
            title={listTitle(filter(), props.vaults)}
          >
            {listTitle(filter(), props.vaults)}
          </h1>
          <Show when={props.bulk}>
            <SelectToggle
              on={selecting()}
              any={shown().some(selectable)}
              onToggle={() => setSelecting((on) => !on)}
            />
          </Show>
          <Show when={props.onNew}>
            {(onNew) => (
              <Button onClick={() => onNew()()}>
                <Icon icon={Plus} /> {m.entry_new()}
              </Button>
            )}
          </Show>
        </div>
        <SearchRow
          nav={props.nav}
          filter={filter()}
          vaults={props.vaults}
          search={search()}
          onSearch={setSearch}
          first={shown()[0]}
        />
        <Filters
          nav={props.nav}
          filter={filter()}
          chips={chips(all(), props.security === true)}
          vaults={props.vaults}
          trash={props.trash}
        />
      </div>
      <div class="min-h-0 flex-1 overflow-auto px-2 pb-2">
        <WaitingNotice waiting={props.waiting} />
        <Show
          when={shown().length > 0}
          fallback={
            <ListEmpty
              nav={props.nav}
              loading={props.loading === true}
              firstSteps={props.firstSteps === true && all().length === 0}
              search={search().trim()}
              inAll={
                filter().kind === "all" ? 0 : shownEntries(all(), { kind: "all" }, search()).length
              }
              onNew={props.onNew}
            />
          }
        >
          <Rows
            label={listTitle(filter(), props.vaults)}
            entries={drawn()}
            all={shown()}
            items={items()}
            places={places()}
            selected={props.selected}
            onOpen={(id) =>
              props.nav.go(routePath({ page: "entries", filter: filter(), entry: id }))
            }
            bulk={selecting() ? props.bulk : undefined}
            onDone={() => setSelecting(false)}
            toasts={props.toasts}
          />
          <Show when={props.loading}>
            <MoreLoading />
          </Show>
        </Show>
        <TrashLink trash={props.trash} filter={filter()} />
      </div>
    </section>
  );
};
