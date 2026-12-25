/**
 * What the opened app does with notifications (K-602): the bell in the frame, the page, and the
 * live channel, which also says when a vault's entries changed. Names come from the vaults' load on this device, never from the server's word.
 */
import type { NotificationApi } from "@kennwort/client/session/notifications-api.ts";
import { encodeBytes } from "@kennwort/core";
import { personLabel } from "../members/person-name.ts";
import type { Navigation } from "../navigation.ts";
import { NotificationsPage } from "../parts/parts.ts";
import type { Session } from "../session/session.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { NotificationBell } from "./bell.tsx";
import type { Names } from "./notification-text.ts";
import { NotificationsLive } from "./notifications-live.tsx";
import { createVaultNews } from "./vault-news.ts";

/** The people and vault names as the vaults' load checked them; none before it */
export const namesOf = (store: Pick<VaultStore, "shown" | "nameOf">): Names => {
  const ready = () => {
    const shown = store.shown();
    return shown.state === "ready" ? shown : undefined;
  };
  const gone = (id: string) => ready()?.deleted.find((vault) => vault.idText === id);
  return {
    person: (id) => personLabel(ready()?.people.find((p) => encodeBytes(p.accountId) === id)),
    // A deleted vault keeps the name this device last read for it, while the account is open
    vault: (id) => ready()?.vaults.find((v) => v.idText === id)?.name ?? store.nameOf(id),
    deleted: (id) => gone(id) !== undefined,
    // The checked log ends with the deletion (loadVaults): its signer deleted the vault
    deletedBy: (id) => {
      const last = gone(id)?.entries.at(-1);
      return last ? encodeBytes(last.signerId) : undefined;
    },
  };
};

export const createNotifications = (
  props: { api: NotificationApi & { syncFetch: typeof fetch }; session: Session; nav: Navigation },
  store: VaultStore,
  onMembers?: () => unknown,
) => {
  const deps = { api: props.api, session: props.session };
  const names = namesOf(store);
  // News of a vault loads the vaults anew, and this device checks their logs itself (P-24)
  const vaultNews = createVaultNews(deps, () => void store.reload(), onMembers);
  return {
    bell: (variant: "rail" | "header") => (
      <NotificationBell nav={props.nav} deps={deps} variant={variant} />
    ),
    page: () => (
      <NotificationsPage
        nav={props.nav}
        deps={deps}
        names={names}
        onOpen={() => void store.reload()}
      />
    ),
    /** onVault: a vault has a new version of an entry, or (no ID) any of them may have (P-21) */
    live: (onVault?: (vaultIdText?: string) => void) => (
      <NotificationsLive
        deps={deps}
        send={props.api.syncFetch}
        onNews={vaultNews}
        onVault={onVault}
      />
    ),
  };
};

export type FrameNotifications = Pick<ReturnType<typeof createNotifications>, "bell" | "page">;
