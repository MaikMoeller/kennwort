import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntryList } from "./entry-list.tsx";

// #270: user name and password are copied from the list, without opening the entry
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

const SECRET = "Rohr-Ventil-2026!";
const entry = (title: string, values: { username?: string; password?: string }): ShownEntry =>
  shown({
    idText: title,
    vaultIdText: "v1",
    role: "edit",
    version: 1,
    content: {
      type: "login",
      title,
      fields: Object.entries(values).map(([id, value]) => ({
        id,
        name: "",
        value,
        kind: id === "password" ? ("secret" as const) : ("text" as const),
      })),
      tags: [],
      favorite: false,
      history: [],
    },
  });
const bank = () => entry("Bank", { username: "jonas", password: SECRET });
const note = () => entry("Notiz", {});
const user = () => entry("Nur Name", { username: "anna" });
const wifi = () => entry("WLAN", { password: "Heizung-42" });

const long = () =>
  Array.from({ length: 500 }, (_, i) =>
    entry(`Nr ${String(i).padStart(3, "0")}`, { username: "jonas", password: SECRET }),
  );

/** A long list comes in portions, one per frame (#293): lets the frames pass until all rows are there */
const stubFrames = () => {
  const waiting: FrameRequestCallback[] = [];
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((run) => waiting.push(run));
  return () => {
    flush();
    while (waiting.length > 0) {
      waiting.shift()?.(0);
      flush();
    }
  };
};

/** On a touch screen by default; there every row in view has its button. `narrow`: a mouse under xl */
const listed = (first: ShownEntry[], device: "touch" | "mouse" | "narrow" = "touch") => {
  const allFrames = stubFrames();
  const queries = new Map<string, EventTarget & { matches: boolean }>();
  const isWide = (query: string) => query.includes("80rem");
  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const matches = device === "mouse" || (device === "narrow" && !isWide(query));
    const made = Object.assign(new EventTarget(), { matches });
    queries.set(query, made);
    return made as unknown as MediaQueryList;
  });
  /** The window gets narrower than xl */
  const narrow = () => {
    for (const [query, made] of queries)
      if (isWide(query)) {
        made.matches = false;
        made.dispatchEvent(new Event("change"));
      }
    flush();
  };
  setLocale("de", { reload: false });
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  const [entries, setEntries] = createSignal(first);
  const [selected, setSelected] = createSignal<string>();
  const toasts = createToasts();
  const go = vi.fn();
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => (
      <EntryList
        nav={{ go, path: () => "/entries" } as never}
        filter={{ kind: "all" }}
        selected={selected()}
        entries={entries()}
        bulk={{ onDelete: () => {} }}
        toasts={toasts}
      />
    ),
    root,
  );
  allFrames();
  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
  const names = () => buttons().map((b) => b.getAttribute("aria-label"));
  /** The mouse on a row */
  const point = (at: number) => {
    const option = root.querySelectorAll<HTMLElement>('[role="option"]')[at] as HTMLElement;
    option.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    flush();
  };
  const button = (name: string) =>
    buttons().find((b) => b.getAttribute("aria-label") === name) as HTMLButtonElement;
  const stops = () =>
    buttons().flatMap((b) => (b.tabIndex === 0 ? [b.getAttribute("aria-label")] : []));
  return {
    root,
    go,
    writeText,
    toasts,
    setEntries,
    setSelected,
    names,
    button,
    stops,
    point,
    narrow,
  };
};
const press = (key: string) => {
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  flush();
  return document.activeElement?.getAttribute("aria-label");
};

describe("EntryList: copying from a row", () => {
  it("copies user name and password as the open entry does, and opens nothing", async () => {
    const { button, writeText, toasts, go } = listed([bank()], "mouse");
    button("Passwort von Bank kopieren").click();
    await vi.waitFor(() => expect(toasts.toasts()[0]?.text).toMatch(/^Passwort kopiert\./));
    expect(writeText).toHaveBeenLastCalledWith(SECRET);
    button("Benutzername von Bank kopieren").click();
    await vi.waitFor(() => expect(writeText).toHaveBeenLastCalledWith("jonas"));
    expect(go).not.toHaveBeenCalled();
  });

  it("never has the password in the page, nor a button inside an option", () => {
    const { root } = listed([bank(), wifi()]);
    expect(root.innerHTML).not.toContain(SECRET);
    expect(root.innerHTML).not.toContain("Heizung-42");
    expect(root.querySelector('[role="listbox"] button')).toBeNull();
  });

  it("offers only what an entry has, and nothing while choosing several", () => {
    const { root, names } = listed([bank(), note(), user(), wifi()]);
    expect(names()).toEqual(["Passwort von Bank kopieren", "Passwort von WLAN kopieren"]);
    [...root.querySelectorAll("button")].find((b) => b.textContent === "Auswählen")?.click();
    flush();
    expect(names()).toEqual([]);
  });

  it("has no toolbar where no entry has anything to copy", () => {
    expect(listed([note()]).root.querySelector('[role="toolbar"]')).toBeNull();
  });

  it("shows both on the row under the mouse, beside the one Tab arrives at", () => {
    const { names, point } = listed([user(), bank(), note(), wifi()], "mouse");
    const stop = ["Benutzername von Bank kopieren", "Passwort von Bank kopieren"];
    expect(names()).toEqual(stop);
    point(1); // the note
    expect(names()).toEqual(stop);
    point(2);
    expect(names()).toEqual([...stop, "Benutzername von Nur Name kopieren"]);
    point(3);
    expect(names()).toEqual([...stop, "Passwort von WLAN kopieren"]);
  });

  // #272: the narrower list keeps the room for the titles
  it("shows only the password's button with a mouse under xl", () => {
    const { names, point } = listed([user(), bank(), wifi()], "narrow");
    expect(names()).toEqual(["Passwort von Bank kopieren"]);
    point(1);
    expect(names()).toEqual(["Passwort von Bank kopieren"]);
    point(2);
    expect(names()).toEqual(["Passwort von Bank kopieren", "Passwort von WLAN kopieren"]);
  });

  // 2,000 entries with buttons each made scrolling twice as slow; a number, as times vary in CI
  it("has buttons only for the rows in view, however long the list", () => {
    const { root, names } = listed(long());
    expect(root.querySelectorAll('[role="option"]')).toHaveLength(500);
    expect(names().length).toBeGreaterThan(20);
    expect(names().length).toBeLessThan(50);
  });

  it("has buttons only for two rows with a mouse, however long the list", () => {
    const { names, point } = listed(long(), "mouse");
    point(300);
    expect(names()).toHaveLength(4);
  });

  it("moves the buttons along with the rows that scroll into view", () => {
    const place = vi.spyOn(Element.prototype, "getBoundingClientRect");
    place.mockReturnValue(new DOMRect(0, -200 * 54, 340, 500 * 54));
    const { names } = listed(long());
    document.body.dispatchEvent(new Event("scroll"));
    flush();
    place.mockRestore();
    expect(names()).toContain("Passwort von Nr 200 kopieren");
    expect(names()).toContain("Passwort von Nr 210 kopieren");
    // The tab stop stays, the first rows' other buttons are gone
    expect(names()).toContain("Passwort von Nr 000 kopieren");
    expect(names()).not.toContain("Passwort von Nr 001 kopieren");
    expect(names().length).toBeLessThan(50);
  });
});

describe("EntryList: the copy buttons with the keyboard", () => {
  it("are one tab stop, at the open entry or else the first password", () => {
    const { stops, setSelected } = listed([user(), bank(), wifi()]);
    const [first] = stops();
    expect(stops()).toHaveLength(1);
    setSelected("WLAN");
    flush();
    expect(first).toMatch(/^Passwort von /);
    expect(stops()).toEqual(["Passwort von WLAN kopieren"]);
  });

  it("move between rows with up and down and inside a row with left and right", () => {
    const { button, stops, go } = listed([bank(), note(), wifi()], "mouse");
    button("Passwort von Bank kopieren").focus();
    expect(press("ArrowDown")).toBe("Passwort von WLAN kopieren");
    expect(stops()).toEqual(["Passwort von WLAN kopieren"]);
    expect(press("ArrowUp")).toBe("Passwort von Bank kopieren");
    expect(press("ArrowLeft")).toBe("Benutzername von Bank kopieren");
    expect(press("ArrowRight")).toBe("Passwort von Bank kopieren");
    expect(go).not.toHaveBeenCalled();
  });

  it("go by the entries, also to a row that had no buttons yet", () => {
    const { button, setSelected, stops } = listed(long(), "mouse");
    setSelected("Nr 400");
    flush();
    expect(stops()).toEqual(["Passwort von Nr 400 kopieren"]);
    button("Passwort von Nr 400 kopieren").focus();
    expect(press("ArrowDown")).toBe("Passwort von Nr 401 kopieren");
    expect(press("End")).toBe("Passwort von Nr 499 kopieren");
    expect(press("ArrowDown")).toBe("Passwort von Nr 000 kopieren");
  });

  it.each([
    ["another device deletes the focused entry", () => [wifi()], "Passwort von WLAN kopieren"],
    [
      "the focused entry loses its password",
      () => [entry("Bank", {}), wifi()],
      "Passwort von WLAN kopieren",
    ],
    ["nothing is left to copy", () => [note()], "Alle Einträge"],
  ])("keep the focus in the list when %s", async (_, after, name) => {
    const { button, setEntries } = listed([bank(), wifi()], "mouse");
    button("Passwort von Bank kopieren").focus();
    setEntries(after());
    flush();
    await Promise.resolve();
    expect(document.activeElement?.getAttribute("aria-label")).toBe(name);
  });

  it("move the focus to the entry's password when the window gets too narrow for both", async () => {
    const portal = entry("Portal", { username: "weber", password: SECRET });
    const { button, narrow, setSelected, stops } = listed([bank(), portal], "mouse");
    setSelected("Portal");
    flush();
    button("Benutzername von Portal kopieren").focus();
    narrow();
    await Promise.resolve();
    expect(stops()).toEqual(["Passwort von Portal kopieren"]);
    expect(document.activeElement).toBe(button("Passwort von Portal kopieren"));
  });

  it("take no focus from the search, nor when it was nowhere", async () => {
    const { root, setEntries } = listed([bank(), wifi()], "mouse");
    setEntries([wifi()]);
    flush();
    await Promise.resolve();
    expect(document.activeElement).toBe(document.body);
    const search = root.querySelector("input");
    search?.focus();
    setEntries([bank()]);
    flush();
    await Promise.resolve();
    expect(document.activeElement).toBe(search);
  });

  it("keep the focus when the entries arrive anew", () => {
    const { button, setEntries } = listed([bank(), wifi()]);
    button("Passwort von WLAN kopieren").focus();
    setEntries([entry("Anker", { password: "x" }), bank(), wifi()]);
    flush();
    expect(document.activeElement).toBe(button("Passwort von WLAN kopieren"));
  });
});
