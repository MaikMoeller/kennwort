import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { markToChange } from "../entries/to-change.ts";
import { createNavigation } from "../navigation.ts";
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
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(
      () => (
        <EntryList
          nav={createNavigation(window)}
          filter={{ kind: "all" }}
          selected={undefined}
          toasts={createToasts()}
          entries={entries}
        />
      ),
      root,
    );
    flush();
    const badges = [...root.querySelectorAll('[role="option"]')].map((option) => {
      const badge = [...option.querySelectorAll("span")].find((s) => s.textContent === "ändern");
      const tone = badge?.className.includes("bg-danger")
        ? "danger"
        : badge?.className.includes("text-warning")
          ? "warning"
          : "none";
      return [option.textContent?.slice(0, 1), tone];
    });
    expect(badges).toEqual([
      ["A", "warning"],
      ["B", "warning"],
      ["C", "danger"],
      ["D", "danger"],
      ["E", "none"],
    ]);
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
