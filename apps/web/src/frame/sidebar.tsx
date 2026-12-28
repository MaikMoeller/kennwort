/** The sidebar from lg: company, the lists, the vaults (personal first), the note on encryption at the bottom */

import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { Badge, cn, Icon, m, selectClass } from "@kennwort/ui";
import type { IconNode } from "@kennwort/ui/icons";
import {
  Archive,
  List,
  Share2,
  ShieldCheck,
  ShieldExclamationPoint,
  Star,
  Trash2,
  TriangleExclamationPoint,
  Users,
} from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { toChangeCount } from "../filter.ts";
import type { Navigation } from "../navigation.ts";
import type { ListFilter } from "../routes.ts";
import { listedVaults, type TrashOfList } from "./entry-list.tsx";
import { Link } from "./link.tsx";
import type { ShownVault } from "./vault-access.tsx";

const sameFilter = (a: ListFilter, b: ListFilter) =>
  a.kind === b.kind && (a.kind !== "vault" || (b.kind === "vault" && a.id === b.id));

const Item = (props: {
  nav: Navigation;
  href: string;
  filter: ListFilter;
  icon: IconNode;
  label: string;
  trailing?: JSX.Element;
}) => {
  const current = () => {
    const route = props.nav.route();
    return route.page === "entries" && sameFilter(route.filter, props.filter);
  };
  return (
    <Link
      nav={props.nav}
      href={props.href}
      current={current()}
      class={cn(
        "group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors",
        current() ? "bg-accent text-foreground" : "hover:bg-accent",
      )}
    >
      <Icon icon={props.icon} />
      <span class="flex-1 truncate">{props.label}</span>
      {props.trailing}
    </Link>
  );
};

/** The companies of the account (K-605): which one is on screen and how to put another there */
export type CompanySwitch = {
  options: () => { id: string; name: string }[];
  activeId: () => string | undefined;
  busy: () => boolean;
  onSwitch: (id: string) => void;
};

/**
 * The company's name, or a switch between the companies when the account has more than one; „Eigene
 * Firma“ while no policy signs one (#178)
 */
const CompanyName = (props: { companies?: CompanySwitch | undefined }) => (
  <Show
    when={props.companies && props.companies.options().length > 1 ? props.companies : undefined}
    fallback={
      <p class="px-2 py-1 font-semibold wrap-anywhere">
        {props.companies?.options()[0]?.name ?? m.companies_home()}
      </p>
    }
  >
    {(companies) => (
      <select
        aria-label={m.companies_switch()}
        class={cn(selectClass, "mx-2 mb-1 font-semibold")}
        value={companies().activeId()}
        disabled={companies().busy()}
        onChange={(event) => companies().onSwitch(event.currentTarget.value)}
      >
        <For each={companies().options()}>
          {(option) => <option value={option.id}>{option.name}</option>}
        </For>
      </select>
    )}
  </Show>
);

const Heading = (props: { children: JSX.Element }) => (
  <h2 class="mt-4 mb-1 px-2 text-[11px] font-semibold tracking-[.04em] text-muted-foreground uppercase">
    {props.children}
  </h2>
);

/** A shared vault's people: a small Users icon and their number, named for screen readers */
const MemberCount = (props: { count: number }) => (
  <span
    class="flex items-center gap-0.5 text-xs text-muted-foreground group-hover:text-foreground group-aria-[current=page]:text-foreground"
    title={m.sidebar_vault_members({ count: props.count })}
  >
    <Icon icon={Users} size={12} />
    <span aria-hidden="true">{props.count}</span>
    <span class="sr-only">{m.sidebar_vault_members({ count: props.count })}</span>
  </span>
);

export const Sidebar = (props: {
  nav: Navigation;
  vaults?: ShownVault[] | undefined;
  entries?: ShownEntry[] | undefined;
  /** Whether the security overview (K-603) is there to link to */
  security?: boolean | undefined;
  companies?: CompanySwitch | undefined;
  trash?: TrashOfList | undefined;
}) => (
  <aside
    class="hidden min-h-0 w-58 shrink-0 flex-col border-r border-border bg-muted p-3 lg:flex"
    aria-label={m.nav_sections()}
  >
    <CompanyName companies={props.companies} />
    <nav
      aria-label={m.nav_entries()}
      class="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-0.5 overflow-y-auto"
    >
      <Item
        nav={props.nav}
        href="/entries"
        filter={{ kind: "all" }}
        icon={List}
        label={m.nav_all()}
      />
      <Item
        nav={props.nav}
        href="/favorites"
        filter={{ kind: "favorites" }}
        icon={Star}
        label={m.nav_favorites()}
      />
      <Item
        nav={props.nav}
        href="/to-change"
        filter={{ kind: "to-change" }}
        icon={TriangleExclamationPoint}
        label={m.nav_to_change()}
        trailing={
          // No „0“: a count is there only when there is something to count (issue 199)
          <Show when={toChangeCount(props.entries ?? [])}>
            {(count) => <Badge variant="outline">{count()}</Badge>}
          </Show>
        }
      />
      <Show when={props.entries?.some((entry) => entry.sharedBy !== undefined)}>
        <Item
          nav={props.nav}
          href="/shared"
          filter={{ kind: "shared" }}
          icon={Share2}
          label={m.nav_shared()}
        />
      </Show>
      <Show when={props.security}>
        <Link
          nav={props.nav}
          href="/security"
          current={props.nav.route().page === "security"}
          class={cn(
            "flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors",
            props.nav.route().page === "security" ? "bg-accent text-foreground" : "hover:bg-accent",
          )}
        >
          <Icon icon={ShieldExclamationPoint} />
          <span class="flex-1 truncate">{m.nav_security()}</span>
        </Link>
      </Show>
      <Show when={props.trash?.total()}>
        {(count) => (
          <button
            type="button"
            class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent"
            onClick={() => props.trash?.open({ kind: "all" })}
          >
            <Icon icon={Trash2} />
            <span class="flex-1 truncate">{m.trash_title()}</span>
            <Badge variant="outline">{count()}</Badge>
          </button>
        )}
      </Show>
      <Heading>{m.nav_vaults()}</Heading>
      {/* By ID: a link built anew with every sync would lose the focus and a click under way */}
      <For each={listedVaults(props.vaults)} keyed={(vault) => vault.id}>
        {(vault) => (
          <Item
            nav={props.nav}
            href={`/vaults/${vault().id}`}
            filter={{ kind: "vault", id: vault().id }}
            icon={vault().members > 1 ? Users : Archive}
            label={vault().name}
            trailing={vault().members > 1 ? <MemberCount count={vault().members} /> : undefined}
          />
        )}
      </For>
      <Show when={props.vaults}>
        <Link
          nav={props.nav}
          href="/vaults"
          current={props.nav.route().page === "vaults"}
          class={cn(
            "flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors",
            props.nav.route().page === "vaults"
              ? "bg-accent text-foreground"
              : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          {m.vaults_all()}
        </Link>
      </Show>
    </nav>
    <p class="mt-auto flex gap-2 px-2 text-xs text-muted-foreground">
      <Icon icon={ShieldCheck} class="shrink-0 text-success" />
      {m.sidebar_encrypted()}
    </p>
  </aside>
);
