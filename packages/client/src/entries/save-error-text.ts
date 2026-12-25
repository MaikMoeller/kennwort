/**
 * Why an entry was not saved, in the person's words: one text for every SaveError, so a new one
 * cannot be told as a connection that failed. A place with better words for some gives its own.
 */
import { m } from "@kennwort/ui";
import type { SaveError } from "./entry-store.ts";

export const SAVE_ERROR_TEXTS: Record<SaveError, () => string> = {
  locked: m.save_error_locked,
  "read-only": m.trash_error_read_only,
  unreachable: m.trash_error_unreachable,
  "not-saved": m.trash_error_not_saved,
  "rotation-due": m.trash_error_rotation_due,
  gone: m.trash_error_not_saved,
  "too-large": m.limit_too_large,
  versions: m.limit_versions,
  storage: m.limit_storage,
  "missing-file": m.limit_missing_file,
};

export const saveErrorText = (
  error: SaveError,
  own: Partial<Record<SaveError, () => string>> = {},
): string => (own[error] ?? SAVE_ERROR_TEXTS[error])();
