/**
 * What a notification says and where it leads (K-602, P-24). The server names only IDs; the names
 * of people and vaults come from what this device loaded and checked itself. An ID it does not know
 * stays nameless ("Jemand", "einen Tresor"): the server's word never becomes a name on screen.
 */
import type { Notification, NotificationKind } from "@kennwort/core";
import { m } from "@kennwort/ui";
import { routePath } from "../routes.ts";

export type Names = {
  person: (accountId: string) => string | undefined;
  vault: (vaultId: string) => string | undefined;
  /**
   * Whether this device checked a log of the vault that ends with a manager's signed deletion
   * (issue #177); without it, a deletion is only the server's word
   */
  deleted?: (vaultId: string) => boolean;
  /** The account that signed that deletion: who deleted the vault, whatever actor the server names */
  deletedBy?: (vaultId: string) => string | undefined;
};

type Shown = { text: string; href: string };

/** `known`: the vault's name as this device read it; none for a vault it never opened */
const texts: Record<NotificationKind, (name: string, vault: string, known?: string) => string> = {
  "access-requested": (name, vault) => m.notifications_access_requested({ name, vault }),
  "vault-added": (name, vault) => m.notifications_vault_added({ name, vault }),
  "vault-renamed": (name, _vault, known) =>
    known
      ? m.notifications_vault_renamed({ name, vault: known })
      : m.notifications_vault_renamed_unknown({ name }),
  "vault-deleted": (name, _vault, known) =>
    known
      ? m.notifications_vault_deleted({ name, vault: known })
      : m.notifications_vault_deleted_unknown({ name }),
  "share-received": (name) => m.notifications_share_received({ name }),
  "invitation-accepted": (name) => m.notifications_invitation_accepted({ name }),
  "member-renewed": (name) => m.notifications_member_renewed({ name }),
  "root-changed": (name) => m.notifications_root_changed({ name }),
  "emergency-requested": (name) => m.notifications_emergency_requested({ name }),
  "emergency-answered": (name) => m.notifications_emergency_answered({ name }),
  "emergency-granted": (name) => m.notifications_emergency_granted({ name }),
  "account-recovered": (name) => m.notifications_account_recovered({ name }),
  "link-opened": () => m.notifications_link_opened(),
  "security-report": () => m.notifications_security_report(),
  "member-enrolled": (name) => m.notifications_member_enrolled({ name }),
  "update-available": () => m.notifications_update_available(),
  "backup-failed": () => m.notifications_backup_failed(),
  "backup-old": () => m.notifications_backup_old(),
  "new-device": () => m.notifications_new_device(),
  "sign-in-failed": () => m.notifications_sign_in_failed(),
};

/** The page where the person checks and acts; a vault's own page where it has one */
const hrefOf = (note: Notification): string => {
  switch (note.kind) {
    // The vault's people, where the request waits (#274)
    case "access-requested":
      return routePath({ page: "vaults", ...(note.subject ? { vault: note.subject } : {}) });
    case "vault-deleted":
      return "/vaults";
    case "vault-renamed":
    case "vault-added":
      return note.subject ? `/vaults/${encodeURIComponent(note.subject)}` : "/vaults";
    case "share-received":
      return "/shared";
    case "invitation-accepted":
    case "member-enrolled":
    case "member-renewed":
    case "root-changed":
      return "/members";
    case "emergency-requested":
    case "emergency-answered":
    case "emergency-granted":
      return "/emergency";
    // The device list is there: who does not know a device signs it out
    case "account-recovered":
    case "sign-in-failed":
      return "/settings";
    case "link-opened":
      return "/links";
    case "security-report":
      return "/security";
    // The server's operator updates it and looks after its backups; the notification says how
    case "update-available":
    case "backup-failed":
    case "backup-old":
      return "/notifications";
    // The device list, where the person signs out a device that is not theirs (issue #196)
    case "new-device":
      return "/settings#settings-devices";
  }
};

export const notificationText = (note: Notification, names: Names): Shown => {
  // Who deleted a vault is whoever signed the deletion this device checked, not the row's actor
  const signer =
    note.kind === "vault-deleted" && note.subject ? names.deletedBy?.(note.subject) : undefined;
  const actor = signer ?? note.actor;
  const name = (actor && names.person(actor)) || m.notifications_someone();
  const known = (note.subject && names.vault(note.subject)) || undefined;
  const vault = known ?? m.notifications_a_vault();
  const unproven =
    note.kind === "vault-deleted" && !(note.subject && names.deleted?.(note.subject));
  const text = unproven
    ? m.notifications_vault_deleted_unproven()
    : texts[note.kind](name, vault, known);
  return { text, href: hrefOf(note) };
};

/** The label of each kind in the push settings, in the order of NOTIFICATION_KINDS */
export const kindLabels: Record<NotificationKind, () => string> = {
  "access-requested": () => m.push_kind_access_requested(),
  "vault-added": () => m.push_kind_vault_added(),
  "vault-renamed": () => m.push_kind_vault_renamed(),
  "vault-deleted": () => m.push_kind_vault_deleted(),
  "share-received": () => m.push_kind_share_received(),
  "invitation-accepted": () => m.push_kind_invitation_accepted(),
  "member-renewed": () => m.push_kind_member_renewed(),
  "root-changed": () => m.push_kind_root_changed(),
  "emergency-requested": () => m.push_kind_emergency_requested(),
  "emergency-answered": () => m.push_kind_emergency_answered(),
  "emergency-granted": () => m.push_kind_emergency_granted(),
  "account-recovered": () => m.push_kind_account_recovered(),
  "link-opened": () => m.push_kind_link_opened(),
  "security-report": () => m.push_kind_security_report(),
  "member-enrolled": () => m.push_kind_member_enrolled(),
  "update-available": () => m.push_kind_update_available(),
  "backup-failed": () => m.push_kind_backup_failed(),
  "backup-old": () => m.push_kind_backup_old(),
  "new-device": () => m.push_kind_new_device(),
  "sign-in-failed": () => m.push_kind_sign_in_failed(),
};
