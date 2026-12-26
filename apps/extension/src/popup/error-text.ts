/** What the popup says when connecting or unlocking did not work (messages/*.json) */
import { m } from "@kennwort/ui";
import type { PopupError } from "../account/popup-account.ts";

/**
 * `screen`: what the person filled in, so the text names no field they cannot see (#192). Behind the
 * passphrase alone, renewed keys can also be the reason
 */
export const errorText = (error: PopupError, screen: "connect" | "locked"): string =>
  ({
    "wrong-code": m.error_unexpected(),
    "invalid-invitation": m.error_unexpected(),
    "too-many-requests": m.error_too_many(),
    "wrong-passphrase": screen === "connect" ? m.error_unlock_new() : m.error_unlock_known(),
    "wrong-recovery-key": m.error_unexpected(),
    "rolled-back": m.error_rolled_back(),
    "other-address": m.error_other_address(),
    "server-outdated": m.error_server_outdated(),
    // The extension keeps no offline copy (K-308 part b is the web app's): it needs the server
    unreachable: m.error_server_unreachable(),
    unexpected: m.error_unexpected(),
    "invalid-server": m.error_invalid_server(),
    "insecure-server": m.error_insecure_server(),
    "invalid-account": m.error_invalid_account(),
    "storage-failed": m.error_storage_failed(),
    "account-changed": m.error_account_changed(),
    "not-forgotten": m.error_not_forgotten(),
  })[error];
