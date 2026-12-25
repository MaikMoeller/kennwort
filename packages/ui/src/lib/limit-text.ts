/** What the app says when a limit of the server kept an entry from being saved (#181) */
import type { PushRefusal } from "@kennwort/core";
import { m } from "../paraglide/messages.js";

const TEXTS: Record<PushRefusal, () => string> = {
  "too-large": m.limit_too_large,
  versions: m.limit_versions,
  storage: m.limit_storage,
  "missing-file": m.limit_missing_file,
};

/** The text for a save error that is a limit of the server; nothing for any other error */
export const limitText = (error: string): string | undefined =>
  Object.hasOwn(TEXTS, error) ? TEXTS[error as PushRefusal]() : undefined;
