import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { markToChange } from "../entries/to-change.ts";
import { createNavigation } from "../navigation.ts";
import type { ListFilter } from "../routes.ts";
import { EntryList } from "./entry-list.tsx";

// #193: the badge „ändern“ in the list turns red in the last week before an entry expires
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const expiring = (title: string, day: string): ShownEntry =>
  shown({
    idText: title,
    vaultIdText: "v",
    role: "edit",
    version: 1,
    content: {
      type: "note",
      title,
      fields: [{ id: "expires", name: "", value: day, kind: "text" }],
      tags: [],
      favorite: false,
      history: [],
    },
  });

describe("EntryList: the badge of an expiring entry", () => {
  it("is the warning badge from 30 days before and the red one from 7 days before", () => {
    setLocale("de", { reload: false });
    const entries = markToChange(
      [
        expiring("A in 30 Tagen", "2027-01-10"),
        expiring("B in 8 Tagen", "2026-12-19"),
        expiring("C in 7 Tagen", "2026-12-18"),
        expiring("D vorbei", "2026-12-01"),
        expiring("E in 31 Tagen", "2027-01-11"),
      ],
      "2026-12-11",
    );
    const [filter, setFilter] = createSignal<ListFilter>({ kind: "all" });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryList
          nav={createNavigation(window)}
          filter={filter()}
          selected={undefined}
          toasts={createToasts()}
          entries={entries}
        />
      ),
      root,
    );
    flush();
    const badgesNow = () =>
      [...root.querySelectorAll('[role="option"]')].map((option) => {
        const badge = [...option.querySelectorAll("span")].find((s) => s.textContent === "ändern");
        const tone = badge?.className.includes("bg-danger")
          ? "danger"
          : badge?.className.includes("text-warning")
            ? "warning"
            : "none";
        return [option.textContent?.slice(0, 1), tone];
      });
    expect(badgesNow()).toEqual([
      ["A", "warning"],
      ["B", "warning"],
      ["C", "danger"],
      ["D", "danger"],
      ["E", "none"],
    ]);
    // Under „Zum Ändern“ all are to be changed: only what is urgent stands out (#325)
    setFilter({ kind: "to-change" });
    flush();
    expect(badgesNow()).toEqual([
      ["A", "none"],
      ["B", "none"],
      ["C", "danger"],
      ["D", "danger"],
    ]);
    expect(root.querySelector('[role="option"] [title]')?.getAttribute("title")).toBe(
      "A in 30 Tagen",
    );
  });
});

// Issue 176: choosing several entries ends with „Fertig“, also once the list shows none to choose
describe("EntryList: choosing several entries", () => {
  it("keeps „Fertig“ while choosing, also in a list where nothing can be chosen", () => {
    setLocale("de", { reload: false });
    const note = (title: string, role: "edit" | "read") =>
      shown({
        idText: title,
        vaultIdText: role === "edit" ? "v1" : "v2",
        role,
        version: 1,
        content: { type: "note", title, fields: [], tags: [], favorite: false, history: [] },
      });
    const [list, setList] = createSignal([note("Sparkasse", "edit"), note("Nur lesen", "read")]);
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryList
          nav={createNavigation(window)}
          filter={{ kind: "all" }}
          selected={undefined}
          toasts={createToasts()}
          entries={list()}
          bulk={{ onDelete: () => {} }}
        />
      ),
      root,
    );
    flush();
    const button = (name: string) =>
      [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
    button("Auswählen")?.click();
    flush();
    expect(root.querySelectorAll('input[type="checkbox"]').length).toBe(2);
    // the list now shows only an entry this account may only read
    setList([note("Nur lesen", "read")]);
    flush();
    button("Fertig")?.click();
    flush();
    expect(root.querySelectorAll('input[type="checkbox"]').length).toBe(0);
    expect(root.querySelectorAll('[role="option"]').length).toBe(1);
    // and with nothing to choose there is nothing to start choosing
    expect(button("Auswählen")).toBeUndefined();
  });
});

// #271: a login's letter is decoration, so what a screen reader reads of the row stays as it was
describe("EntryList: what stands before an entry", () => {
  it("is the first letter of a login and the icon of any other kind, both hidden", () => {
    setLocale("de", { reload: false });
    const one = (type: "login" | "wifi", title: string) =>
      shown({
        idText: title,
        vaultIdText: "v",
        role: "edit",
        version: 1,
        content: { type, title, fields: [], tags: [], favorite: false, history: [] },
      });
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryList
          nav={createNavigation(window)}
          filter={{ kind: "all" }}
          selected={undefined}
          toasts={createToasts()}
          entries={[one("login", "sparkasse"), one("wifi", "WLAN Büro")]}
        />
      ),
      root,
    );
    flush();
    const [login, wifi] = [...root.querySelectorAll('[role="option"]')];
    const mark = login?.querySelector('span[aria-hidden="true"]');
    expect(mark?.textContent).toBe("S");
    mark?.remove();
    expect(login?.textContent).not.toMatch(/^S/);
    expect(login?.querySelector("svg")).toBeNull();
    expect(wifi?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    expect(wifi?.querySelector('span[aria-hidden="true"]')).toBeNull();
  });
});

// #276: with 2,000 entries, making every row anew on a key press, a click or a sync takes most of
// the wait
describe("EntryList: the rows there are", () => {
  /** The list with an address and entries that change, and its rows as elements */
  const shownList = () => {
    setLocale("de", { reload: false });
    const [route, setRoute] = createSignal<{ filter: ListFilter; selected?: string }>({
      filter: { kind: "all" },
    });
    const [entries, setEntries] = createSignal<ShownEntry[]>(
      ["Aral", "Baumarkt", "Bauhof"].map((title) => expiring(title, "")),
    );
    const counted: ListFilter[] = [];
    const count = (filter: ListFilter) => counted.push(filter);
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryList
          nav={createNavigation(window)}
          trash={{ count, total: () => 0, open: () => {} }}
          filter={route().filter}
          selected={route().selected}
          toasts={createToasts()}
          entries={entries()}
        />
      ),
      root,
    );
    flush();
    return {
      root,
      setRoute,
      setEntries,
      counted,
      rows: () => [...root.querySelectorAll('[role="option"]')],
    };
  };

  it("stay the same elements while a search narrows and an entry opens", () => {
    const { root, setRoute, rows } = shownList();
    const [, bauhof, baumarkt] = rows();
    const search = root.querySelector("input") as HTMLInputElement;
    search.value = "bau";
    search.dispatchEvent(new InputEvent("input", { bubbles: true }));
    flush();
    expect(rows()).toHaveLength(2);
    expect(rows()[0]).toBe(bauhof);
    // Opening an entry is a new address, and with it a new object for the same filter
    setRoute({ filter: { kind: "all" }, selected: "Baumarkt" });
    flush();
    expect(rows()[1]).toBe(baumarkt);
    expect(baumarkt?.getAttribute("aria-selected")).toBe("true");
  });

  it("are not looked through again when an entry opens, but in another list (#292)", () => {
    const { setRoute, counted } = shownList();
    setRoute({ filter: { kind: "all" }, selected: "Aral" });
    flush();
    expect(counted).toEqual([{ kind: "all" }]);
    setRoute({ filter: { kind: "vault", id: "v" }, selected: "Aral" });
    flush();
    expect(counted).toEqual([{ kind: "all" }, { kind: "vault", id: "v" }]);
  });

  it("stay after a sync that gives every entry anew, but for the entry that changed", () => {
    const { setEntries, rows } = shownList();
    const [aral, , baumarkt] = rows();
    setEntries((now) =>
      now.map((entry) =>
        entry.id === "Bauhof" ? { ...entry, title: "Bauhof Kiel", weak: true } : { ...entry },
      ),
    );
    flush();
    expect(rows()[0]).toBe(aral);
    expect(rows()[1]?.textContent).toMatch(/^Bauhof Kiel.*ändern$/);
    expect(rows()[2]).toBe(baumarkt);
  });
});
