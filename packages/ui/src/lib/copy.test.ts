import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Toasts } from "../components/toast.tsx";
import { m } from "../paraglide/messages.js";
import {
  browserClipboard,
  CLEAR_AFTER_MS,
  copyPlain,
  copyText,
  detectClipboard,
  nativeClipboard,
  resumeClearing,
  writesWithoutClick,
} from "./copy.ts";

/**
 * The browser's clipboard as the app sees it: only writeText (the app's Permissions-Policy denies
 * reading). A write of the app's own needs a gesture unless the test lets it through, as in
 * Chromium, Firefox and Safari; a test "clicks" by dispatching the event with the gesture on.
 */
const fakeBrowser = () => {
  const state = { content: "", gesture: true };
  const writeText = vi.fn(async (text: string) => {
    if (!state.gesture) throw new DOMException("Write permission denied.", "NotAllowedError");
    state.content = text;
  });
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const withGesture = (event: Event, target: EventTarget = document) => {
    const before = state.gesture;
    state.gesture = true;
    target.dispatchEvent(event);
    state.gesture = before;
  };
  return {
    writeText,
    current: () => state.content,
    /** From here on the page is on its own: no gesture, as when a timer fires */
    letGo: () => {
      state.gesture = false;
    },
    click: (target: EventTarget = document) =>
      withGesture(new MouseEvent("click", { bubbles: true }), target),
    press: (init: KeyboardEventInit) =>
      withGesture(new KeyboardEvent("keydown", { bubbles: true, ...init })),
    /** What another program or the browser itself puts on the clipboard */
    put: (text: string) => {
      state.content = text;
    },
  };
};

const never = async () => false;
const later = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  // As the web app does at its start; the extension's way is in copy.popup.test.ts
  resumeClearing(sessionStorage);
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
  getSelection()?.removeAllRanges();
});

describe("browserClipboard", () => {
  it("clears after 30 s without reading where the browser lets the page write by itself", async () => {
    const browser = fakeBrowser();
    expect(await browserClipboard(async () => true).copySecret("geheim")).toBe("timed");
    expect(browser.current()).toBe("geheim");
    expect(CLEAR_AFTER_MS).toBe(30_000);
    await later(CLEAR_AFTER_MS - 1);
    expect(browser.current()).toBe("geheim");
    await later(1);
    expect(browser.current()).toBe("");
  });

  it("clears with the next click when the browser refuses the timer's write", async () => {
    const browser = fakeBrowser();
    expect(await browserClipboard(never).copySecret("geheim")).toBe("next-click");
    browser.letGo();
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("geheim");
    await later(600_000);
    expect(browser.current()).toBe("geheim");
    browser.click();
    await later(0);
    expect(browser.current()).toBe("");
  });

  it("clears with the next key pressed, but not with a shortcut that copies or pastes itself", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    browser.letGo();
    await later(CLEAR_AFTER_MS);
    browser.press({ key: "v", ctrlKey: true });
    browser.press({ key: "c", metaKey: true });
    await later(0);
    expect(browser.current()).toBe("geheim");
    browser.press({ key: "Tab" });
    await later(0);
    expect(browser.current()).toBe("");
  });

  it("a click within the 30 s clears nothing, and nothing is cleared twice", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    browser.click();
    await later(0);
    expect(browser.current()).toBe("geheim");
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("");
    browser.put("Einkaufsliste");
    browser.click();
    await later(0);
    expect(browser.current()).toBe("Einkaufsliste");
  });

  it("only the latest copy from Kennwort is cleared, 30 s after it", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    await later(10_000);
    await browserClipboard(never).copySecret("Benutzername");
    await later(20_000);
    expect(browser.current()).toBe("Benutzername");
    await later(10_000);
    expect(browser.current()).toBe("");
  });

  it("a copy made with the click that clears is the one that stays", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    browser.letGo();
    await later(CLEAR_AFTER_MS);
    const button = document.body.appendChild(document.createElement("button"));
    button.addEventListener("click", () => void browserClipboard(never).copySecret("neu"));
    browser.click(button);
    await later(0);
    expect(browser.current()).toBe("neu");
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("neu");
    browser.click();
    await later(0);
    expect(browser.current()).toBe("");
  });

  it("a clear the browser confirms late does not call off the clearing of the copy made meanwhile", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    browser.letGo();
    await later(CLEAR_AFTER_MS);
    // From here the browser confirms a clear only when the test says so
    const state = { content: browser.current() };
    const confirmClear: (() => void)[] = [];
    const writeText = (text: string) => {
      state.content = text;
      return text === "" ? new Promise<void>((done) => confirmClear.push(done)) : Promise.resolve();
    };
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const button = document.body.appendChild(document.createElement("button"));
    button.addEventListener("click", () => void browserClipboard(never).copySecret("neu"));
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await later(0);
    expect(state.content).toBe("neu");
    for (const done of confirmClear) done();
    await later(CLEAR_AFTER_MS);
    expect(state.content).toBe("");
  });

  it("leaves a link copied from Kennwort since alone", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    await copyPlain("https://kennwort.test/einladung");
    await later(CLEAR_AFTER_MS);
    browser.click();
    await later(0);
    expect(browser.current()).toBe("https://kennwort.test/einladung");
  });

  it("leaves what the person copied from the page's text since alone", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    const text = document.body.appendChild(document.createElement("p"));
    text.textContent = "Großhandel Portal";
    getSelection()?.selectAllChildren(text);
    document.dispatchEvent(new Event("copy", { bubbles: true }));
    browser.put("Großhandel Portal");
    await later(CLEAR_AFTER_MS);
    browser.click();
    await later(0);
    expect(browser.current()).toBe("Großhandel Portal");
  });

  it("leaves what the person copied from a field since alone", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    const field = document.body.appendChild(document.createElement("input"));
    field.value = "jonas.weber";
    field.focus();
    field.setSelectionRange(0, 5);
    field.dispatchEvent(new Event("copy", { bubbles: true }));
    browser.put("jonas");
    await later(CLEAR_AFTER_MS);
    browser.click();
    await later(0);
    expect(browser.current()).toBe("jonas");
  });

  it("leaves what the person cut from a field since alone", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    const field = document.body.appendChild(document.createElement("input"));
    field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteByCut" }));
    browser.put("jonas");
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("jonas");
  });

  it("typing in a field takes nothing from it: the clearing stays", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    const field = document.body.appendChild(document.createElement("input"));
    for (const inputType of ["insertText", "deleteContentBackward", "insertFromPaste"])
      field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType }));
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("");
  });

  // Chromium fires copy and cut before it checks whether there is anything to take
  // (blink, clipboard_commands.cc: DispatchCopyOrCutEvent, then CanCopy/CanCut)
  it("Ctrl+C with nothing selected and Ctrl+X on the page's text keep the clearing", async () => {
    const browser = fakeBrowser();
    await browserClipboard(never).copySecret("geheim");
    document.dispatchEvent(new Event("copy", { bubbles: true }));
    const text = document.body.appendChild(document.createElement("p"));
    text.textContent = "Großhandel Portal";
    getSelection()?.selectAllChildren(text);
    document.dispatchEvent(new Event("cut", { bubbles: true }));
    getSelection()?.removeAllRanges();
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("");
  });

  it("still clears where the tab's storage refuses to keep the time", async () => {
    const browser = fakeBrowser();
    resumeClearing({
      getItem: () => null,
      removeItem: () => {},
      setItem: () => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      },
    });
    await browserClipboard(never).copySecret("geheim");
    browser.letGo();
    await later(CLEAR_AFTER_MS);
    expect(browser.current()).toBe("geheim");
    browser.click();
    await later(0);
    expect(browser.current()).toBe("");
  });

  it("remembers when to clear, never what was copied", async () => {
    fakeBrowser();
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    await browserClipboard(never).copySecret("geheim");
    const kept = Object.entries(sessionStorage);
    expect(kept).toEqual([
      ["kennwort.clipboard.clear-at", String(Date.parse("2026-12-11T12:00:30Z"))],
    ]);
  });
});

describe("resumeClearing", () => {
  it("a page loaded anew within the 30 s clears when they are over", async () => {
    const browser = fakeBrowser();
    browser.put("geheim");
    sessionStorage.setItem("kennwort.clipboard.clear-at", String(Date.now() + 25_000));
    resumeClearing(sessionStorage);
    await later(24_999);
    expect(browser.current()).toBe("geheim");
    await later(1);
    expect(browser.current()).toBe("");
    expect(sessionStorage.length).toBe(0);
  });

  it("a page loaded anew after the 30 s clears with the first click", async () => {
    const browser = fakeBrowser();
    browser.put("geheim");
    browser.letGo();
    sessionStorage.setItem("kennwort.clipboard.clear-at", String(Date.now() - 5_000));
    resumeClearing(sessionStorage);
    await later(0);
    expect(browser.current()).toBe("geheim");
    browser.click();
    await later(0);
    expect(browser.current()).toBe("");
  });

  it("does nothing when nothing was copied", async () => {
    const browser = fakeBrowser();
    browser.put("Einkaufsliste");
    resumeClearing(sessionStorage);
    await later(CLEAR_AFTER_MS);
    browser.click();
    await later(0);
    expect(browser.current()).toBe("Einkaufsliste");
  });
});

describe("writesWithoutClick", () => {
  const permissions = (query: () => Promise<{ state: string }>) => ({
    permissions: { query } as unknown as Permissions,
  });

  // Without allowWithoutGesture Chromium answers for a write in a gesture, which it always grants
  // (blink, clipboard_permission_descriptor.idl and modules/permissions/permission_utils.cc)
  it("asks for the write without a gesture", async () => {
    const query = vi.fn(async () => ({ state: "granted" }));
    expect(await writesWithoutClick(permissions(query))).toBe(true);
    expect(query).toHaveBeenCalledWith({ name: "clipboard-write", allowWithoutGesture: true });
  });

  it("is false where the browser denies it (Chromium under the app's policy)", async () => {
    expect(await writesWithoutClick(permissions(async () => ({ state: "denied" })))).toBe(false);
  });

  it("is false where the browser does not know the permission (Firefox, Safari)", async () => {
    const unknown = permissions(async () => Promise.reject(new TypeError("unknown name")));
    expect(await writesWithoutClick(unknown)).toBe(false);
  });

  it("is false without the Permissions API", async () => {
    expect(await writesWithoutClick({})).toBe(false);
  });
});

describe("detectClipboard", () => {
  it("copies through the app's native command when Tauri is there", async () => {
    const invoke = vi.fn(async () => undefined);
    await detectClipboard({ __TAURI_INTERNALS__: { invoke } }).copySecret("geheim");
    expect(invoke).toHaveBeenCalledWith("copy_secret", { text: "geheim" });
  });

  it("falls back to the browser's clipboard when the native command fails", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const invoke = vi.fn(async () => Promise.reject(new Error("no plugin")));
    await detectClipboard({ __TAURI_INTERNALS__: { invoke } }).copySecret("geheim");
    expect(writeText).toHaveBeenCalledWith("geheim");
  });

  it("says it clears with the next click when the native command fails and the webview may not write later (iOS)", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const permissions = Object.getOwnPropertyDescriptor(navigator, "permissions");
    // WebKit does not know clipboard-write: the query rejects
    Object.defineProperty(navigator, "permissions", {
      value: { query: async () => Promise.reject(new TypeError("unknown name")) },
      configurable: true,
    });
    try {
      const invoke = vi.fn(async () => Promise.reject(new Error("no plugin")));
      const clears = await detectClipboard({ __TAURI_INTERNALS__: { invoke } }).copySecret(
        "geheim",
      );
      expect(writeText).toHaveBeenCalledWith("geheim");
      expect(clears).toBe("next-click");
    } finally {
      if (permissions) Object.defineProperty(navigator, "permissions", permissions);
      else Reflect.deleteProperty(navigator, "permissions");
    }
  });

  it("never calls native code in a browser", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await detectClipboard({}).copySecret("geheim");
    expect(writeText).toHaveBeenCalledWith("geheim");
  });
});

describe("copyText", () => {
  const toasts = () =>
    ({ show: vi.fn() }) as unknown as Toasts & { show: ReturnType<typeof vi.fn> };

  it("names what was copied and that the clipboard is cleared after 30 s", async () => {
    const t = toasts();
    await copyText(
      "geheim",
      "Passwort",
      t,
      nativeClipboard(async () => undefined),
    );
    expect(t.show).toHaveBeenCalledWith(
      m.field_copied_clearing({ field: "Passwort" }),
      "success",
      "copy",
    );
    expect(m.field_copied_clearing({ field: "Passwort" }, { locale: "de" })).toBe(
      "Passwort kopiert. Die Zwischenablage leert sich nach 30 Sekunden nur, wenn Kennwort im Vordergrund ist.",
    );
    expect(m.field_copied_clearing({ field: "Password" }, { locale: "en" })).toBe(
      "Password copied. The clipboard is cleared after 30 seconds only if Kennwort is in the foreground.",
    );
  });

  it("says that the next click after 30 s clears, and that the copy stays without one", async () => {
    const t = toasts();
    await copyText("geheim", "Passwort", t, { copySecret: async () => "next-click" });
    expect(t.show).toHaveBeenCalledWith(
      m.field_copied_clearing_click({ field: "Passwort" }),
      "success",
      "copy",
    );
    expect(m.field_copied_clearing_click({ field: "Passwort" }, { locale: "de" })).toBe(
      "Passwort kopiert. Nach 30 Sekunden leert dein nächster Klick in Kennwort die ganze Zwischenablage, auch später Kopiertes. Ohne Klick bleibt die Kopie.",
    );
    expect(m.field_copied_clearing_click({ field: "Password" }, { locale: "en" })).toBe(
      "Password copied. After 30 seconds, your next click in Kennwort clears the whole clipboard, even what you copied later. Without a click the copy stays.",
    );
  });

  it("stays quiet when copying fails", async () => {
    const t = toasts();
    await copyText(
      "geheim",
      "Passwort",
      t,
      nativeClipboard(async () => Promise.reject(new Error("x"))),
    );
    expect(t.show).not.toHaveBeenCalled();
  });
});
