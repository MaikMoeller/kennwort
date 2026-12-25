/**
 * What the app shows: setting up a company and accepting an invitation are always reachable; the
 * rest only with an unlocked account, else the unlock screen, or the welcome on a new device (K-303).
 * Another language renders everything anew instead of reloading the page, which would lock it.
 */

import type { LoginInput, ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { LinkApi } from "@kennwort/client/session/links-api.ts";
import { exitReport } from "@kennwort/core";
import { getLocale, type Locale, setLocale } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { createMemo, createSignal, Match, onSettled, Show, Switch, untrack } from "solid-js";
import { AddDevicePage } from "./account/add-device-page.tsx";
import { InvitePage } from "./account/invite-page.tsx";
import { PairPage } from "./account/pair-page.tsx";
import { PassphrasePage } from "./account/passphrase-page.tsx";
import { RecoverCompanyPage } from "./account/recover-company-page.tsx";
import { RecoverPage } from "./account/recover-page.tsx";
import { renewPage } from "./account/renew-route.tsx";
import { SetupPage } from "./account/setup-page.tsx";
import { readDeviceLink, UnlockPage, WelcomePage } from "./account/unlock-page.tsx";
import {
  auditPage,
  devicesFor,
  emergencyPage,
  importPage,
  membersPage,
  noAccessFor,
  OpenLink,
  vaultsPage,
} from "./app-pages.tsx";
import { type AppApi, createStores } from "./app-stores.ts";
import { CompaniesPage } from "./companies/companies-page.tsx";
import { type CompanySwitcher, createCompanySwitch } from "./companies/company-switch.ts";
import { nameRows } from "./companies/name-rows.tsx";
import { EmergencyNotice } from "./emergency/emergency-notice.tsx";
import { createEntryActions } from "./entries/entry-actions.tsx";
import { markToChange } from "./entries/to-change.ts";
import { createToday } from "./entries/today.ts";
import { Frame } from "./frame/frame.tsx";
import { createHandover } from "./handover/handover-wiring.tsx";
import { createLabels } from "./labels/label-wiring.tsx";
import { SecretPage } from "./links/secret-page.tsx";
import { createInvitationLinks } from "./members/invitation-links.ts";
import type { MemberExits } from "./members/member-exit.tsx";
import { createOwnStatus } from "./members/own-status.ts";
import type { BiometricViews } from "./mobile/biometric-views.tsx";
import type { Navigation, TakenFragment } from "./navigation.ts";
import { createNotifications } from "./notifications/notifications-wiring.tsx";
import type { LocalCopy } from "./offline/local-copy.ts";
import { OfflineNotice } from "./offline/offline-notice.tsx";
import { createOfflineView } from "./offline/offline-view.ts";
import { OidcPage } from "./oidc/oidc-page.tsx";
import { createOidcName } from "./oidc/sign-in-button.tsx";
import { ExportPage } from "./parts/parts.ts";
import { ApplyPolicy } from "./policy/policy-section.tsx";
import { privacyPage } from "./privacy/privacy-wiring.tsx";
import { createAccountQueries } from "./queries.ts";
import { createSecurity } from "./security/security-wiring.tsx";
import type { Session } from "./session/session.ts";
import { RotationNotice } from "./vaults/rotation-notice.tsx";
import { namedMarks, peopleOf, vaultViews } from "./vaults/vault-views.ts";

/** What the opened account hands the mobile app's autofill picker (mobile/autofill-sheet.tsx) */
export type AutofillHost = (deps: {
  entries: () => ShownEntry[];
  onSave: (login: LoginInput) => void;
}) => JSX.Element;

/**
 * The vaults while the account is open: loaded when it opens, gone when it locks. So is the cache
 * of what the pages loaded from the server (queries.ts): it lives with the frame, never longer.
 * Without the server the app reads from the offline copy (K-308 part b): it says so, offers no
 * change, and loads anew once the server answers. After every load a manager's client catches up
 * on what its vaults owe since someone left (K-307, P-11).
 */
/** The page to change the passphrase (#185) */
const passphrasePage = (props: { nav: Navigation; session: Session; api: AppApi }) => () => (
  <PassphrasePage nav={props.nav} session={props.session} api={props.api} />
);

const OpenedFrame = (props: {
  nav: Navigation;
  session: Session;
  api: AppApi;
  copy: LocalCopy | undefined;
  onLocale: (next: Locale) => void;
  switcher: CompanySwitcher;
  autofill: AutofillHost | undefined;
  biometric: BiometricViews | undefined;
}) => {
  const queries = createAccountQueries();
  const { entries, sharing, exits, store, exporting, links, loads } = createStores(props);
  // Loaded once the frame is on screen: an effect's compute would load anew on every change of the
  // account state, and the frame lives only as long as the account is open
  onSettled(() => void store.reload());
  const reload = () => store.reload().then(() => undefined);
  const { offline, online } = createOfflineView(() => props.copy, props.session, reload);
  const { canWrite, vaultName, shownVaults } = vaultViews(store);
  const own = createOwnStatus(store, () => props.session.opened()?.accountId, loads.ended);
  const today = createToday();
  /**
   * Every entry this account sees, marked „Zum Ändern“ against all of them (K-306 part 5) and
   * against the device's calendar day (#193)
   */
  const allEntries = createMemo(() =>
    markToChange(
      namedMarks([...entries.entries(), ...sharing.entries()], peopleOf(store)),
      today(),
    ),
  );
  const security = createSecurity({ ...props, store, loads, entries: allEntries, vaultName });
  const memberExits: MemberExits = {
    onLeft: reload,
    report: (accountId) => exitReport(accountId, entries.seen()),
    vaultName,
  };
  const Editor = entries.editor;
  const ShareDialog = sharing.dialog;
  const notifications = createNotifications(props, store);
  const handover = createHandover(props, {
    store,
    stored: entries.stored,
    saveImport: entries.saveImport,
  });
  const labels = createLabels();
  const actions = createEntryActions(entries, store, vaultName, props.nav);
  // The links of the invitations made since unlocking: gone with this frame at the lock (P-08)
  const invitationLinks = createInvitationLinks();
  return (
    <QueryClientProvider client={queries}>
      <Frame
        nav={props.nav}
        onLock={() => props.session.lock()}
        onLocale={props.onLocale}
        onAddDevice={() => props.nav.go("/link")}
        members={membersPage(props, memberExits, invitationLinks)}
        vaults={shownVaults}
        entries={allEntries}
        vaultName={vaultName}
        onNewEntry={canWrite() ? online(entries.startNew) : undefined}
        firstSteps={own.firstSteps()}
        waiting={own.waiting()}
        onEditEntry={online(entries.startChange)}
        editing={entries.editing}
        editor={() => <Editor nav={props.nav} vaults={store} offline={offline()} />}
        onFavoriteEntry={online(entries.toggleFavorite)}
        onShareEntry={online(sharing.start)}
        onLinkEntry={online(links.start)}
        onLabelEntry={labels.start}
        onDeleteEntry={online(actions.startDelete)}
        trash={online(actions.trash)}
        onMoveEntry={online(actions.moveOne())}
        bulk={online(actions.bulk())}
        companies={props.switcher}
        companiesPage={() => (
          <CompaniesPage session={props.session} api={props.api} switcher={props.switcher} />
        )}
        linksPage={links.page}
        securityPage={security.page}
        noAccess={noAccessFor(props, store, entries.editing)}
        notifications={notifications}
        vaultsPage={vaultsPage(props, { store, exits, entries: allEntries }, handover)}
        importPage={importPage(props.nav, store, allEntries, () => online(entries.saveImport))}
        exportPage={() => <ExportPage deps={exporting} />}
        canExport={exporting.allowed()}
        auditPage={auditPage(props, store, exporting.allowed)}
        privacyPage={privacyPage(props, store, exporting.allowed)}
        emergencyPage={emergencyPage(props, shownVaults)}
        renewPage={renewPage(props, store, reload)}
        passphrasePage={passphrasePage(props)}
        devices={devicesFor(props)}
        account={own.name()}
        names={nameRows(props, own, memberExits)}
        notice={() => <OfflineNotice offline={offline()} syncedAt={props.copy?.syncedAt()} />}
      />
      <ShareDialog vaults={store} />
      {links.dialog()}
      {handover.startDialog()}
      {handover.finishDialog()}
      {labels.dialog()}
      {actions.dialogs()}
      <RotationNotice vaults={shownVaults()} />
      <EmergencyNotice api={props.api} session={props.session} nav={props.nav} />
      {notifications.live(entries.pullVault)}
      {props.autofill?.({ entries: allEntries, onSave: inPane(props.nav, entries.startNewLogin) })}
    </QueryClientProvider>
  );
};

/** Opens the editor where it lives, in the entry pane, from any page (the mobile autofill) */
const inPane =
  <T,>(nav: Navigation, open: (value: T) => void) =>
  (value: T) => {
    open(value);
    if (nav.route().page !== "entries") nav.go("/entries");
  };

/** The fragment meant for a page, empty for any other */
const hashFor = (shown: TakenFragment, page: TakenFragment["page"]) =>
  shown.page === page ? shown.hash : "";

/** A one-time link (K-601): no account, anew for every link taken; it fetches only on a click */
const secretRoute = (
  fetchId: string,
  link: () => TakenFragment,
  fetchLink: LinkApi["fetchLink"],
) => (
  <Show when={link()} keyed>
    {(shown) => (
      <SecretPage fetchId={fetchId} hash={hashFor(shown, "secret")} fetchLink={fetchLink} />
    )}
  </Show>
);

/** The interface's texts and the page's language */
const applyLocale = (next: Locale) => {
  setLocale(next, { reload: false });
  document.documentElement.lang = next;
};

/** Every key press or click pushes the automatic lock back (P-03), as long as the app is on screen */
const touchOnInput = (session: Session) => {
  const touch = () => session.touch();
  document.addEventListener("pointerdown", touch);
  document.addEventListener("keydown", touch);
  return () => {
    document.removeEventListener("pointerdown", touch);
    document.removeEventListener("keydown", touch);
  };
};

export const App = (props: {
  nav: Navigation;
  session: Session;
  api: AppApi;
  /** The fragment the app was opened with (takeStartFragment); later ones come from `nav` */
  hash: string;
  /** The device's offline copy (K-308 part b); without it the app needs the server */
  copy?: LocalCopy;
  /** A one-time link's fetch (K-601), made without the device's name; the API's own by default */
  fetchLink?: LinkApi["fetchLink"];
  /** Only in the mobile app: the autofill picker (K-802), and fingerprint and face (#277) */
  autofill?: AutofillHost | undefined;
  biometric?: BiometricViews | undefined;
}) => {
  const [otherAccount, setOtherAccount] = createSignal(false);
  const [locale, setShownLocale] = createSignal(getLocale());
  const changeLocale = (next: Locale) => {
    applyLocale(next);
    setShownLocale(next);
  };
  const route = () => props.nav.route();
  // The last secret fragment and the page it is for: first the one the app was opened with
  // (takeStartFragment has already dropped it from the address), then each one a link opened in
  // the same tab brings (navigation.onFragment). Deliberately read once: the page the app was
  // opened on decides what that fragment is. The path is a plain signal, never async.
  const [link, setLink] = createSignal<TakenFragment>({
    page: untrack(() => route().page),
    hash: untrack(() => props.hash),
  });
  onSettled(() => props.nav.onFragment((taken) => setLink(taken)));
  onSettled(() => touchOnInput(props.session));
  const invite = () => {
    const r = route();
    return r.page === "invite" ? r : undefined;
  };
  const secret = () => {
    const r = route();
    return r.page === "secret" ? r : undefined;
  };
  // The switch between the companies of the account (K-605): outside the frame, which it rebuilds
  const switcher = createCompanySwitch(props.session.companies, props.nav);
  // The identity provider's name for the sign-in button (K-604), none without one
  const oidc = createOidcName(props.api);
  return (
    <Show when={locale()} keyed>
      {(_locale) => (
        <Switch>
          {/* Each secret page anew for every link taken, as its form reads the link once:
              the kit's link carries the Secret Key (P-12), the pairing link the pairing secret
              (P-04), the invitation its secret (P-08) */}
          <Match when={secret()}>
            {(r) => secretRoute(r().id, link, props.fetchLink ?? props.api.fetchLink)}
          </Match>
          <Match when={route().page === "unlock"}>
            <Show when={link()} keyed>
              {(shown) => (
                <UnlockPage
                  nav={props.nav}
                  session={props.session}
                  link={readDeviceLink(hashFor(shown, "unlock"))}
                  onUnlocked={() => props.nav.replace("/entries")}
                  biometric={props.biometric}
                />
              )}
            </Show>
          </Match>
          <Match when={route().page === "recover"}>
            <RecoverPage nav={props.nav} session={props.session} />
          </Match>
          <Match when={route().page === "recover-company"}>
            <RecoverCompanyPage nav={props.nav} session={props.session} api={props.api} />
          </Match>
          <Match when={route().page === "pair"}>
            <PairPage nav={props.nav} session={props.session} api={props.api} />
          </Match>
          <Match when={route().page === "link" && props.session.opened()}>
            <Show when={link()} keyed>
              {(shown) => (
                <AddDevicePage
                  nav={props.nav}
                  session={props.session}
                  api={props.api}
                  link={hashFor(shown, "link") || undefined}
                />
              )}
            </Show>
          </Match>
          <Match when={route().page === "setup"}>
            <SetupPage nav={props.nav} session={props.session} />
          </Match>
          <Match when={invite()}>
            {(r) => (
              <Show when={link()} keyed>
                {(shown) => (
                  <InvitePage
                    nav={props.nav}
                    session={props.session}
                    api={props.api}
                    id={r().id}
                    hash={hashFor(shown, "invite")}
                  />
                )}
              </Show>
            )}
          </Match>
          <Match when={route().page === "open"}>
            <OpenLink nav={props.nav} />
          </Match>
          <Match when={route().page === "oidc"}>
            <Show when={link()} keyed>
              {(shown) => (
                <OidcPage
                  nav={props.nav}
                  session={props.session}
                  api={props.api}
                  hash={hashFor(shown, "oidc")}
                />
              )}
            </Show>
          </Match>
          <Match when={!props.session.opened()}>
            <Show
              when={props.session.device() || otherAccount()}
              fallback={
                <WelcomePage nav={props.nav} onUnlock={() => setOtherAccount(true)} oidc={oidc()} />
              }
            >
              <UnlockPage
                nav={props.nav}
                session={props.session}
                oidc={oidc()}
                biometric={props.biometric}
              />
            </Show>
          </Match>
          <Match when={props.session.opened()}>
            {/* Anew for each company on screen (K-605): its own stores, cache and policy; the
                offline copy is the home's only */}
            <Show when={props.session.companies.activeId()} keyed>
              {(_active) => {
                // Read once per company on screen: the frame is built anew for the next one
                const copy = untrack(() =>
                  props.session.companies.atHome() ? props.copy : undefined,
                );
                return (
                  <>
                    <ApplyPolicy session={props.session} api={props.api} />
                    <OpenedFrame
                      nav={props.nav}
                      session={props.session}
                      api={props.api}
                      copy={copy}
                      onLocale={changeLocale}
                      switcher={switcher}
                      autofill={props.autofill}
                      biometric={props.biometric}
                    />
                  </>
                );
              }}
            </Show>
          </Match>
        </Switch>
      )}
    </Show>
  );
};
