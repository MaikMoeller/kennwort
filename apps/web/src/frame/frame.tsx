/**
 * The app frame (DESIGN.md, Aufbau): rail and, from lg, the sidebar on the desktop; list and
 * detail side by side from md; on a phone one screen at a time, under a header with the bell and
 * the lock and above the tab bar
 */

import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import { Icon, type Locale, m, Toaster, type Toasts } from "@kennwort/ui";
import { Lock } from "@kennwort/ui/icons";
import type { JSX } from "@solidjs/web";
import { Match, Show, Switch } from "solid-js";
import type { FilesView } from "../files/files-wiring.tsx";
import type { Waiting } from "../members/own-status.ts";
import type { Navigation } from "../navigation.ts";
import type { FrameNotifications } from "../notifications/notifications-wiring.tsx";
import { EntryDetail } from "./entry-detail.tsx";
import type { Saved } from "./entry-detail-parts.tsx";
import { EntryList, type TrashOfList } from "./entry-list.tsx";
import type { Bulk } from "./entry-select.tsx";
import { GeneratorPage, NotFoundPage } from "./pages.tsx";
import { Rail } from "./rail.tsx";
import {
  type NameRows,
  SettingsChild,
  SettingsPage,
  type SettingsProps,
} from "./settings-page.tsx";
import { type CompanySwitch, Sidebar } from "./sidebar.tsx";
import { TabBar } from "./tab-bar.tsx";
import { TeamPage } from "./team-page.tsx";
import type { ShownVault } from "./vault-access.tsx";

type FrameProps = {
  /** What was just done, on every page */
  toasts: Toasts;
  nav: Navigation;
  onLock: () => void;
  onLocale: (locale: Locale) => void;
  onAddDevice: () => void;
  /** Whose account it is (#178), and the rows of the settings for its and the company's name */
  account?: string | undefined;
  names?: NameRows | undefined;
  /** The device list in the settings (K-303); the app passes it with the session's token */
  devices?: (() => JSX.Element) | undefined;
  /** The members page (K-304); the app passes it with session and API */
  members?: (() => JSX.Element) | undefined;
  /** The vaults the app loaded and their page (K-305) */
  vaults?: (() => ShownVault[] | undefined) | undefined;
  vaultsPage?: (() => JSX.Element) | undefined;
  /** The import (K-501); the app passes it with the vaults and the entry store */
  importPage?: (() => JSX.Element) | undefined;
  /** The export (K-504); the settings offer it only to owners and admins (`canExport`) */
  exportPage?: (() => JSX.Element) | undefined;
  canExport?: boolean | undefined;
  /** „Protokoll“ (#184): the audit log; the settings offer it to whom `canExport` names */
  auditPage?: (() => JSX.Element) | undefined;
  /** Konto → Notfallzugriff (K-307 part d); the app passes it with session, API and vaults */
  emergencyPage?: ((toasts: Toasts) => JSX.Element) | undefined;
  /** Konto → Schlüssel erneuern (K-307 part e); the app passes it with session, API and vaults */
  renewPage?: (() => JSX.Element) | undefined;
  /** Konto → Passphrase ändern (issue #185); the app passes it with session and API */
  passphrasePage?: (() => JSX.Element) | undefined;
  /** The entries from the vaults (K-306) and what list and detail do with them */
  entries?: (() => ShownEntry[] | undefined) | undefined;
  vaultName?: ((id: string) => string) | undefined;
  onNewEntry?: (() => void) | undefined;
  /** The first start (#179): an owner's first steps, and whom a new member waits for */
  firstSteps?: boolean | undefined;
  waiting?: Waiting | undefined;
  /** The first load still runs: more entries may come (#325) */
  loading?: boolean | undefined;
  onEditEntry?: ((entry: ShownEntry) => void) | undefined;
  /** The inline editor (entries-wiring.tsx): while it is open it takes the entry pane */
  editing?: (() => boolean) | undefined;
  editor?: (() => JSX.Element) | undefined;
  onShareEntry?: ((entry: ShownEntry) => void) | undefined;
  /** A one-time link to an entry for someone without an account (K-601) */
  onLinkEntry?: ((entry: ShownEntry) => void) | undefined;
  /** A QR label for the device an entry is for (K-605) */
  onLabelEntry?: ((entry: ShownEntry) => void) | undefined;
  /** The companies of the account and the switch between them (K-605), for the sidebar */
  companies?: CompanySwitch | undefined;
  /** Einstellungen → „Firmen“ (K-605) */
  companiesPage?: (() => JSX.Element) | undefined;
  /** Einstellungen → „Datenschutz“ (K-607) */
  privacyPage?: (() => JSX.Element) | undefined;
  /** „Einmal-Links“ in the rail (K-601): a link for a free text and the account's links */
  linksPage?: (() => JSX.Element) | undefined;
  /** „Sicherheit“ (K-603): weak, reused and leaked passwords and the monthly report */
  securityPage?: (() => JSX.Element) | undefined;
  onFavoriteEntry?: ((entry: ShownEntry) => Promise<Saved>) | undefined;
  /** Deleting an entry and the trash of a list (issue 176, entry-trash.tsx) */
  onDeleteEntry?: ((entry: ShownEntry) => void) | undefined;
  /** Moving an entry to another vault, and what the list does with several entries at once */
  onMoveEntry?: ((entry: ShownEntry) => void) | undefined;
  onHistoryEntry?: ((entry: ShownEntry) => void) | undefined;
  bulk?: Bulk | undefined;
  /** The files attached to an entry (#195) */
  files?: FilesView | undefined;
  trash?: TrashOfList | undefined;
  /** A vault link this account cannot open: what shows instead of its entries (K-305) */
  noAccess?: ((vaultId: string) => JSX.Element | undefined) | undefined;
  /** The bell and the page of the notifications (K-602) */
  notifications?: FrameNotifications | undefined;
  /** What the app has to say on every page (offline): on a phone a band above the tab bar */
  notice?: (() => JSX.Element) | undefined;
};

/** What the settings link to: only the pages the app hands to the frame */
// The devices and names go apart from these: the spread is read anew on every change, which would
// build their sections anew and lose what they show (a passkey just set up)
const settingsLinks = (props: FrameProps): Omit<SettingsProps, "devices" | "names"> => ({
  onLocale: props.onLocale,
  onAddDevice: props.onAddDevice,
  onImport: props.importPage ? () => props.nav.go("/import") : undefined,
  onExport: props.exportPage && props.canExport ? () => props.nav.go("/export") : undefined,
  onAudit: props.auditPage && props.canExport ? () => props.nav.go("/audit") : undefined,
  onEmergency: props.emergencyPage ? () => props.nav.go("/emergency") : undefined,
  onPassphrase: props.passphrasePage ? () => props.nav.go("/passphrase") : undefined,
  onRenew: props.renewPage ? () => props.nav.go("/renew") : undefined,
  onCompanies: props.companiesPage ? () => props.nav.go("/companies") : undefined,
  onPrivacy: props.privacyPage ? () => props.nav.go("/privacy") : undefined,
});

/** The phone's header, on every page: the bell and the lock, which the desktop has in the rail */
const PhoneHeader = (props: { bell: JSX.Element; onLock: () => void }) => (
  <header class="flex min-h-12 shrink-0 items-center justify-end gap-1 border-b border-border bg-muted px-2 pt-[env(safe-area-inset-top)] md:hidden">
    {props.bell}
    <button
      type="button"
      aria-label={m.lock()}
      class="grid size-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent"
      onClick={() => props.onLock()}
    >
      <Icon icon={Lock} size={20} />
    </button>
  </header>
);

export const Frame = (props: FrameProps) => {
  const route = () => props.nav.route();
  /** The sidebar beside the pages it links to, so a click there stays in the same frame */
  const sidebar = () => (
    <Sidebar
      nav={props.nav}
      vaults={props.vaults?.()}
      entries={props.entries?.()}
      security={Boolean(props.securityPage)}
      companies={props.companies}
      trash={props.trash}
    />
  );
  return (
    <div class="flex h-dvh flex-col md:flex-row">
      <nav aria-label={m.ui_skip_to_content()}>
        <a
          href="#main-content"
          class="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-xs focus:font-medium focus:text-primary-foreground"
        >
          {m.ui_skip_to_content()}
        </a>
      </nav>
      <PhoneHeader bell={props.notifications?.bell("header")} onLock={props.onLock} />
      <Rail
        nav={props.nav}
        onLock={props.onLock}
        account={props.account}
        bell={props.notifications ? () => props.notifications?.bell("rail") : undefined}
      />
      <Switch>
        <Match
          when={(() => {
            const r = route();
            return r.page === "entries" ? r : undefined;
          })()}
        >
          {(entries) => (
            <Show
              when={(() => {
                const f = entries().filter;
                return f.kind === "vault" ? props.noAccess?.(f.id) : undefined;
              })()}
              fallback={
                <>
                  {sidebar()}
                  <main id="main-content" tabindex={-1} class="flex min-h-0 min-w-0 flex-1">
                    <EntryList
                      entries={props.entries?.()}
                      toasts={props.toasts}
                      onNew={props.onNewEntry}
                      firstSteps={props.firstSteps}
                      waiting={props.waiting}
                      loading={props.loading}
                      nav={props.nav}
                      filter={entries().filter}
                      selected={entries().entry}
                      covered={props.editing?.() === true}
                      vaults={props.vaults?.()}
                      vaultName={props.vaultName}
                      security={Boolean(props.securityPage)}
                      bulk={props.bulk}
                      trash={props.trash}
                    />
                    <EntryDetail
                      entries={props.entries?.()}
                      vaultName={props.vaultName}
                      onEdit={props.onEditEntry}
                      onShare={props.onShareEntry}
                      onLink={props.onLinkEntry}
                      onLabel={props.onLabelEntry}
                      onFavorite={props.onFavoriteEntry}
                      onDelete={props.onDeleteEntry}
                      onMove={props.onMoveEntry}
                      onHistory={props.onHistoryEntry}
                      files={props.files}
                      nav={props.nav}
                      filter={entries().filter}
                      selected={entries().entry}
                      editor={props.editing?.() ? props.editor : undefined}
                      toasts={props.toasts}
                    />
                  </main>
                </>
              }
            >
              {(shown) => (
                <>
                  <Sidebar
                    nav={props.nav}
                    vaults={props.vaults?.()}
                    entries={props.entries?.()}
                    companies={props.companies}
                    trash={props.trash}
                  />
                  <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
                    {shown()}
                  </main>
                </>
              )}
            </Show>
          )}
        </Match>
        <Match when={route().page === "generator"}>
          <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
            <GeneratorPage toasts={props.toasts} />
          </main>
        </Match>
        <Match when={route().page === "settings"}>
          <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
            <SettingsPage {...settingsLinks(props)} devices={props.devices} names={props.names} />
          </main>
        </Match>
        {/* /members and /team are separate matches, so going between them mounts the list anew
            and it reloads: someone may have joined since */}
        <Match when={route().page === "members" && props.members}>
          <TeamPage nav={props.nav} tab="members">
            {props.members?.()}
          </TeamPage>
        </Match>
        <Match when={route().page === "team" && props.members}>
          <TeamPage nav={props.nav} tab="members">
            {props.members?.()}
          </TeamPage>
        </Match>
        <Match when={(route().page === "team" || route().page === "vaults") && props.vaultsPage}>
          <TeamPage nav={props.nav} tab="vaults">
            {props.vaultsPage?.()}
          </TeamPage>
        </Match>
        <Match when={route().page === "import" && props.importPage}>
          <SettingsChild nav={props.nav}>{props.importPage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "export" && props.exportPage}>
          <SettingsChild nav={props.nav}>{props.exportPage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "audit" && props.auditPage}>
          <SettingsChild nav={props.nav}>{props.auditPage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "emergency" && props.emergencyPage}>
          <SettingsChild nav={props.nav}>{props.emergencyPage?.(props.toasts)}</SettingsChild>
        </Match>
        <Match when={route().page === "links" && props.linksPage}>
          <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
            {props.linksPage?.()}
          </main>
        </Match>
        <Match when={route().page === "notifications" && props.notifications}>
          <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
            {props.notifications?.page()}
          </main>
        </Match>
        <Match when={route().page === "security" && props.securityPage}>
          {sidebar()}
          <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
            {props.securityPage?.()}
          </main>
        </Match>
        <Match when={route().page === "companies" && props.companiesPage}>
          <SettingsChild nav={props.nav}>{props.companiesPage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "privacy" && props.privacyPage}>
          <SettingsChild nav={props.nav}>{props.privacyPage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "renew" && props.renewPage}>
          <SettingsChild nav={props.nav}>{props.renewPage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "passphrase" && props.passphrasePage}>
          <SettingsChild nav={props.nav}>{props.passphrasePage?.()}</SettingsChild>
        </Match>
        <Match when={route().page === "not-found"}>
          <main id="main-content" tabindex={-1} class="flex min-h-0 flex-1">
            <NotFoundPage nav={props.nav} />
          </main>
        </Match>
      </Switch>
      {props.notice?.()}
      <TabBar nav={props.nav} />
      <Toaster toasts={props.toasts} />
    </div>
  );
};
