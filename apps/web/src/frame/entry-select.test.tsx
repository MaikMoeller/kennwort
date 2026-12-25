import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { type Bulk, SelectList, selectable } from "./entry-select.tsx";

// Issue 176: several entries chosen in the list go to the trash or to another vault together

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const entry = (id: string, title: string, role: "read" | "edit" = "edit"): ShownEntry =>
  shown({
    idText: id,
    vaultIdText: "v1",
    role,
    version: 1,
    content: { type: "login", title, fields: [], tags: [], favorite: false, history: [] },
  });
const entries = [
  entry("e1", "Sparkasse"),
  entry("e2", "Telekom"),
  entry("e3", "Nur lesen", "read"),
  { ...entry("e4", "Geteilt"), sharedBy: "Anna" },
];

const setup = (bulk: Partial<Bulk> = {}, all: ShownEntry[] = entries, drawn = all) => {
  setLocale("de", { reload: false });
  const calls: [string, string[]][] = [];
  const done = { count: 0 };
  const actions: Bulk = {
    onDelete: (chosen) => calls.push(["delete", chosen.map((e) => e.title)]),
    onMove: (chosen) => calls.push(["move", chosen.map((e) => e.title)]),
    ...bulk,
  };
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(
    () => (
      <SelectList
        label="Büro"
        entries={drawn}
        all={all}
        bulk={actions}
        onDone={() => done.count++}
      />
    ),
    root,
  );
  flush();
  const box = (title: string) =>
    [...root.querySelectorAll("label")]
      .find((l) => l.textContent?.includes(title))
      ?.querySelector("input") as HTMLInputElement;
  const pick = (title: string) => {
    box(title).click();
    flush();
  };
  const button = (name: string) =>
    [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  return { root, calls, done, box, pick, button };
};

describe("choosing several entries", () => {
  it("lets only entries this account may change be chosen", () => {
    expect(entries.map(selectable)).toEqual([true, true, false, false]);
    const s = setup();
    expect(s.box("Sparkasse").disabled).toBe(false);
    expect(s.box("Nur lesen").disabled).toBe(true);
    expect(s.box("Geteilt").disabled).toBe(true);
  });

  it("counts what is chosen and offers nothing to do with none", () => {
    const s = setup();
    expect(s.root.querySelector('[role="status"]')?.textContent).toBe("0 ausgewählt");
    expect(s.button("Löschen …")?.disabled).toBe(true);
    expect(s.button("Verschieben …")?.disabled).toBe(true);
    s.pick("Sparkasse");
    s.pick("Telekom");
    expect(s.root.querySelector('[role="status"]')?.textContent).toBe("2 ausgewählt");
    s.pick("Telekom");
    expect(s.root.querySelector('[role="status"]')?.textContent).toBe("1 ausgewählt");
    expect(s.button("Löschen …")?.disabled).toBe(false);
  });

  it("hands the chosen entries to delete or to move, and ends the choosing", () => {
    const s = setup();
    s.pick("Telekom");
    s.pick("Sparkasse");
    s.button("Löschen …")?.click();
    expect(s.calls).toEqual([["delete", ["Sparkasse", "Telekom"]]]);
    expect(s.done.count).toBe(1);
    s.button("Verschieben …")?.click();
    expect(s.calls[1]).toEqual(["move", ["Sparkasse", "Telekom"]]);
  });

  it("offers no move where there is no vault to move to", () => {
    const s = setup({ onMove: undefined });
    expect(s.button("Verschieben …")).toBeUndefined();
    expect(s.button("Löschen …")).toBeDefined();
  });
});

// #325: a whole search result, or a run of rows, without a click on each
describe("choosing many entries at once", () => {
  const many = ["A", "B", "C", "D", "E"].map((title) =>
    entry(title, `Zeile ${title}`, title === "C" ? "read" : "edit"),
  );
  const press = (box: HTMLInputElement, init: KeyboardEventInit) => {
    box.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    box.click();
    flush();
  };
  const shiftClick = (target: Element | null | undefined) => {
    target?.dispatchEvent(
      new MouseEvent("click", { bubbles: true, cancelable: true, shiftKey: true }),
    );
    flush();
  };
  const checked = (s: ReturnType<typeof setup>) =>
    many.filter((e) => s.box(e.title).checked).map((e) => e.id);

  it("chooses every entry of the list that may be chosen, also the ones not drawn yet, and none again", () => {
    const s = setup({}, many, many.slice(0, 2));
    s.button("Alle 4 auswählen")?.click();
    flush();
    expect(s.root.querySelector('[role="status"]')?.textContent).toBe("4 ausgewählt");
    s.button("Löschen …")?.click();
    expect(s.calls).toEqual([["delete", ["Zeile A", "Zeile B", "Zeile D", "Zeile E"]]]);
    s.button("Auswahl aufheben")?.click();
    flush();
    expect(s.root.querySelector('[role="status"]')?.textContent).toBe("0 ausgewählt");
  });

  it("offers no „Alle“ for a single entry", () => {
    const s = setup({}, many.slice(0, 1));
    expect(s.root.textContent).not.toContain("Alle");
  });

  it("chooses the rows between two with Shift and a click", () => {
    const s = setup({}, many);
    s.pick("Zeile A");
    shiftClick(s.box("Zeile D"));
    expect(checked(s)).toEqual(["A", "B", "D"]);
    // The other way round, and back to not chosen, as the row that was clicked. A click beside the
    // box is in e2e/entry-long-list.spec.ts: happy-dom ticks the box before the click has reached the page
    shiftClick(s.box("Zeile B"));
    expect(checked(s)).toEqual(["A"]);
  });

  it("chooses them with Shift and the space bar too", () => {
    const s = setup({}, many);
    press(s.box("Zeile E"), { key: " " });
    press(s.box("Zeile B"), { key: " ", shiftKey: true });
    expect(checked(s)).toEqual(["B", "D", "E"]);
    // Shift with Tab is only the way back through the rows
    s.box("Zeile B").dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "Tab", shiftKey: true }),
    );
    s.pick("Zeile A");
    expect(checked(s)).toEqual(["A", "B", "D", "E"]);
    s.pick("Zeile E");
    expect(checked(s)).toEqual(["A", "B", "D"]);
  });

  it("chooses only the one row where Shift has no row to start from", () => {
    const s = setup({}, many);
    shiftClick(s.box("Zeile D"));
    expect(checked(s)).toEqual(["D"]);
  });
});
