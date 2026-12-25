import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EntryList } from "./entry-list.tsx";

// #179: the empty list of an owner shows three first steps, and someone who accepted an invitation
// reads above the list who still has to confirm them
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const bank = shown({
  idText: "e1",
  vaultIdText: "v1",
  role: "edit",
  version: 1,
  content: { type: "login", title: "Bank", fields: [], tags: [], favorite: false, history: [] },
});

type Extra = Partial<Parameters<typeof EntryList>[0]>;
const listWith = (entries: ShownEntry[], extra: Extra = {}) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const go = vi.fn();
  const nav = { go, path: () => "/entries" } as never;
  dispose = render(
    () => (
      <EntryList
        nav={nav}
        filter={{ kind: "all" }}
        selected={undefined}
        toasts={createToasts()}
        entries={entries}
        {...extra}
      />
    ),
    root,
  );
  flush();
  return { root, go };
};
const steps = (root: HTMLElement) => root.querySelector("ol");

describe("the owner's first steps", () => {
  it("shows three steps instead of „Keine Einträge“: new entry, import, invite", () => {
    const onNew = vi.fn();
    const { root, go } = listWith([], { firstSteps: true, onNew });
    expect(
      root.querySelector(`#${steps(root)?.getAttribute("aria-labelledby")}`)?.textContent,
    ).toBe("Erste Schritte");
    const items = [...(steps(root)?.querySelectorAll("li") ?? [])];
    expect(items.map((li) => li.querySelector("a, button")?.textContent)).toEqual([
      expect.stringContaining("Ersten Eintrag anlegen"),
      expect.stringContaining("Aus einem anderen Passwortmanager importieren"),
      expect.stringContaining("Team einladen"),
    ]);
    expect(root.textContent).not.toContain("Keine Einträge");

    items[0]?.querySelector("button")?.click();
    expect(onNew).toHaveBeenCalledTimes(1);
    const links = items.slice(1).map((li) => li.querySelector("a"));
    expect(links.map((a) => a?.getAttribute("href"))).toEqual(["/import", "/members"]);
    links[0]?.click();
    links[1]?.click();
    expect(go.mock.calls).toEqual([["/import"], ["/members"]]);
  });

  it("is gone as soon as there is an entry, whatever the list then filters", () => {
    const { root } = listWith([bank], { firstSteps: true, filter: { kind: "favorites" } });
    expect(steps(root)).toBeNull();
    expect(root.textContent).toContain("Keine Einträge");
  });

  it("is not shown to anyone else: their empty list says „Keine Einträge“", () => {
    const { root } = listWith([]);
    expect(steps(root)).toBeNull();
    expect(root.textContent).toContain("Keine Einträge");
  });

  it("leaves out the new entry where the account cannot write one (offline)", () => {
    const { root } = listWith([], { firstSteps: true });
    expect(steps(root)?.querySelectorAll("li")).toHaveLength(2);
    expect(steps(root)?.querySelector("button")).toBeNull();
  });
});

describe("waiting for the confirmation", () => {
  const notice = (root: HTMLElement) =>
    [...root.querySelectorAll('[role="status"]')].find((el) =>
      el.textContent?.includes("bestätig"),
    );

  it("names who has to confirm, and says that entries have to wait", () => {
    const { root } = listWith([], { waiting: { name: "Anna" } });
    expect(notice(root)?.textContent).toBe(
      "Anna muss dich noch bestätigen. Danach hast du deinen persönlichen Tresor und siehst die Tresore, die man dir freigibt. Bis dahin kannst du keine Einträge anlegen.",
    );
  });

  it("speaks of whoever invited where it knows no name", () => {
    const { root } = listWith([], { waiting: { name: undefined } });
    expect(notice(root)?.textContent).toBe(
      "Wer dich eingeladen hat, muss dich noch bestätigen. Danach hast du deinen persönlichen Tresor und siehst die Tresore, die man dir freigibt. Bis dahin kannst du keine Einträge anlegen.",
    );
  });

  it("shows nothing to an account that is confirmed", () => {
    const { root } = listWith([bank]);
    expect(notice(root)).toBeUndefined();
  });
});
