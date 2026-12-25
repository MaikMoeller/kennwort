/**
 * The stores of an open account (app.tsx): the vaults, their entries, the shares, the exits, the
 * export and the one-time links, all for the account on screen.
 */

import { httpServerFor } from "@kennwort/client/entries/entry-store.ts";
import type { AccountApi, Api } from "@kennwort/client/session/api.ts";
import type { AuditApi } from "@kennwort/client/session/audit-api.ts";
import type { DevicesApi } from "@kennwort/client/session/devices-api.ts";
import type { EmergencyApi } from "@kennwort/client/session/emergency-api.ts";
import type { LinkApi } from "@kennwort/client/session/links-api.ts";
import type { NotificationApi } from "@kennwort/client/session/notifications-api.ts";
import type { OidcApi } from "@kennwort/client/session/oidc-api.ts";
import type { PrivacyApi } from "@kennwort/client/session/privacy-api.ts";
import type { PwnedApi } from "@kennwort/client/session/pwned-api.ts";
import type { ShareApi } from "@kennwort/client/session/shares-api.ts";
import type { VaultApi } from "@kennwort/client/session/vaults-api.ts";
import { encodeBytes } from "@kennwort/core";
import { createMemo, createSignal, untrack } from "solid-js";
import type { PairDeps } from "./account/pair-page.tsx";
import { renewEmergency } from "./emergency/emergency.ts";
import { createEntries } from "./entries/entries-wiring.tsx";
import { markToChange } from "./entries/to-change.ts";
import { createToday } from "./entries/today.ts";
import { exportDeps } from "./export/export-wiring.ts";
import { createLinks } from "./links/links-wiring.tsx";
import type { MembersDeps } from "./members/members.ts";
import type { LocalCopy } from "./offline/local-copy.ts";
import type { Session } from "./session/session.ts";
import { createSharing } from "./shares/shares-wiring.tsx";
import { createExits } from "./vaults/exit.ts";
import { createVaultStore, type VaultStore } from "./vaults/vault-store.ts";
import { namedMarks, peopleOf } from "./vaults/vault-views.ts";

export type AppApi = PairDeps &
  DevicesApi &
  MembersDeps &
  VaultApi &
  ShareApi &
  EmergencyApi &
  LinkApi &
  NotificationApi &
  PwnedApi &
  AuditApi &
  OidcApi &
  PrivacyApi &
  Pick<AccountApi, "replaceUnlock" | "signIn" | "keys"> &
  Pick<Api, "rekey" | "changePassphrase"> & { syncFetch: typeof fetch };

/**
 * The stores of an open account: the vaults, their entries, the shares, the exits and the export.
 * Every load of the vaults loads their entries and shares; then a manager's client catches up on
 * what its vaults owe since someone left (K-307, P-11), without holding up the load.
 */
export const createStores = (props: {
  session: Session;
  api: AppApi;
  copy: LocalCopy | undefined;
}) => {
  // The account these stores are for: the frame is built anew for every other one
  const own = untrack(() => props.session.opened());
  const entries = createEntries(httpServerFor(props.api.syncFetch), props.session, props.copy);
  const sharing = createSharing(props.api, props.session, entries.keys);
  const exits = createExits(
    { api: props.api, session: props.session },
    {
      reload: () => store.reload(),
      rotate: entries.rotate,
      behind: entries.behind,
      resave: entries.resave,
      restore: entries.restore,
      restorable: entries.restorable,
    },
  );
  // Until the first load of the entries ended, an empty list says nothing (the first steps, #179)
  const [entriesLoaded, setEntriesLoaded] = createSignal(false);
  const store: VaultStore = createVaultStore(props.api, props.session, async (loaded) => {
    // What a manager deleted goes from this device's offline copy as well (issue #177)
    for (const gone of loaded.deleted)
      if (own) void props.copy?.forgetVault(encodeBytes(own.accountId), gone.idText);
    await Promise.all([entries.load(loaded.vaults, loaded.trust), sharing.load(loaded)]);
    setEntriesLoaded(true);
    // Not awaited: what lay in the trash for its thirty days is deleted for good (issue 176)
    void entries.purgeExpired();
    // Not awaited: the catch-up reloads itself, and waits for an exit that runs (createExits)
    void exits.catchUp(loaded);
    // Emergency grants behind a key rotation are made anew with the current keys (P-14)
    void renewEmergency(props.api, props.session, loaded);
  });
  // The export (K-504) reads the vaults and their entries' content as loaded
  const exporting = exportDeps(props.api, props.session, store, entries);
  const links = createLinks(props.api, props.session);
  /** What is known of the entries: whether the first load ended, and whether a vault stayed silent */
  const loads = { ended: entriesLoaded, incomplete: entries.incomplete };
  return { entries, sharing, exits, store, exporting, links, loads };
};

/**
 * Every entry this account sees, marked „Zum Ändern“ against all of them (K-306 part 5) and
 * against the device's calendar day (#193)
 */
export const createAllEntries = ({
  entries,
  sharing,
  store,
}: Pick<ReturnType<typeof createStores>, "entries" | "sharing" | "store">) => {
  const today = createToday();
  return createMemo(() =>
    markToChange(
      namedMarks([...entries.entries(), ...sharing.entries()], peopleOf(store)),
      today(),
    ),
  );
};
