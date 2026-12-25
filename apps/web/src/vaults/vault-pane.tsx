/** The right side of Team → Vaults: the vault the address names, or the first one, in detail */
import type { Loaded, Vault } from "@kennwort/client/vaults/vaults.ts";
import { m } from "@kennwort/ui";
import { createMemo, Show } from "solid-js";
import type { Navigation } from "../navigation.ts";
import type { ExitError } from "./exit.ts";
import type { VaultActions } from "./vault-actions.ts";
import { PersonalVaultDetail, VaultDetail } from "./vault-detail.tsx";
import type { Request, VaultMember } from "./vault-members.ts";

/** The vault on screen: as the address names it (`asked`), or the one shown without an ID there */
type Shown = { asked: boolean; id: string | undefined };

/**
 * Which vault is on screen (#274): the one the address names, and never another in its place, so
 * nobody is added to the wrong one. Only without an ID the first shared one, which then stays until
 * the user chooses, also when it is deleted or taken away meanwhile; on a phone the list.
 */
export const createVaultPick = (props: {
  nav: Navigation;
  ready: Loaded;
  personalId: string | undefined;
}) => {
  const vaultOf = (id: string | undefined) => props.ready.vaults.find((v) => v.idText === id);
  const shared = () => props.ready.vaults.filter((v) => v.idText !== props.personalId);
  const personal = () => vaultOf(props.personalId);
  const askedId = createMemo(() => {
    const route = props.nav.route();
    return route.page === "vaults" ? route.vault : undefined;
  });
  const shown = createMemo((before?: Shown): Shown => {
    const asked = askedId();
    if (asked !== undefined) return { asked: true, id: asked };
    // The personal vault gives way to the first shared one: nobody can be added to it
    if (before && !before.asked && before.id && before.id !== props.personalId) return before;
    return { asked: false, id: shared()[0]?.idText ?? props.personalId };
  });
  const activeId = createMemo(() => shown().id);
  const active = () => vaultOf(activeId());
  /** Why the vault on screen is not there; undefined while it is, or while there is none at all */
  const closed = (): "gone" | "revoked" | "closed" | undefined => {
    const id = activeId();
    if (id === undefined || active() || id === props.personalId) return undefined;
    if (props.ready.deleted.some((d) => d.idText === id)) return "gone";
    // Neither listed nor refused, or for a time that ran out: this account is no member any more
    const refused = props.ready.refused.some((r) => r.idText === id && r.error !== "expired");
    return refused ? "closed" : "revoked";
  };
  return { shared, personal, askedId, activeId, active, closed };
};

export type VaultPaneProps = {
  nav: Navigation;
  ready: Loaded;
  personalId: string | undefined;
  me: Uint8Array;
  entryCountOf: (vaultId: string) => number;
  requestsOf: (vaultId: string) => Request[];
  busy: boolean;
  error: ExitError | undefined;
  flashed: ReadonlySet<string>;
  justAdded: ReadonlySet<string>;
  actions: VaultActions;
  onAskRemove: (member: VaultMember) => void;
  onAskLimit: (member: VaultMember) => void;
  onHandOver?: ((vault: Vault) => void) | undefined;
};

export const VaultPane = (
  props: VaultPaneProps & {
    vault: Vault;
    listed: boolean;
    onAsk: (what: "rename" | "delete") => void;
    onBack: () => void;
  },
) => (
  <Show
    when={props.vault.idText !== props.personalId}
    fallback={
      <PersonalVaultDetail
        nav={props.nav}
        vaultId={props.vault.idText}
        name={props.vault.name ?? m.vaults_personal_name()}
        entryCount={props.entryCountOf(props.vault.idText)}
        onBack={props.onBack}
      />
    }
  >
    <VaultDetail
      nav={props.nav}
      vault={props.vault}
      listed={props.listed}
      people={props.ready.people}
      me={props.me}
      entryCount={props.entryCountOf(props.vault.idText)}
      requests={props.requestsOf(props.vault.idText)}
      busy={props.busy}
      error={props.error}
      flashedKeys={props.flashed}
      justAddedKeys={props.justAdded}
      onBack={props.onBack}
      onAdd={(chosen, role, until) => props.actions.add(props.vault, chosen, role, until)}
      onRole={(member, role) => void props.actions.role(props.vault, member, role)}
      onUntil={props.onAskLimit}
      onRemove={props.onAskRemove}
      onGrant={(request) => void props.actions.grant(props.vault, request)}
      onDecline={(request) => void props.actions.decline(props.vault, request)}
      onHandOver={props.onHandOver ? () => props.onHandOver?.(props.vault) : undefined}
      onRename={() => props.onAsk("rename")}
      onDelete={() => props.onAsk("delete")}
    />
  </Show>
);
