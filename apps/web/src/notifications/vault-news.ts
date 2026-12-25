/**
 * News of a vault on the live channel (issue #177): a notification that this account was added to
 * a vault, or that one of its vaults was renamed or deleted, loads the vaults anew, so the change
 * shows without a reload of the page. The notification decides nothing: the load checks every log
 * as always (P-24). Any other notification leaves the vaults alone. In the same way someone who
 * accepted an invitation, came through the sign-in service or renewed the keys shows on the open
 * members page (#325), whose load checks every certificate itself.
 */
import type { NotificationKind } from "@kennwort/core";
import { type NotificationsDeps, tokenOf } from "./notifications-query.ts";

const VAULT_KINDS: ReadonlySet<NotificationKind> = new Set([
  "vault-added",
  "vault-renamed",
  "vault-deleted",
]);

const MEMBER_KINDS: ReadonlySet<NotificationKind> = new Set([
  "invitation-accepted",
  "member-enrolled",
  "member-renewed",
]);

export const createVaultNews = (
  deps: NotificationsDeps,
  reload: () => void,
  reloadMembers: () => unknown = () => {},
) => {
  /** The notifications already looked at; none before the stream's first "ready" */
  const seen = new Set<string>();
  const state = { primed: false };
  return async (event: "ready" | "notification") => {
    const token = tokenOf(deps.session);
    const list = token ? await deps.api.notifications(token) : undefined;
    if (!list) return;
    const fresh = list.notifications.filter((note) => !seen.has(note.id));
    for (const note of list.notifications) seen.add(note.id);
    // What was there when the stream first opened is no news: the vaults loaded with the app
    const news = state.primed || event === "notification";
    state.primed = true;
    if (!news) return;
    if (fresh.some((note) => VAULT_KINDS.has(note.kind))) reload();
    if (fresh.some((note) => MEMBER_KINDS.has(note.kind))) reloadMembers();
  };
};
