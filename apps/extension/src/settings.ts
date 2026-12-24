/**
 * What the person chose for this browser (#183). So far one choice: whether the one-time code of a
 * login goes to the clipboard after a fill, off unless they turn it on. It is no secret and no key,
 * but what the extension has on the disk takes only the sealed account state (disk-state.ts) and the
 * device's account (device-disk.ts; build/storage-rules.ts), so it lies in the session area and is
 * gone when the browser closes.
 */
import type { SessionArea } from "./session-keys.ts";

export const SETTINGS_ITEM = "kennwort-settings";

export type Settings = {
  /** After a login was filled in, its current one-time code is copied */
  copyCodeAfterFill: boolean;
};

const DEFAULTS: Settings = { copyCodeAfterFill: false };

/** Only a stored literal `true` turns a setting on; anything else is the default */
const parse = (stored: unknown): Settings => ({
  copyCodeAfterFill:
    typeof stored === "object" &&
    stored !== null &&
    (stored as { copyCodeAfterFill?: unknown }).copyCodeAfterFill === true,
});

/** The stored settings; the defaults where nothing is stored or the area fails */
export const readSettings = async (area: SessionArea | undefined): Promise<Settings> => {
  if (!area) return DEFAULTS;
  try {
    return parse((await area.get(SETTINGS_ITEM))[SETTINGS_ITEM]);
  } catch {
    return DEFAULTS;
  }
};

/** Stores the settings; false when the area did not take them */
export const writeSettings = async (area: SessionArea | undefined, settings: Settings) => {
  if (!area) return false;
  try {
    await area.set({ [SETTINGS_ITEM]: settings });
    return true;
  } catch {
    return false;
  }
};
