/**
 * Copying a value on a click, with a toast that names what was copied (DESIGN.md, Geheimnisfeld).
 * A copied secret does not stay on the clipboard (K-803, #182). The web app never reads the
 * clipboard (Permissions-Policy: clipboard-read=(), P-16), so it cannot compare, and no browser
 * lets a page write without a gesture: Chromium grants by itself only the write inside one
 * ("If the write is both sanitized […] and a user gesture is present, use
 * CLIPBOARD_SANITIZED_WRITE, which Chrome grants by default", blink's
 * common/permissions/permission_utils.cc; without a gesture it is the read permission, which the
 * policy denies), Firefox and Safari want one for every write
 * (https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API#security_considerations).
 * So the app clears blind: when the 30 s are over if a gesture is still fresh, otherwise with the
 * next click or key in Kennwort, unless something else was copied from this page since. What
 * another program copied in between is cleared with it (docs/handy.md). The extension's popup in
 * Chromium is no such page: its timer's write goes through ("All blessed extension pages could
 * historically write to the clipboard", chrome/renderer/chrome_content_settings_agent_delegate.cc;
 * seen in Chromium 158), though the permission query says "prompt". In the Android app the
 * native side copies instead: it marks the clip as sensitive (no preview in the system's clipboard
 * overlay) and clears it itself (apps/mobile, ClipboardPlugin.kt).
 */
import type { Toasts } from "../components/toast.tsx";
import { m } from "../paraglide/messages.js";

export const CLEAR_AFTER_MS = 30_000;

/** How a copy leaves the clipboard: by itself when its time is over, or with the next click then */
export type Clearing = "timed" | "next-click";

/** Where a copy goes: the browser's clipboard, or the app's native one */
export type SecretClipboard = {
  /** Copies the text and arranges for it to be cleared after CLEAR_AFTER_MS */
  copySecret: (text: string) => Promise<Clearing>;
};

/**
 * Whether the page may write when nobody has just clicked. Without allowWithoutGesture Chromium
 * answers for a write inside a gesture, which is always granted (blink,
 * clipboard_permission_descriptor.idl and modules/permissions/permission_utils.cc); Firefox and
 * Safari do not know the permission, the query throws.
 */
export const writesWithoutClick = async (scope: { permissions?: Permissions } = navigator) => {
  try {
    const wanted = { name: "clipboard-write", allowWithoutGesture: true };
    const status = await scope.permissions?.query(wanted as PermissionDescriptor);
    return status?.state === "granted";
  } catch {
    return false;
  }
};

/**
 * When the latest copy is to be cleared: only the time, never what was copied. The web app hands in
 * its tab's session storage (resumeClearing), so loading the page anew does not lose the time; the
 * extension's popup may keep nothing there (apps/extension/build/storage-rules.ts) and remembers
 * it only while it is open. Another tab of Kennwort keeps a time of its own.
 */
const CLEAR_AT = "kennwort.clipboard.clear-at";
type TimeStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const remembered = new Map<string, string>();
const handedIn: TimeStore[] = [];

const clearAt = () => {
  const kept = handedIn[0]?.getItem(CLEAR_AT) ?? remembered.get(CLEAR_AT);
  return kept === undefined ? undefined : Number(kept);
};

const forgetClearing = () => {
  remembered.delete(CLEAR_AT);
  handedIn[0]?.removeItem(CLEAR_AT);
};

/** In the storage where there is one and it takes the value, else in memory until the page goes */
const rememberClearing = (at: number) => {
  forgetClearing();
  try {
    if (handedIn[0]) handedIn[0].setItem(CLEAR_AT, String(at));
    else remembered.set(CLEAR_AT, String(at));
  } catch {
    remembered.set(CLEAR_AT, String(at));
  }
};

/**
 * Clears once the time is over. A refused write (no gesture, no focus) changes nothing: the time
 * stays and the next gesture tries again.
 */
const clearIfDue = () => {
  const at = clearAt();
  if (at === undefined || Date.now() < at) return;
  navigator.clipboard.writeText("").then(
    // A copy made in the same click has set a time of its own by now
    () => clearAt() === at && forgetClearing(),
    () => {},
  );
};

/**
 * Ctrl or Cmd with a key copies, cuts or pastes by itself right after this event; a clear started
 * here could land after it and take what the person just copied, or what they are about to paste.
 */
const clearOnGesture = (event: Event) => {
  if (event instanceof KeyboardEvent && (event.ctrlKey || event.metaKey)) return;
  clearIfDue();
};

const selectionInField = (element: Element | null) =>
  (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
  element.selectionStart !== element.selectionEnd;

/**
 * What the person takes from the page by hand must stay. Browsers fire `copy` and `cut` before
 * they check whether there is anything to take (blink's clipboard_commands.cc:
 * DispatchCopyOrCutEvent, then CanCopy/CanCut), so `copy` counts only with a selection, and a cut
 * only when a field really lost text.
 */
const keepHandCopy = () => {
  if (String(getSelection() ?? "") !== "" || selectionInField(document.activeElement)) {
    forgetClearing();
  }
};
const keepHandCut = (event: Event) => {
  if ((event as InputEvent).inputType === "deleteByCut") forgetClearing();
};

/** Adding the same listener twice adds it once, so every copy may call this */
const watchPage = () => {
  document.addEventListener("click", clearOnGesture, true);
  document.addEventListener("keydown", clearOnGesture, true);
  document.addEventListener("copy", keepHandCopy);
  document.addEventListener("input", keepHandCut);
};

/**
 * The web app's start: from here on the time outlives the page, and a copy made before the page
 * was loaded anew is still cleared.
 */
export const resumeClearing = (storage: TimeStore) => {
  handedIn.splice(0, handedIn.length, storage);
  const at = clearAt();
  if (at === undefined) return;
  watchPage();
  setTimeout(clearIfDue, Math.max(0, at - Date.now()));
};

/** The web: the async Clipboard API, cleared without reading */
export const browserClipboard = (
  writesLater: () => Promise<boolean> = writesWithoutClick,
): SecretClipboard => ({
  copySecret: async (text) => {
    await navigator.clipboard.writeText(text);
    rememberClearing(Date.now() + CLEAR_AFTER_MS);
    watchPage();
    setTimeout(clearIfDue, CLEAR_AFTER_MS);
    return (await writesLater()) ? "timed" : "next-click";
  },
});

/** Copies what is not cleared (a link to pass on), so a secret's pending clear must not hit it */
export const copyPlain = async (text: string) => {
  await navigator.clipboard.writeText(text);
  forgetClearing();
};

type TauriInvoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;

/** The Tauri app: the Rust command `copy_secret` hands the text to the Android plugin */
export const nativeClipboard = (invoke: TauriInvoke): SecretClipboard => ({
  copySecret: async (text) => {
    await invoke("copy_secret", { text });
    return "timed";
  },
});

/** iOS and desktop dev builds have no native plugin yet: the command fails, the web way copies */
const withFallback = (first: SecretClipboard, second: SecretClipboard): SecretClipboard => ({
  copySecret: async (text) => {
    try {
      return await first.copySecret(text);
    } catch {
      return await second.copySecret(text);
    }
  },
});

type TauriScope = { __TAURI_INTERNALS__?: { invoke?: TauriInvoke } };

/** The app's webview exposes Tauri's IPC; a browser does not, and keeps the web behaviour */
export const detectClipboard = (scope: TauriScope = globalThis as TauriScope): SecretClipboard => {
  const invoke = scope.__TAURI_INTERNALS__?.invoke;
  return invoke ? withFallback(nativeClipboard(invoke), browserClipboard()) : browserClipboard();
};

export const copyText = async (
  text: string,
  label: string,
  toasts: Toasts,
  clipboard: SecretClipboard = detectClipboard(),
) => {
  try {
    const clearing = await clipboard.copySecret(text);
    const copied = clearing === "timed" ? m.field_copied_clearing : m.field_copied_clearing_click;
    toasts.show(copied({ field: label }), "success", "copy");
  } catch {
    // No clipboard (insecure context or denied): the value stays on screen to copy by hand
  }
};
