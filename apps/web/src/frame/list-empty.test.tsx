import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNavigation } from "../navigation.ts";
import type { ListFilter } from "../routes.ts";
import { EntryList } from "./entry-list.tsx";

// #325: a list without entries says why there are none, and where the search has hits
const mounted = { dispose: () => {} };
beforeEach(() => setLocale("de", { reload: false }));
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
  history.replaceState(null, "", "/");
});

const entry = (title: string, vault: string): ShownEntry =>
  shown({
    idText: title,
    vaultIdText: vault,
    role: "edit",
    version: 1,
    content: { type: "note", title, fields: [], tags: [], favorite: false, history: [] },
  });

const show = (filter: ListFilter, entries: ShownEntry[], stillLoads = false) => {
  const [loading, setLoading] = createSignal(stillLoads);
  const [list, setList] = createSignal(entries);
  const nav = createNavigation(window);
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <EntryList
        nav={nav}
        filter={filter}
        selected={undefined}
        toasts={createToasts()}
        entries={list()}
        loading={loading()}
      />
    ),
    root,
  );
  flush();
  const search = (text: string) => {
    const input = root.querySelector("input[type=search]") as HTMLInputElement;
    input.value = text;
    input.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
  };
  const button = (part: string) =>
    [...root.querySelectorAll("button")].find((b) => b.textContent?.includes(part));
  return { root, nav, search, setList, setLoading, button };
};

const vault = { kind: "vault", id: "v" } as const;

describe("EntryList: a search without a hit", () => {
  it("names what it searched for and leads to the hits in all entries", () => {
    const { root, nav, search, button } = show(vault, [
      entry("Telekom Büro", "w"),
      entry("Telekom Lager", "w"),
      entry("Bank", "v"),
    ]);
    search(" telekom ");
    expect(root.textContent).toContain("Nichts gefunden für „telekom“.");
    expect(root.textContent).not.toContain("Keine Einträge");
    button("2 Treffer in allen Einträgen")?.click();
    flush();
    expect(nav.route()).toEqual({ page: "entries", filter: { kind: "all" } });
  });

  it("says one hit for one, and offers nothing where no entry has one", () => {
    const { root, search, button } = show(vault, [entry("Telekom Büro", "w"), entry("Bank", "v")]);
    search("büro telekom");
    expect(button("Treffer")?.textContent).toBe("1 Treffer in allen Einträgen");
    search("Sparkasse");
    expect(root.textContent).toContain("Nichts gefunden für „Sparkasse“.");
    expect(button("Treffer")).toBeUndefined();
  });

  it("stays „Keine Einträge“ without a search", () => {
    const { root, search } = show(vault, [entry("Bank", "w")]);
    search("  ");
    expect(root.textContent).toContain("Keine Einträge");
  });
});

describe("EntryList: while the vaults still load", () => {
  const LOADING = "Einträge werden geladen …";
  const status = (root: HTMLElement) => root.querySelector('[role="status"]')?.textContent;

  it("says so instead of „Keine Einträge“ or „Nichts gefunden“, which it does not know yet", () => {
    const { root, search, setLoading } = show({ kind: "all" }, [], true);
    expect(status(root)).toBe(LOADING);
    expect(root.textContent).not.toContain("Keine Einträge");
    search("bank");
    expect(root.textContent).not.toContain("Nichts gefunden");
    setLoading(false);
    flush();
    expect(root.textContent).toContain("Nichts gefunden für „bank“.");
    expect(root.textContent).not.toContain(LOADING);
  });

  it("says so under the entries that are there already", () => {
    const { root, setLoading } = show({ kind: "all" }, [entry("Bank", "v")], true);
    expect(root.querySelectorAll('[role="option"]')).toHaveLength(1);
    expect(status(root)).toBe(LOADING);
    setLoading(false);
    flush();
    expect(root.textContent).not.toContain(LOADING);
  });
});
