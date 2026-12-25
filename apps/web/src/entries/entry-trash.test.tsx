import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import type { Route } from "../routes.ts";
import { createTrash, type TrashDeps, type TrashedEntry, trashOf } from "./entry-trash.tsx";

// Issue 176: „Löschen …“ asks first and moves the entry to the trash of its vault; the trash
// restores an entry or, after a second question, deletes it for good

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const bank: ShownEntry = shown({
  idText: "e1",
  vaultIdText: "v1",
  role: "edit",
  version: 1,
  content: {
    type: "login",
    title: "Sparkasse",
    fields: [],
    tags: [],
    favorite: false,
    history: [],
  },
});
// 2027-01-01 00:00 UTC; thirty days later is the 31st
const T = Date.UTC(2027, 0, 1, 12) / 1000;
const inTrash: TrashedEntry[] = [
  { id: "e1", title: "Sparkasse", vault: "v1", trashedAt: T },
  { id: "e2", title: "Telekom", vault: "v2", trashedAt: T },
];

const setup = (route: Route = { page: "entries", filter: { kind: "all" }, entry: "e1" }) => {
  setLocale("de", { reload: false });
  const [trashed, setTrashed] = createSignal(inTrash);
  const ok = async (_vault: string, id: string) => ({ ok: true as const, value: id });
  const deps = {
    trashed,
    trashEntry: vi.fn(ok),
    trashEntries: vi.fn(async (_vault: string, ids: string[]) => ({
      ok: true as const,
      value: { done: ids, left: [] as string[] },
    })),
    restoreEntry: vi.fn(ok),
    restoreEntries: vi.fn(async (_vault: string, ids: string[]) => ({
      ok: true as const,
      value: { done: ids, left: [] as string[] },
    })),
    purgeEntry: vi.fn(ok),
    vaultName: (id: string) => (id === "v1" ? "Büro" : "Buchhaltung"),
  } satisfies TrashDeps;
  const went: string[] = [];
  const nav = {
    route: () => route,
    go: (path: string) => went.push(path),
  } as unknown as Navigation;
  const root = document.createElement("div");
  document.body.append(root);
  const toasts = createToasts();
  const trash = createTrash(deps, nav, toasts);
  dispose = render(() => trash.dialogs(), root);
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find(
      (b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name,
    );
  const click = async (name: string) => {
    const found = button(name);
    expect(found, name).toBeDefined();
    found?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
  };
  const dialogs = () => [...document.querySelectorAll("dialog")].map((d) => d.textContent ?? "");
  /** What the messages say, and „Rückgängig“ of the last one */
  const told = () => toasts.toasts().map((toast) => toast.text);
  const undo = async () => {
    toasts.toasts().at(-1)?.action?.run();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
  };
  return { deps, trash, went, click, button, dialogs, setTrashed, toasts, told, undo };
};

describe("„Löschen …“", () => {
  it("asks first, names the vault and the days, then moves the entry to the trash and leaves it", async () => {
    const s = setup();
    expect(s.dialogs()).toEqual([]);
    s.trash.startDelete(bank);
    flush();
    expect(s.dialogs()[0]).toContain("„Sparkasse“ löschen?");
    expect(s.dialogs()[0]).toContain("Papierkorb des Tresors Büro");
    expect(s.dialogs()[0]).toContain("30 Tage");
    expect(s.deps.trashEntry).not.toHaveBeenCalled();
    await s.click("Löschen");
    expect(s.deps.trashEntry).toHaveBeenCalledWith("v1", "e1");
    expect(s.dialogs()).toEqual([]);
    expect(s.went).toEqual(["/entries"]);
  });

  it("does nothing on „Abbrechen“", async () => {
    const s = setup();
    s.trash.startDelete(bank);
    flush();
    await s.click("Abbrechen");
    expect(s.deps.trashEntry).not.toHaveBeenCalled();
    expect(s.dialogs()).toEqual([]);
    expect(s.went).toEqual([]);
  });

  it("stays open and says why when the entry was not moved", async () => {
    const s = setup();
    s.deps.trashEntry.mockResolvedValueOnce({ ok: false, error: "unreachable" } as never);
    s.trash.startDelete(bank);
    flush();
    await s.click("Löschen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Der Server ist nicht erreichbar",
    );
    expect(s.went).toEqual([]);
    await s.click("Löschen");
    expect(s.dialogs()).toEqual([]);
  });
});

describe("several entries chosen in the list", () => {
  it("asks once and moves each vault's entries to its trash in one step", async () => {
    const s = setup({ page: "entries", filter: { kind: "all" } });
    const telekom = { ...bank, id: "e2", title: "Telekom" };
    const datev = { ...bank, id: "e3", title: "DATEV", vault: "v2" };
    s.trash.startDeleteMany([bank, datev, telekom]);
    flush();
    expect(s.dialogs()[0]).toContain("3 Einträge löschen?");
    expect(s.dialogs()[0]).toContain("30 Tage");
    await s.click("Löschen");
    expect(s.deps.trashEntries.mock.calls).toEqual([
      ["v1", ["e1", "e2"]],
      ["v2", ["e3"]],
    ]);
    expect(s.dialogs()).toEqual([]);
    expect(s.went).toEqual([]);
  });

  it("says why when a vault did not take them", async () => {
    const s = setup();
    s.deps.trashEntries.mockResolvedValueOnce({ ok: false, error: "read-only" } as never);
    s.trash.startDeleteMany([bank, { ...bank, id: "e2" }]);
    flush();
    await s.click("Löschen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("nur lesen");
  });

  it("says how many are in the trash when not all of them went, and leaves the entry on screen", async () => {
    const s = setup();
    const telekom = { ...bank, id: "e2", title: "Telekom" };
    const datev = { ...bank, id: "e3", title: "DATEV", vault: "v2" };
    s.deps.trashEntries.mockResolvedValueOnce({ ok: true, value: { done: ["e2"], left: ["e1"] } });
    s.deps.trashEntries.mockResolvedValueOnce({ ok: false, error: "unreachable" } as never);
    s.trash.startDeleteMany([bank, datev, telekom]);
    flush();
    await s.click("Löschen");
    const alert = document.querySelector('[role="alert"]')?.textContent ?? "";
    expect(alert).toContain("Nur 1 von 3 Einträgen sind im Papierkorb");
    expect(alert).not.toContain("Nichts wurde geändert");
    await s.click("Abbrechen");
    // „Sparkasse“ is on screen and still in its list
    expect(s.went).toEqual([]);
  });

  it("leaves the entry on screen once it is in the trash", async () => {
    const s = setup();
    s.trash.startDeleteMany([bank, { ...bank, id: "e2", title: "Telekom" }]);
    flush();
    await s.click("Löschen");
    expect(s.went).toEqual(["/entries"]);
  });

  it("asks about a single chosen entry by its name", () => {
    const s = setup();
    s.trash.startDeleteMany([bank]);
    flush();
    expect(s.dialogs()[0]).toContain("„Sparkasse“ löschen?");
  });
});

// #326
describe("the message after deleting", () => {
  const telekom = { ...bank, id: "e2", title: "Telekom" };
  const datev = { ...bank, id: "e3", title: "DATEV", vault: "v2" };

  it("names the entry, and „Rückgängig“ restores just this one", async () => {
    const s = setup();
    s.trash.startDelete(bank);
    flush();
    expect(s.told()).toEqual([]);
    await s.click("Löschen");
    expect(s.told()).toEqual(["„Sparkasse“ liegt im Papierkorb."]);
    expect(s.toasts.toasts()[0]?.action?.label).toBe("Rückgängig");
    await s.undo();
    expect(s.deps.restoreEntries.mock.calls).toEqual([["v1", ["e1"]]]);
    expect(s.told().at(-1)).toBe("„Sparkasse“ ist wiederhergestellt.");
    expect(s.toasts.toasts().at(-1)?.action).toBeUndefined();
  });

  it("counts several, and „Rückgängig“ restores them in the vault of each", async () => {
    const s = setup();
    s.trash.startDeleteMany([bank, datev, telekom]);
    flush();
    await s.click("Löschen");
    expect(s.told()).toEqual(["3 Einträge liegen im Papierkorb."]);
    await s.undo();
    expect(s.deps.restoreEntries.mock.calls).toEqual([
      ["v1", ["e1", "e2"]],
      ["v2", ["e3"]],
    ]);
    expect(s.told().at(-1)).toBe("3 Einträge sind wiederhergestellt.");
  });

  it("is about what went to the trash when not all did, and there is none when nothing did", async () => {
    const s = setup();
    s.deps.trashEntries.mockResolvedValueOnce({ ok: true, value: { done: ["e2"], left: ["e1"] } });
    s.trash.startDeleteMany([bank, telekom]);
    flush();
    await s.click("Löschen");
    await s.click("Abbrechen");
    expect(s.told()).toEqual(["„Telekom“ liegt im Papierkorb."]);
    await s.undo();
    expect(s.deps.restoreEntries.mock.calls).toEqual([["v1", ["e2"]]]);

    const none = setup();
    none.deps.trashEntry.mockResolvedValueOnce({ ok: false, error: "read-only" } as never);
    none.trash.startDelete(bank);
    flush();
    await none.click("Löschen");
    await none.click("Abbrechen");
    expect(none.told()).toEqual([]);
  });

  it("says why when nothing came back, and how many did when not all did", async () => {
    const s = setup();
    s.deps.restoreEntries.mockResolvedValueOnce({ ok: false, error: "read-only" } as never);
    s.trash.startDelete(bank);
    flush();
    await s.click("Löschen");
    await s.undo();
    expect(s.toasts.toasts().at(-1)).toMatchObject({
      text: "In diesem Tresor darfst du nur lesen.",
      tone: "danger",
    });

    s.deps.restoreEntries.mockResolvedValueOnce({ ok: false, error: "storage" } as never);
    s.trash.startDelete(bank);
    flush();
    await s.click("Löschen");
    await s.undo();
    expect(s.toasts.toasts().at(-1)?.text).toContain("Speicher eurer Firma");

    s.deps.restoreEntries.mockResolvedValueOnce({ ok: false, error: "unreachable" } as never);
    s.trash.startDeleteMany([bank, datev]);
    flush();
    await s.click("Löschen");
    await s.undo();
    expect(s.toasts.toasts().at(-1)).toMatchObject({
      text: "Nur 1 von 2 Einträgen sind wiederhergestellt. Die übrigen liegen noch im Papierkorb oder sind schon endgültig gelöscht.",
      tone: "danger",
    });
  });
});

describe("the trash", () => {
  it("is a vault's own under the vault, every vault's under „Alle Einträge“, and nowhere else", () => {
    expect(trashOf(inTrash, { kind: "vault", id: "v2" }).map((e) => e.title)).toEqual(["Telekom"]);
    expect(trashOf(inTrash, { kind: "all" }).length).toBe(2);
    for (const kind of ["favorites", "to-change", "shared"] as const)
      expect(trashOf(inTrash, { kind })).toEqual([]);
    const s = setup();
    expect(s.trash.count({ kind: "vault", id: "v1" })).toBe(1);
  });

  it("lists what was deleted with its vault and the day it goes for good, and restores it", async () => {
    const s = setup();
    s.trash.open({ kind: "all" });
    flush();
    const text = s.dialogs()[0] ?? "";
    expect(text).toContain("Tresor Büro · bis 31.01.2027");
    expect(text).toContain("Telekom");
    await s.click("Telekom wiederherstellen");
    expect(s.deps.restoreEntry).toHaveBeenCalledWith("v2", "e2");
    s.setTrashed(inTrash.slice(0, 1));
    flush();
    expect(s.dialogs()[0]).not.toContain("Telekom");
    s.setTrashed([]);
    flush();
    expect(s.dialogs()[0]).toContain("Der Papierkorb ist leer.");
  });

  it("deletes for good only after a second question", async () => {
    const s = setup();
    s.trash.open({ kind: "vault", id: "v1" });
    flush();
    await s.click("Sparkasse endgültig löschen …");
    expect(s.deps.purgeEntry).not.toHaveBeenCalled();
    expect(s.dialogs().some((d) => d.includes("„Sparkasse“ endgültig löschen?"))).toBe(true);
    expect(s.dialogs().join()).toContain("lässt sich nicht wiederherstellen");
    await s.click("Endgültig löschen");
    expect(s.deps.purgeEntry).toHaveBeenCalledWith("v1", "e1");
    expect(s.dialogs().some((d) => d.includes("endgültig löschen?"))).toBe(false);
  });

  it("says why an entry was not restored", async () => {
    const s = setup();
    s.deps.restoreEntry.mockResolvedValueOnce({ ok: false, error: "not-saved" } as never);
    s.trash.open({ kind: "all" });
    flush();
    await s.click("Sparkasse wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "inzwischen geändert oder gelöscht",
    );
  });
});
