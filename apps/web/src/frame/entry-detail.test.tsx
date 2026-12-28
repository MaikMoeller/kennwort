import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { EntryDetail } from "./entry-detail.tsx";

// K-305 part 6b (P-10): "Teilen" works for who may edit the entry's vault, never for a reader or
// on an entry someone shared with this account, which says who shared it instead of its vault
// happy-dom has no Popover API; Playwright checks the real one. „Teilen“ and „Einmal-Link“ sit in
// the ⋯ menu, which hides itself when an item is chosen
HTMLElement.prototype.showPopover ??= function (this: HTMLElement) {
  this.dataset.open = "";
};
HTMLElement.prototype.hidePopover ??= function (this: HTMLElement) {
  delete this.dataset.open;
};

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const entry = (role: "read" | "edit") =>
  shown({
    idText: "e1",
    vaultIdText: "v1",
    role,
    version: 1,
    content: { type: "login", title: "Bank", fields: [], tags: [], favorite: false, history: [] },
  });

const shownIn = (
  found: ShownEntry,
  onShare: (e: ShownEntry) => void,
  onDelete?: (e: ShownEntry) => void,
  onMove?: (e: ShownEntry) => void,
  onHistory?: (e: ShownEntry) => void,
) => {
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  const nav = { go: () => {}, path: () => "/" } as never;
  dispose = render(
    () => (
      <EntryDetail
        nav={nav}
        filter={{ kind: "all" }}
        selected="e1"
        toasts={createToasts()}
        entries={[found]}
        vaultName={() => "Büro"}
        onShare={onShare}
        onDelete={onDelete}
        onMove={onMove}
        onHistory={onHistory}
      />
    ),
    root,
  );
  flush();
  const button = [...root.querySelectorAll("button")].find((b) =>
    b.textContent?.includes("Teilen"),
  );
  return { root, button };
};

/** Opens the ⋯ menu as a person does, before choosing an item in it */
const openMore = () => {
  const more = document.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
  expect(more).not.toBeNull();
  more?.click();
  document.getElementById(more?.getAttribute("popovertarget") ?? "")?.showPopover();
};

describe("entry detail: sharing", () => {
  it("opens sharing for an entry of a vault this account may edit", () => {
    const asked: string[] = [];
    const { button } = shownIn(entry("edit"), (e) => asked.push(e.id));
    expect(button?.disabled).toBe(false);
    openMore();
    button?.click();
    expect(asked).toEqual(["e1"]);
  });

  it("offers no sharing to a reader of the vault", () => {
    expect(shownIn(entry("read"), () => {}).button?.disabled).toBe(true);
  });

  it("shows who shared an entry with this account, without its vault or sharing", () => {
    const { root, button } = shownIn({ ...entry("edit"), sharedBy: "Jonas" }, () => {});
    expect(root.textContent).toContain("Geteilt von Jonas");
    expect(root.textContent).not.toContain("Büro");
    expect(button?.disabled).toBe(true);
  });
});

// Issue 176: „Löschen …“ is in the ⋯ menu of an entry this account may change, and of no other
describe("entry detail: deleting", () => {
  const deleteItem = () =>
    [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Löschen"));

  it("asks to delete an entry of a vault this account may edit", () => {
    const asked: string[] = [];
    shownIn(
      entry("edit"),
      () => {},
      (e) => asked.push(e.id),
    );
    openMore();
    expect(deleteItem()?.textContent).toContain("Löschen …");
    deleteItem()?.click();
    expect(asked).toEqual(["e1"]);
  });

  it("shows no „Löschen“ to a reader, on a shared entry, or while a key change is due", () => {
    shownIn(
      entry("read"),
      () => {},
      () => {},
    );
    expect(deleteItem()).toBeUndefined();
    dispose();
    shownIn(
      { ...entry("edit"), sharedBy: "Jonas" },
      () => {},
      () => {},
    );
    expect(deleteItem()).toBeUndefined();
    dispose();
    shownIn(
      { ...entry("edit"), editable: false },
      () => {},
      () => {},
    );
    expect(deleteItem()).toBeUndefined();
  });

  it("shows no „Löschen“ where the app cannot delete (offline, the demo)", () => {
    shownIn(entry("edit"), () => {});
    expect(deleteItem()).toBeUndefined();
  });
});

describe("entry detail: moving", () => {
  const moveItem = () =>
    [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Verschieben"));
  const nothing = () => {};

  it("asks where to move an entry of a vault this account may edit", () => {
    const asked: string[] = [];
    shownIn(entry("edit"), nothing, nothing, (e) => asked.push(e.id));
    openMore();
    moveItem()?.click();
    expect(asked).toEqual(["e1"]);
  });

  it("shows no „Verschieben“ to a reader, on a shared entry, or without a vault to move to", () => {
    shownIn(entry("read"), nothing, nothing, nothing);
    expect(moveItem()).toBeUndefined();
    dispose();
    shownIn({ ...entry("edit"), sharedBy: "Jonas" }, nothing, nothing, nothing);
    expect(moveItem()).toBeUndefined();
    dispose();
    shownIn(entry("edit"), nothing, nothing);
    expect(moveItem()).toBeUndefined();
  });
});

// Issue 194: „Frühere Stände …“ is in the ⋯ menu of every entry of a vault, for a reader too; an entry
// shared with this account has no vault history to show
describe("entry detail: the history", () => {
  const historyItem = () =>
    [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Frühere Stände …"),
    );
  const nothing = () => {};

  it("opens the history of an entry, for a reader as well as for someone who may edit", () => {
    for (const role of ["edit", "read"] as const) {
      const asked: string[] = [];
      shownIn(entry(role), nothing, undefined, undefined, (e) => asked.push(e.id));
      openMore();
      historyItem()?.click();
      expect(asked).toEqual(["e1"]);
      dispose();
      document.body.innerHTML = "";
    }
  });

  it("shows none on a shared entry or where the app has no history (offline, the demo)", () => {
    shownIn({ ...entry("edit"), sharedBy: "Jonas" }, nothing, undefined, undefined, nothing);
    expect(historyItem()).toBeUndefined();
    dispose();
    shownIn(entry("edit"), nothing);
    expect(historyItem()).toBeUndefined();
  });
});

describe("entry detail: the head", () => {
  it("shows the login's letter, as the list does, beside its title (#271)", () => {
    const { root } = shownIn(entry("edit"), () => {});
    expect(root.querySelector('span[aria-hidden="true"]')?.textContent).toBe("B");
    expect(root.querySelector("h1")?.textContent).toBe("Bank");
  });
});
