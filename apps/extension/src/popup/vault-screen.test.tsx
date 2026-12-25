import type { StoredEntry } from "@kennwort/client/entries/entries.ts";
import { createToasts, type Locale, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryArea } from "../account/popup.test-kit.ts";
import type { PopupAccount } from "../account/popup-account.ts";
import { SETTINGS_ITEM } from "../settings.ts";
import { expectedCode, KEY_TEXT, spaced, withTotp } from "../totp/totp.test-kit.ts";
import texts from "./popup.test-data.json";
import { VaultScreen } from "./vault-screen.tsx";

// The loading itself is the web app's (packages/client, tested there and end to end); here the
// screen gets the entries it would load, to check what it shows of them
const loaded = vi.hoisted(() => ({
  entries: [] as StoredEntry[],
  vaults: "ok" as "ok" | "untrusted",
}));
vi.mock("@kennwort/client/policy/policy.ts", () => ({ applyPolicy: async () => ({ ok: true }) }));
vi.mock("@kennwort/client/vaults/vaults.ts", () => ({
  loadVaults: async () =>
    loaded.vaults === "ok"
      ? { ok: true, value: { vaults: [], refused: [], people: [], trust: {} } }
      : { ok: false, error: "untrusted" },
}));
vi.mock("@kennwort/client/entries/entry-store.ts", () => ({
  httpServerFor: () => () => ({}),
  createEntryStore: () => {
    const [entries, setEntries] = createSignal<StoredEntry[]>([]);
    return { load: async () => setEntries(loaded.entries), entries };
  },
}));

const stored = (
  title: string,
  website: string,
  password: string,
  favorite = false,
): StoredEntry => ({
  idText: title,
  vaultIdText: "v",
  role: "edit",
  version: 1,
  content: {
    type: "login",
    title,
    fields: [
      {
        id: "username",
        name: "",
        value: `${title.toLowerCase()}@weber-haustechnik.test`,
        kind: "text",
      },
      { id: "password", name: "", value: password, kind: "secret" },
      { id: "website", name: "", value: website, kind: "url" },
    ],
    tags: [],
    favorite,
    history: [],
  },
});

const account = {
  api: () => ({ syncFetch: fetch }),
  lockMinutes: () => 10,
  device: () => ({ server: "https://kennwort.weber-haustechnik.test" }),
} as unknown as PopupAccount;

let dispose = () => {};
beforeEach(() => {
  loaded.vaults = "ok";
  loaded.entries = [
    stored("Großhandel", "https://portal.grosshandel.test/login", "Kupfer-Rohr-17", true),
    stored("Bank", "https://bank.test", "Heizung-Wasser-42"),
  ];
});
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  setLocale("de", { reload: false });
});

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  flush();
};

/** Five seconds into a step of 30, so a one-time code holds 25 more (#183) */
const AT = 1_765_000_025_000;

const show = async (
  host: string | undefined,
  locale: Locale = "de",
  shortcut: string | undefined = "Ctrl+Shift+Y",
) => {
  setLocale(locale, { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const toasts = createToasts();
  const area = memoryArea();
  // The popup's head opens and closes the settings (shell.tsx)
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  dispose = render(
    () => (
      <VaultScreen
        account={account}
        host={() => host}
        toasts={toasts}
        now={() => AT}
        settings={{ area, shortcut: async () => shortcut }}
        settingsOpen={settingsOpen()}
        onSettingsClose={() => setSettingsOpen(false)}
      />
    ),
    root,
  );
  await settle();
  const settings = async (open: boolean) => {
    setSettingsOpen(open);
    await settle();
  };
  return { root, toasts, area, settings };
};

const sections = (root: HTMLElement) =>
  [...root.querySelectorAll("section")].map((section) => ({
    title: section.querySelector("h2")?.textContent,
    entries: [...section.querySelectorAll("li")].map(
      (li) => li.querySelector(".font-medium")?.textContent,
    ),
    text: section.textContent,
  }));
const button = (root: HTMLElement, name: string) =>
  [...root.querySelectorAll("button")].find(
    (b) => b.getAttribute("aria-label") === name || b.textContent === name,
  ) as HTMLButtonElement;
const search = (root: HTMLElement, text: string) => {
  const input = root.querySelector("input[type=search]") as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  flush();
};

describe("the open popup", () => {
  it("shows the letter of each login before its title, hidden from screen readers (#271)", async () => {
    const { root } = await show(undefined);
    const marks = [...root.querySelectorAll('li > span > span[aria-hidden="true"]')];
    expect(marks.map((mark) => mark.textContent)).toEqual(["B", "G"]);
  });

  it.each(["de", "en"] as const)(
    "shows the entries for the page's host first, in %s",
    async (locale) => {
      const { root } = await show("portal.grosshandel.test", locale);
      const text = texts[locale];
      const [page, all] = sections(root);
      expect(page?.title).toBe(text.forHost.replace("{host}", "portal.grosshandel.test"));
      expect(page?.entries).toEqual(["Großhandel"]);
      expect(all?.entries).toEqual(["Bank", "Großhandel"]);
      expect(root.textContent).toContain(text.lockAfter);
    },
  );

  it("shows no entry for another host, not even a subdomain", async () => {
    const { root } = await show("www.portal.grosshandel.test");
    const [page] = sections(root);
    expect(page?.entries).toEqual([]);
    expect(page?.text).toContain(texts.de.noMatches);
  });

  it("searches, but never in passwords", async () => {
    const { root } = await show(undefined);
    search(root, "bank");
    expect(sections(root).map((s) => s.entries)).toEqual([["Bank"]]);
    search(root, "Heizung-Wasser-42");
    expect(sections(root).map((s) => s.entries)).toEqual([[]]);
  });

  it("filters the favorites", async () => {
    const { root } = await show("bank.test");
    button(root, texts.de.favorites).click();
    flush();
    expect(button(root, texts.de.favorites).getAttribute("aria-pressed")).toBe("true");
    expect(sections(root).map((s) => s.entries)).toEqual([["Großhandel"]]);
    button(root, texts.de.all).click();
    flush();
    expect(sections(root)).toHaveLength(2);
  });

  it("copies username and password on a click, and never shows the password", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { root, toasts } = await show("bank.test");
    expect(root.textContent).not.toContain("Heizung-Wasser-42");
    button(root, texts.de.copyPassword.replace("{title}", "Bank")).click();
    await settle();
    expect(writeText).toHaveBeenLastCalledWith("Heizung-Wasser-42");
    // happy-dom grants clipboard-write even without a gesture, so the toast names the 30 s alone
    expect(toasts.toasts().map((t) => t.text)).toContain(
      "Passwort kopiert. Die Zwischenablage leert sich nach 30 Sekunden nur, wenn Kennwort im Vordergrund ist.",
    );
    button(root, texts.de.copyUsername.replace("{title}", "Bank")).click();
    await settle();
    expect(writeText).toHaveBeenLastCalledWith("bank@weber-haustechnik.test");
  });

  it("opens the generator and goes back to the entries", async () => {
    const { root } = await show(undefined);
    button(root, texts.de.generator).click();
    await settle();
    expect(root.querySelector("output")?.textContent).toHaveLength(20);
    button(root, texts.de.generator).click();
    flush();
    expect(root.querySelector("input[type=search]")).not.toBeNull();
  });

  it("shows nothing when the server's company key is not the known one", async () => {
    loaded.vaults = "untrusted";
    const { root } = await show("bank.test");
    expect(root.querySelector("[role=alert]")?.textContent).toContain("Firmen-Schlüssel");
    expect(root.querySelectorAll("li")).toHaveLength(0);
  });
});

describe("the search of the open popup", () => {
  // #325: type at once, and the generator's button keeps the focus when the list comes back
  it("starts in the search where there is a mouse, only once", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(hover: hover)" }));
    try {
      const { root } = await show(undefined);
      expect(document.activeElement).toBe(root.querySelector("input[type=search]"));
      const generator = button(root, texts.de.generator);
      generator.focus();
      generator.click();
      await settle();
      generator.click();
      await settle();
      expect(root.querySelector("input[type=search]")).not.toBeNull();
      expect(document.activeElement).toBe(generator);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // #325
  it("says what it did not find, and leads from the favorites to the hits in all entries", async () => {
    const { root } = await show(undefined);
    search(root, "gibt es nicht");
    expect(root.textContent).toContain("Nichts gefunden für „gibt es nicht“.");
    expect(button(root, "1 Treffer in allen Einträgen")).toBeUndefined();
    button(root, texts.de.favorites).click();
    search(root, "test BANK");
    expect(sections(root).map((s) => s.entries)).toEqual([[]]);
    button(root, "1 Treffer in allen Einträgen").click();
    flush();
    expect(sections(root).map((s) => s.entries)).toEqual([["Bank"]]);
  });
});

// #183: one-time codes in the popup, and the person's choice to copy one after a fill
describe("one-time codes in the popup", () => {
  const COPY = "Einmalcode von DATEV kopieren";
  beforeEach(() => {
    loaded.entries = [
      withTotp(
        "DATEV",
        "https://datev.test/login",
        `otpauth://totp/DATEV:jonas?secret=${KEY_TEXT}`,
      ),
      stored("Bank", "https://bank.test", "Heizung-Wasser-42"),
    ];
  });

  it("shows the code of a match for the page with the seconds it holds, never its key", async () => {
    const { root } = await show("datev.test");
    const [page] = sections(root);
    expect(page?.text).toContain(spaced(expectedCode(AT)));
    expect(page?.text).toContain("noch 25 s");
    expect(root.innerHTML).not.toContain(KEY_TEXT);
    expect(root.innerHTML).not.toContain("otpauth");
  });

  it("shows no code on a page of another host, not even a subdomain", async () => {
    const { root } = await show("www.datev.test");
    expect(root.textContent).not.toContain(spaced(expectedCode(AT)));
    expect(root.innerHTML).not.toContain(KEY_TEXT);
  });

  it("copies the code on a click, for a match and in the list", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { root, toasts } = await show("datev.test");
    const buttons = [...root.querySelectorAll("button")].filter(
      (b) => b.getAttribute("aria-label") === COPY,
    );
    expect(buttons).toHaveLength(2);
    for (const copy of buttons) {
      writeText.mockClear();
      copy.click();
      await settle();
      expect(writeText).toHaveBeenLastCalledWith(expectedCode(AT));
    }
    // The popup copies a code like any secret (copyText): the toast names the clearing
    expect(toasts.toasts().map((t) => t.text)).toContain(
      "Einmalcode kopiert. Die Zwischenablage leert sich nach 30 Sekunden nur, wenn Kennwort im Vordergrund ist.",
    );
    expect(button(root, "Einmalcode von Bank kopieren")).toBeUndefined();
  });

  it("offers nothing to copy for a key that is no key", async () => {
    loaded.entries = [withTotp("DATEV", "https://datev.test", "kein schlüssel")];
    const { root } = await show("datev.test");
    expect(button(root, COPY)).toBeUndefined();
  });
});

describe("the popup's settings", () => {
  const toggle = (root: HTMLElement) =>
    root.querySelector<HTMLInputElement>('input[role="switch"]') as HTMLInputElement;

  it.each(["de", "en"] as const)("copy no code after a fill by default, in %s", async (locale) => {
    const { root, area, settings } = await show(undefined, locale);
    await settings(true);
    expect(root.querySelector("h1")?.textContent).toBe(texts[locale].settings);
    expect(root.textContent).toContain(texts[locale].copyCode);
    expect(toggle(root).checked).toBe(false);
    expect(area.items.has(SETTINGS_ITEM)).toBe(false);
  });

  it("remember the choice to copy the code after a fill", async () => {
    const { root, area, settings } = await show(undefined);
    await settings(true);
    toggle(root).click();
    await settle();
    expect(area.items.get(SETTINGS_ITEM)).toEqual({ copyCodeAfterFill: true });
    expect(toggle(root).checked).toBe(true);
    toggle(root).click();
    await settle();
    expect(area.items.get(SETTINGS_ITEM)).toEqual({ copyCodeAfterFill: false });
  });

  it("show the switch as it was when the browser did not take the choice", async () => {
    const { root, area, settings } = await show(undefined);
    area.set = async () => Promise.reject(new Error("no area"));
    await settings(true);
    toggle(root).click();
    await settle();
    expect(toggle(root).checked).toBe(false);
    expect(area.items.has(SETTINGS_ITEM)).toBe(false);
  });

  it("show what was chosen before", async () => {
    const { root, area, settings } = await show(undefined);
    area.items.set(SETTINGS_ITEM, { copyCodeAfterFill: true });
    await settings(true);
    expect(toggle(root).checked).toBe(true);
  });

  it("name the keyboard shortcut the browser has for the popup", async () => {
    const { root, settings } = await show(undefined);
    await settings(true);
    expect(root.querySelector("kbd")?.textContent).toBe("Ctrl+Shift+Y");
  });

  it("say so when the browser has no shortcut for the popup", async () => {
    const { root, settings } = await show(undefined, "de", "");
    await settings(true);
    expect(root.querySelector("kbd")).toBeNull();
    expect(root.textContent).toContain(texts.de.noShortcut);
  });

  it("go back to the entries, and make way for the generator", async () => {
    const { root, settings } = await show(undefined);
    await settings(true);
    expect(root.querySelector("input[type=search]")).toBeNull();
    await settings(false);
    expect(root.querySelector("input[type=search]")).not.toBeNull();
    await settings(true);
    button(root, texts.de.generator).click();
    await settle();
    expect(root.querySelector("h1")?.textContent).toBe(texts.de.generator);
    button(root, texts.de.generator).click();
    await settle();
    expect(root.querySelector("input[type=search]")).not.toBeNull();
  });
});
