import { createToasts, setLocale } from "@kennwort/ui";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { entries, vaultName, vaults } from "../demo-entries.test-kit.ts";
import { createNavigation, type Navigation } from "../navigation.ts";
import type { TrashOfList } from "./entry-list.tsx";
import { Frame } from "./frame.tsx";

// #191: what the phone needs from the frame; the layout itself is checked in e2e/phone.spec.ts
let dispose = () => {};
let nav: Navigation | undefined;
afterEach(() => {
  dispose();
  nav?.dispose();
  document.body.innerHTML = "";
});

type Extra = { onLock?: () => void; notice?: () => JSX.Element; trash?: TrashOfList };
const open = (path: string, extra: Extra = {}) => {
  setLocale("de", { reload: false });
  window.history.replaceState(null, "", path);
  const root = document.createElement("div");
  document.body.append(root);
  const navigation = createNavigation(window);
  nav = navigation;
  dispose = render(
    () => (
      <Frame
        nav={navigation}
        onLock={extra.onLock ?? (() => {})}
        onLocale={() => {}}
        onAddDevice={() => {}}
        entries={() => entries}
        vaults={() => vaults}
        vaultName={vaultName}
        notice={extra.notice}
        trash={extra.trash}
        toasts={createToasts()}
      />
    ),
    root,
  );
  flush();
  return root;
};

const rows = (root: ParentNode) =>
  [...root.querySelectorAll('[role="option"]')].map((option) => option.textContent ?? "");
const vaultSelect = (root: ParentNode) =>
  root.querySelector('select[aria-label="Tresor"]') as HTMLSelectElement;
const choose = (select: HTMLSelectElement, value: string) => {
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  flush();
};

// #326: the link under the list is far down with 500 entries
describe("the way to the trash without scrolling", () => {
  const trash = (total: number) => ({ count: () => 0, total: () => total, open: vi.fn() });
  const inSidebar = (root: ParentNode) =>
    [...root.querySelectorAll("aside button")].find((b) => b.textContent?.startsWith("Papierkorb"));

  it("is in the sidebar with the number of entries, and opens the trash of all vaults", () => {
    const full = trash(3);
    const root = open("/favorites", { trash: full });
    expect(inSidebar(root)?.textContent).toBe("Papierkorb3");
    (inSidebar(root) as HTMLElement).click();
    expect(full.open).toHaveBeenCalledWith({ kind: "all" });
  });

  it("is the last choice beside the chips on a phone, and leaves the list as it is", () => {
    const full = trash(3);
    const root = open("/favorites", { trash: full });
    const last = [...vaultSelect(root).options].at(-1);
    expect(last?.textContent).toBe("Papierkorb");
    choose(vaultSelect(root), last?.value ?? "");
    expect(full.open).toHaveBeenCalledWith({ kind: "all" });
    expect(vaultSelect(root).value).toBe("");
    expect(window.location.pathname).toBe("/favorites");
  });

  it("is in neither while the trash is empty", () => {
    const root = open("/entries", { trash: trash(0) });
    expect(inSidebar(root)).toBeUndefined();
    expect([...vaultSelect(root).options].map((o) => o.textContent)).not.toContain("Papierkorb");
  });
});

describe("the entry list on a phone", () => {
  it("names the vault of every row", () => {
    const root = open("/entries");
    // demo.json: the Sparkasse is in „Buchhaltung“, the mailbox in „Büro“
    expect(rows(root).find((row) => row.includes("Sparkasse"))).toContain("Buchhaltung");
    expect(rows(root).find((row) => row.includes("Mail info@"))).toContain("Büro");
    const vaults = ["Persönlich", "Büro", "Buchhaltung", "Kunden-Zugänge", "Baustellen-Tablets"];
    for (const row of rows(root)) expect(vaults.some((name) => row.includes(name))).toBe(true);
  });

  it("narrows the list to the vault chosen beside the chips, and widens it again", () => {
    const root = open("/entries");
    const all = rows(root).length;
    expect([...vaultSelect(root).options].map((option) => option.textContent)).toEqual([
      "Alle Tresore",
      "Persönlich",
      "Büro",
      "Buchhaltung",
      "Kunden-Zugänge",
      "Baustellen-Tablets",
    ]);
    expect(vaultSelect(root).value).toBe("");
    expect(vaultSelect(root).dataset.state).toBe("off");
    choose(vaultSelect(root), "office");
    expect(window.location.pathname).toBe("/vaults/office");
    expect(root.querySelector("h1")?.textContent).toBe("Büro");
    expect(vaultSelect(root).value).toBe("office");
    expect(vaultSelect(root).dataset.state).toBe("on");
    expect(rows(root).length).toBeGreaterThan(0);
    expect(rows(root).length).toBeLessThan(all);
    for (const row of rows(root)) expect(row).toContain("Büro");
    choose(vaultSelect(root), "");
    expect(window.location.pathname).toBe("/entries");
    expect(rows(root)).toHaveLength(all);
  });
});

describe("locking on a phone", () => {
  it("locks from the header of every page, also without the notifications", () => {
    for (const path of ["/entries", "/generator", "/settings", "/nope"]) {
      const onLock = vi.fn();
      const root = open(path, { onLock });
      const lock = root.querySelector<HTMLButtonElement>('header button[aria-label="Sperren"]');
      expect(lock, path).not.toBeNull();
      lock?.click();
      expect(onLock, path).toHaveBeenCalledTimes(1);
      dispose();
      nav?.dispose();
    }
  });

  it("keeps locking out of the settings: no danger zone for a harmless button", () => {
    const root = open("/settings");
    const tabs = [...root.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs).toContain("Allgemein");
    expect(tabs).not.toContain("Gefahrenzone");
    expect(root.querySelector("#main-content")?.textContent).not.toContain("Sperren");
  });
});

describe("a notice of the app", () => {
  it("stands in the frame above the tab bar, so it takes room instead of covering the page", () => {
    const root = open("/entries", { notice: () => <p id="notice">Offline – nur lesen.</p> });
    const notice = root.querySelector("#notice") as HTMLElement;
    const tabBar = [...root.querySelectorAll('nav[aria-label="Hauptnavigation"]')].at(-1);
    const main = root.querySelector("#main-content") as HTMLElement;
    expect(main.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      notice.compareDocumentPosition(tabBar as Element) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
