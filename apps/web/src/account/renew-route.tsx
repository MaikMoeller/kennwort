/** Konto → Schlüssel erneuern (K-307 part e) and Passphrase ändern as the open account's frame shows them */
import type { Loaded } from "@kennwort/client/vaults/vaults.ts";
import type { Navigation } from "../navigation.ts";
import { PassphrasePage, RenewPage } from "../parts/parts.ts";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import type { RenewDeps } from "./renew.ts";

/** The vaults as last loaded, for the renewal of keys to wrap anew (P-12); none before a load */
const loadedOf = (store: VaultStore): Loaded | undefined => {
  const shown = store.shown();
  if (shown.state !== "ready") return undefined;
  const { state: _, ...loaded } = shown;
  return loaded;
};

/** The page with the vaults as last loaded, loading them after */
export const renewPage =
  (
    props: { nav: Navigation; api: RenewDeps; session: Session },
    store: VaultStore,
    reload: () => Promise<void>,
  ) =>
  () => (
    <RenewPage
      nav={props.nav}
      session={props.session}
      api={props.api}
      loaded={() => loadedOf(store)}
      onRenewed={reload}
    />
  );

/** The page to change the passphrase (#185) */
export const passphrasePage = (props: Parameters<typeof PassphrasePage>[0]) => () => (
  <PassphrasePage nav={props.nav} session={props.session} api={props.api} />
);
