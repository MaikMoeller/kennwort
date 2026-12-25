/**
 * How the extension names itself in the device list. Browser and system are "device and browser
 * info" to Mozilla (`technicalAndInteraction`), which an add-on may send only if the person allowed
 * it at install or in about:addons and which must not be a condition for anything (Extension
 * Workshop, firefox-builtin-data-consent; #278). So in Firefox the name says them only while
 * permissions.getAll() lists that consent; without it, without an answer or with one this does not
 * understand, the device is just "Extension". Chrome and Safari have no such consent.
 */
import { deviceName } from "@kennwort/client/session/device-identity.ts";

export const NEUTRAL_NAME = "Extension"; // i18n-ignore: a product term, the same in both languages
export const CONSENT = "technicalAndInteraction";
/** A browser that never answers must not keep the popup from opening */
const ANSWER_WITHIN_MS = 1_000;

type Permissions = { getAll(): Promise<unknown> };

const consented = (answer: unknown) => {
  const granted = (answer as { data_collection?: unknown } | null | undefined)?.data_collection;
  return Array.isArray(granted) && granted.includes(CONSENT);
};

const mayNameBrowser = async (permissions: Permissions | undefined) => {
  const late = new Promise<undefined>((resolve) =>
    setTimeout(() => resolve(undefined), ANSWER_WITHIN_MS),
  );
  try {
    return consented(await Promise.race([permissions?.getAll(), late]));
  } catch {
    return false;
  }
};

/** "Chrome · Linux · Extension", or only "Extension" in Firefox without the consent */
export const extensionDeviceName = async (
  firefox: boolean,
  userAgent: string,
  permissions: Permissions | undefined,
) =>
  firefox && !(await mayNameBrowser(permissions))
    ? NEUTRAL_NAME
    : `${deviceName(userAgent)} · ${NEUTRAL_NAME}`;

/** The name in this browser; Firefox is the build of that mode (vite.config.ts) */
export const browserDeviceName = () =>
  extensionDeviceName(
    import.meta.env.MODE === "firefox",
    navigator.userAgent,
    (globalThis as { chrome?: { permissions?: Permissions } }).chrome?.permissions,
  );
