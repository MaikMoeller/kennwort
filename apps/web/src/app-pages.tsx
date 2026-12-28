/**
 * Pages the open app hands to its frame with what they need from the stores (app.tsx): the import,
 * members, the vaults, emergency access and the way to ask for access to a vault this account
 * cannot open.
 */
import type { ShownEntry } from "@kennwort/client/entries/entries.ts";
import type { VaultDeps } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes } from "@kennwort/core";
import { m, pageClass, type Toasts } from "@kennwort/ui";
import { onSettled, Show } from "solid-js";
import { PasskeySection } from "./account/passkey-section.tsx";
import { openTarget } from "./deep-link.ts";
import type { EmergencyPageApi } from "./emergency/emergency-page.tsx";
import { writableVaults } from "./entries/entries-wiring.tsx";
import type { ExportPageDeps } from "./export/export-page.tsx";
import { DevicesSection } from "./frame/devices-section.tsx";
import type { ImportDeps } from "./import/import-page.tsx";
import type { InvitationLinks } from "./members/invitation-links.ts";
import type { MemberExits } from "./members/member-exit.tsx";
import type { BiometricViews } from "./mobile/biometric-views.tsx";
import type { Navigation } from "./navigation.ts";
import { OidcSection } from "./oidc/oidc-section.tsx";
import { ownServer } from "./own-server.ts";
import {
  AuditSection,
  EmergencyPage,
  ExportPage,
  ImportPage,
  MembersPage,
  VaultsPage,
} from "./parts/parts.ts";
import type { Session } from "./session/session.ts";
import { NoAccess } from "./vaults/no-access.tsx";
import { VaultClosed } from "./vaults/vault-closed.tsx";
import { requestAccess, vaultIdOf } from "./vaults/vault-members.ts";
import type { VaultStore } from "./vaults/vault-store.ts";

type MembersApi = Parameters<typeof MembersPage>[0]["api"];
type VaultsProps = Parameters<typeof VaultsPage>[0];
type DevicesApi = Parameters<typeof DevicesSection>[0]["api"] &
  Parameters<typeof OidcSection>[0]["api"];

/**
 * The identity provider, the passkeys that unlock and the device list in the settings (K-303,
 * K-604, K-707), with the session's token; signing this device out forgets the account here.
 * Passkeys only for the account this device unlocks, not a further company's (K-605)
 */
export const devicesFor =
  (props: {
    api: DevicesApi;
    session: Session;
    nav: Navigation;
    biometric?: BiometricViews | undefined;
  }) =>
  () => (
    <Show when={props.session.opened()?.token}>
      {(token) => (
        <>
          <OidcSection token={token()} api={props.api} />
          <Show
            when={(() => {
              const opened = props.session.opened();
              return opened && encodeBytes(opened.accountId) === props.session.device()?.accountId
                ? opened.state.passkeys
                : undefined;
            })()}
          >
            {(passkeys) => (
              <>
                {props.session.biometric && props.biometric?.section(props.session.biometric)}
                <PasskeySection passkeys={passkeys()} unlock={props.session.passkey} />
              </>
            )}
          </Show>
          <DevicesSection
            token={token()}
            api={props.api}
            kitMissing={props.session.kitMissing}
            onSignedOut={() => {
              props.session.forget();
              props.nav.replace("/entries");
            }}
          />
        </>
      )}
    </Show>
  );

/** The log (#184) with the open account and who may read it */
export const auditPage =
  (
    props: Pick<Parameters<typeof AuditSection>[0], "api" | "session">,
    store: VaultStore,
    allowed: () => boolean,
  ) =>
  () => <AuditSection api={props.api} session={props.session} store={store} allowed={allowed} />;

/** The import (K-501) with where it may write, what is there already, and the write */
export const importPage =
  (
    nav: Navigation,
    store: VaultStore,
    entries: () => ShownEntry[],
    files: ImportDeps["files"],
    { save, settled }: Pick<ImportDeps, "save" | "settled">,
  ) =>
  () => {
    const deps: ImportDeps = {
      vaults: () => writableVaults(store),
      existing: (vaultIdText) => entries().filter((e) => e.vault === vaultIdText),
      files,
      save,
      settled,
    };
    return <ImportPage nav={nav} deps={deps} />;
  };

/** The export (K-504), which can take the attached files along (#195) */
export const exportPage = (deps: ExportPageDeps, files: ExportPageDeps["files"]) => () => (
  <ExportPage deps={{ ...deps, files }} />
);

/**
 * The members of the company, with the links of the invitations made since unlocking (P-08) and the
 * vaults to offer someone just confirmed (#326)
 */
export const membersPage =
  (
    props: { api: MembersApi & VaultDeps; session: Session },
    exits: MemberExits,
    links: InvitationLinks,
    store: VaultStore,
  ) =>
  () => (
    <MembersPage
      session={props.session}
      api={props.api}
      origin={ownServer()}
      exits={exits}
      links={links}
      vaults={{ api: props.api, store }}
    />
  );

/**
 * The vaults; handing one over shows only where it is possible. The address of a vault this account
 * cannot open says so, like the address of its entries; one that was deleted, the page itself (#274)
 */
export const vaultsPage =
  (
    props: Pick<VaultsProps, "nav" | "api" | "session">,
    stores: Pick<VaultsProps, "store" | "exits" | "entries" | "toasts">,
    handover: { possible: () => boolean; open: NonNullable<VaultsProps["onHandOver"]> },
  ) =>
  () => (
    <Show
      when={(() => {
        const route = props.nav.route();
        const vault = route.page === "vaults" ? route.vault : undefined;
        return vault !== undefined && isForeign(stores.store, vault)
          ? foreignVault(props, vault)
          : undefined;
      })()}
      fallback={
        <VaultsPage
          nav={props.nav}
          store={stores.store}
          api={props.api}
          session={props.session}
          exits={stores.exits}
          entries={stores.entries}
          toasts={stores.toasts}
          onHandOver={handover.possible() ? handover.open : undefined}
        />
      }
    >
      {(noAccess) => <>{noAccess()}</>}
    </Show>
  );

/** Konto → Notfallzugriff (K-307 part d) with the vaults it may grant and the frame's toasts */
export const emergencyPage =
  (props: { api: EmergencyPageApi; session: Session }, store: VaultStore) => (toasts: Toasts) => {
    const loaded = () => {
      const shown = store.shown();
      return shown.state === "ready" ? shown : undefined;
    };
    return (
      <EmergencyPage api={props.api} session={props.session} loaded={loaded} toasts={toasts} />
    );
  };

/** Whether a vault is not this account's, by the vaults as loaded; none while they still load */
const isForeign = (store: VaultStore, vaultId: string) => {
  const shown = store.shown();
  // A vault refused for any reason but a time run out is this account's: no "no access" then
  return (
    shown.state === "ready" &&
    !shown.vaults.some((v) => v.idText === vaultId) &&
    !shown.deleted.some((d) => d.idText === vaultId) &&
    !shown.refused.some((r) => r.idText === vaultId && r.error !== "expired")
  );
};

/** No access to a vault, with the way to ask for it unless the address names no vault at all */
const foreignVault = (props: { api: VaultDeps; session: Session }, vaultId: string) => {
  const id = vaultIdOf(vaultId);
  return (
    <NoAccess onRequest={id ? () => requestAccess(props.api, props.session, id) : undefined} />
  );
};

/**
 * What shows instead of the entries for a vault link this account cannot open: a way to ask for
 * access (K-305), or that the vault was deleted (#274). Not while the editor is open: what was typed
 * there stays until the user saves it elsewhere or throws it away
 */
export const noAccessFor =
  (
    props: { nav: Navigation; api: VaultDeps; session: Session },
    store: VaultStore,
    editing: () => boolean,
  ) =>
  (vaultId: string) => {
    if (editing()) return undefined;
    if (isForeign(store, vaultId)) return foreignVault(props, vaultId);
    const shown = store.shown();
    if (shown.state !== "ready" || !shown.deleted.some((d) => d.idText === vaultId))
      return undefined;
    return (
      <section aria-labelledby="page-title" class={pageClass()}>
        <h1 id="page-title" class="mb-4 text-[28px] font-semibold md:text-lg">
          {m.vault_gone_title()}
        </h1>
        <VaultClosed nav={props.nav} why="gone" link />
      </section>
    );
  };

/** A deep link of another app (K-604): replaced at once by the page it names, IDs only */
export const OpenLink = (props: { nav: Navigation }) => {
  onSettled(() => props.nav.replace(openTarget(location.search)));
  return null;
};
