import { type Locale, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createNavigation, type Navigation } from "../navigation.ts";
import { Rail } from "./rail.tsx";

// #272: every item of the rail carries its name; that nothing is cut off is checked in
// e2e/rail.spec.ts
let dispose = () => {};
let nav: Navigation | undefined;
afterEach(() => {
  dispose();
  nav?.dispose();
  document.body.innerHTML = "";
});

const open = (locale: Locale, props: { account?: string; onLock?: () => void } = {}) => {
  setLocale(locale, { reload: false });
  window.history.replaceState(null, "", "/entries");
  const root = document.createElement("div");
  document.body.append(root);
  const navigation = createNavigation(window);
  nav = navigation;
  dispose = render(
    () => <Rail nav={navigation} onLock={props.onLock ?? (() => {})} account={props.account} />,
    root,
  );
  flush();
  return root;
};
const texts = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.textContent);

describe("the rail", () => {
  it("shows the short names of the tab bar, German and English", () => {
    expect(texts(open("de"), "a")).toEqual([
      "Einträge",
      "Generator",
      "Links",
      "Team",
      "Einstellungen",
    ]);
    dispose();
    expect(texts(open("en"), "a")).toEqual(["Entries", "Generator", "Links", "Team", "Settings"]);
  });

  it("keeps the whole name for screen readers where the shown one is shorter", () => {
    const links = open("de").querySelector('a[href="/links"]');
    expect(links?.getAttribute("aria-label")).toBe("Einmal-Links");
  });

  it("names the lock once and keeps its shortcut in the tooltip", () => {
    const onLock = vi.fn();
    const root = open("de", { onLock });
    const lock = root.querySelector("button");
    expect(lock?.textContent).toBe("Sperren");
    expect(lock?.getAttribute("aria-keyshortcuts")).toBe("Control+L Meta+L");
    // aria-keyshortcuts says it already, so the tooltip is not read out as well
    expect(lock?.hasAttribute("aria-describedby")).toBe(false);
    expect(texts(root, '[role="tooltip"]')).toContain("Strg+L");
    lock?.click();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "l", ctrlKey: true }));
    expect(onLock).toHaveBeenCalledTimes(2);
  });

  it("names the account, and whose it is once for screen readers and in the tooltip", () => {
    const root = open("de", { account: "Jonas Weber" });
    const account = root.querySelector('[role="img"]');
    expect(account?.textContent).toBe("Konto");
    expect(account?.getAttribute("aria-label")).toBe("Konto von Jonas Weber");
    expect(account?.hasAttribute("aria-describedby")).toBe(false);
    // Only what the names do not say is left as a tooltip
    expect(texts(root, '[role="tooltip"]')).toEqual(["Strg+L", "Konto von Jonas Weber"]);
  });
});
