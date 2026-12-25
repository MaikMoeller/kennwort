import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { Moved } from "@kennwort/client/entries/entry-move.ts";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import { MoveDialog } from "../parts/parts.ts";
import type { Route } from "../routes.ts";
import { type MoveDeps, moveAll, targetsFor } from "./entry-move.tsx";
import { createMove } from "./move-wiring.tsx";

// Issue 176: „Verschieben …“ asks for a vault this account may write in and moves the entries there

// The dialog has a file of its own, which the open app loads once it is idle
beforeAll(async () => void (await MoveDialog.preload()));
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const entry = (id: string, vault: string, title: string): ShownEntry =>
  shown({
    idText: id,
    vaultIdText: vault,
    role: "edit",
    version: 1,
    content: { type: "login", title, fields: [], tags: [], favorite: false, history: [] },
  });
const bank = entry("e1", "v1", "Sparkasse");
const telekom = entry("e2", "v1", "Telekom");
const datev = entry("e3", "v2", "DATEV");
const vaults = [
  { idText: "v1", name: "Büro" },
  { idText: "v2", name: "Buchhaltung" },
  { idText: "v3", name: "Kunden-Zugänge" },
];

const setup = (route: Route = { page: "entries", filter: { kind: "all" }, entry: "e1" }) => {
  setLocale("de", { reload: false });
  const moveEntries = vi.fn(async (_from: string, ids: string[], _to: string) => ({
    ok: true as const,
    value: {
      moved: ids.map((id) => ({ from: id, to: `${id}-neu` })),
      notMoved: [] as string[],
      notDeleted: [] as string[],
      gone: [] as string[],
    },
  }));
  const deps = { targets: () => vaults, moveEntries } satisfies MoveDeps;
  const went: string[] = [];
  const nav = {
    route: () => route,
    go: (path: string) => went.push(path),
  } as unknown as Navigation;
  const root = document.createElement("div");
  document.body.append(root);
  const toasts = createToasts();
  const move = createMove(deps, nav, toasts);
  dispose = render(() => move.dialog(), root);
  const click = async (name: string) => {
    const found = [...document.querySelectorAll("button")].find(
      (b) => b.textContent?.trim() === name,
    );
    expect(found, name).toBeDefined();
    found?.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
  };
  const options = () => [...document.querySelectorAll("option")].map((o) => o.textContent);
  const dialog = () => document.querySelector("dialog")?.textContent ?? "";
  const told = () => toasts.toasts().map((toast) => toast.text);
  return { deps, move, went, click, options, dialog, told };
};

describe("where entries can move to", () => {
  it("is every vault to write in but the one all of them are in", () => {
    expect(targetsFor([bank, telekom], () => vaults).map((v) => v.name)).toEqual([
      "Buchhaltung",
      "Kunden-Zugänge",
    ]);
    expect(targetsFor([bank, datev], () => vaults).length).toBe(3);
    expect(targetsFor([bank], () => vaults.slice(0, 1))).toEqual([]);
  });

  it("moves each vault's entries in one step and leaves what is in the target already", async () => {
    const s = setup();
    const done = await moveAll(s.deps, [bank, datev, telekom], "v2");
    expect(s.deps.moveEntries.mock.calls).toEqual([["v1", ["e1", "e2"], "v2"]]);
    expect(done).toMatchObject({ moved: [{ from: "e1" }, { from: "e2" }], notMoved: [] });
    expect(done.error).toBeUndefined();
  });

  it("adds up what was gone in each vault", async () => {
    const s = setup();
    const none = { moved: [], notMoved: [], notDeleted: [] };
    s.deps.moveEntries
      .mockResolvedValueOnce({ ok: true, value: { ...none, gone: ["e1"] } })
      .mockResolvedValueOnce({ ok: true, value: { ...none, gone: ["e3"] } });
    expect(await moveAll(s.deps, [bank, telekom, datev], "v3")).toEqual({
      ...none,
      gone: ["e1", "e3"],
    });
  });

  it("goes on with the next vault when one fails, and keeps what moved before", async () => {
    const s = setup();
    s.deps.moveEntries.mockResolvedValueOnce({ ok: false, error: "read-only" } as never);
    expect(await moveAll(s.deps, [bank, datev, telekom], "v3")).toEqual({
      moved: [{ from: "e3", to: "e3-neu" }],
      notMoved: ["e1", "e2"],
      notDeleted: [],
      gone: [],
      error: "read-only",
    });
    expect(s.deps.moveEntries).toHaveBeenCalledTimes(2);
  });

  it("moves nothing more from another vault once the person ended it", async () => {
    const s = setup();
    const stop = new AbortController();
    s.deps.moveEntries.mockImplementationOnce((async (_from, ids) => {
      stop.abort();
      return {
        ok: true,
        value: { moved: [], notMoved: ids, notDeleted: [], gone: [] },
      };
    }) satisfies MoveDeps["moveEntries"] as never);
    const watch = { signal: stop.signal, onFile: () => {} };
    const done = await moveAll(s.deps, [bank, datev], "v3", watch);
    expect(s.deps.moveEntries).toHaveBeenCalledTimes(1);
    expect(done.notMoved).toEqual(["e1", "e3"]);
  });
});

describe("„Verschieben …“", () => {
  it("names the entry, says what a move means, offers the other vaults and follows the entry", async () => {
    const s = setup();
    s.move.start([bank]);
    flush();
    expect(s.dialog()).toContain("„Sparkasse“ verschieben");
    expect(s.dialog()).toContain("im alten Tresor endgültig gelöscht");
    expect(s.options()).toEqual(["Buchhaltung", "Kunden-Zugänge"]);
    const select = document.querySelector("select") as HTMLSelectElement;
    select.value = "v3";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    flush();
    document.querySelector("form")?.requestSubmit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
    expect(s.deps.moveEntries).toHaveBeenCalledWith("v1", ["e1"], "v3", expect.anything());
    expect(document.querySelector("dialog")).toBeNull();
    expect(s.went).toEqual(["/vaults/v3/e1-neu"]);
    expect(s.told()).toEqual(["„Sparkasse“ ist jetzt im Tresor Kunden-Zugänge."]);
  });

  it("moves several entries to the first vault offered and stays where it is", async () => {
    const s = setup({ page: "entries", filter: { kind: "vault", id: "v1" } });
    s.move.start([bank, telekom]);
    flush();
    expect(s.dialog()).toContain("2 Einträge verschieben");
    await s.click("Verschieben");
    expect(s.deps.moveEntries).toHaveBeenCalledWith("v1", ["e1", "e2"], "v2", expect.anything());
    expect(s.went).toEqual([]);
    expect(s.told()).toEqual(["2 Einträge sind jetzt im Tresor Buchhaltung."]);
  });

  it("stays open and says why when nothing moved, and does nothing on „Abbrechen“", async () => {
    const s = setup();
    s.deps.moveEntries.mockResolvedValueOnce({ ok: false, error: "rotation-due" } as never);
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Schlüsselwechsel");
    await s.click("Abbrechen");
    expect(document.querySelector("dialog")).toBeNull();
    expect(s.went).toEqual([]);
    expect(s.told()).toEqual([]);
  });

  it("says so when the old vault still holds what was moved, then follows the entry", async () => {
    const s = setup();
    s.deps.moveEntries.mockResolvedValueOnce({
      ok: true,
      value: {
        moved: [{ from: "e1", to: "neu" }],
        notMoved: [],
        notDeleted: ["e1"],
        gone: [],
      },
    });
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    const status = document.querySelector('[role="status"]')?.textContent ?? "";
    expect(status).toContain("im alten Tresor nicht gelöscht: „Sparkasse“");
    expect(status).toContain("in beiden Tresoren");
    await s.click("Schließen");
    expect(s.went).toEqual(["/vaults/v2/neu"]);
  });

  it("names what did not move when some did", async () => {
    const s = setup();
    s.deps.moveEntries.mockResolvedValueOnce({
      ok: true,
      value: {
        moved: [{ from: "e1", to: "neu" }],
        notMoved: ["e2"],
        notDeleted: [],
        gone: [],
      },
    });
    s.move.start([bank, telekom]);
    flush();
    await s.click("Verschieben");
    const status = document.querySelector('[role="status"]')?.textContent ?? "";
    expect(status).toContain("Nicht verschoben: „Telekom“");
    expect(status).not.toContain("Sparkasse");
    await s.click("Schließen");
    expect(s.went).toEqual(["/vaults/v2/neu"]);
  });

  it("stays open when the target took none, and does not claim nothing changed when it did not answer", async () => {
    const s = setup();
    s.deps.moveEntries.mockResolvedValueOnce({
      ok: true,
      value: { moved: [], notMoved: ["e1"], notDeleted: [], gone: [] },
    });
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "Versuch es noch einmal",
    );
    s.deps.moveEntries.mockResolvedValueOnce({ ok: false, error: "unreachable" } as never);
    await s.click("Verschieben");
    const alert = document.querySelector('[role="alert"]')?.textContent ?? "";
    expect(alert).toContain("Im alten Tresor wurde nichts gelöscht");
    expect(alert).not.toContain("Nichts wurde geändert");
    expect(document.querySelector("dialog")).not.toBeNull();
  });
});

describe("what was gone in the old vault already", () => {
  it("says so, names the copy that stays in the target and follows it", async () => {
    const s = setup();
    const moved = [
      { from: "e1", to: "neu" },
      { from: "e2", to: "neu2" },
    ];
    s.deps.moveEntries.mockResolvedValueOnce({
      ok: true,
      value: { moved, notMoved: [], notDeleted: [], gone: ["e1"] },
    });
    s.move.start([bank, telekom]);
    flush();
    await s.click("Verschieben");
    const lines = [...document.querySelectorAll('[role="status"] p')].map((p) => p.textContent);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("im alten Tresor nicht mehr da: „Sparkasse“");
    expect(lines[0]).toContain("Die Kopie im Ziel-Tresor bleibt");
    await s.click("Schließen");
    expect(s.went).toEqual(["/vaults/v2/neu"]);
  });
});

describe("what may be the last of an entry (#195)", () => {
  const none = { moved: [], notMoved: [], notDeleted: [], gone: [] };
  /** Sparkasse may be in no vault any more; `tries` says what each further try gives */
  const holding = async (tries: Moved[]) => {
    const s = setup();
    const again = vi.fn(async () => tries.shift() ?? none);
    const held = { ...none, notMoved: ["e1"], filesLeft: [{ id: "e1", error: "last", again }] };
    for (const one of tries) if (one.filesLeft?.[0]) one.filesLeft[0].again = again;
    s.deps.moveEntries.mockResolvedValueOnce({ ok: true, value: held } as never);
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    const lines = () =>
      [...document.querySelectorAll('[role="status"] p')].map((p) => p.textContent);
    return { ...s, again, lines };
  };

  it("stays until another try has it in the target, then says what came along", async () => {
    const arrived = {
      ...none,
      moved: [{ from: "e1", to: "neu" }],
      gone: ["e1"],
      withoutFiles: ["e1"],
    };
    const failed: Moved = { ...none, notMoved: ["e1"], filesLeft: [{ id: "e1", error: "last" }] };
    const s = await holding([failed, arrived]);
    expect(s.lines()).toHaveLength(1);
    expect(s.lines()[0]).toContain("Vielleicht nirgends mehr gespeichert: „Sparkasse“");
    await s.click("Noch einmal versuchen");
    expect(s.lines()[0]).toContain("Vielleicht nirgends mehr gespeichert: „Sparkasse“");
    await s.click("Noch einmal versuchen");
    expect(s.again).toHaveBeenCalledTimes(2);
    expect(s.lines()).toHaveLength(2);
    expect(s.lines()[0]).toContain("im alten Tresor nicht mehr da: „Sparkasse“");
    expect(s.lines()[1]).toContain("Ohne alle ihre Dateien verschoben: „Sparkasse“");
    await s.click("Schließen");
    expect(s.went).toEqual(["/vaults/v2/neu"]);
  });

  it("goes only by its button, not by Esc", async () => {
    const s = await holding([]);
    document.querySelector("dialog")?.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
    expect(document.querySelector("dialog")?.open).toBe(true);
    expect(s.lines()[0]).toContain("Vielleicht nirgends mehr");
    await s.click("Trotzdem schließen");
    expect(document.querySelector("dialog")).toBeNull();
    expect(s.again).not.toHaveBeenCalled();
  });
});

describe("moving entries with files (#195)", () => {
  /** A move that waits on its first file until the test, or the person, ends it */
  const carrying = () => {
    const s = setup();
    const { promise, resolve } =
      Promise.withResolvers<Awaited<ReturnType<MoveDeps["moveEntries"]>>>();
    s.deps.moveEntries.mockImplementationOnce(((_from, ids, _to, watch) => {
      watch?.onFile("Netzplan.pdf");
      const filesLeft = [{ id: ids[0] ?? "", error: "stopped" as const }];
      const value = { moved: [], notMoved: ids, notDeleted: [], gone: [], filesLeft };
      watch?.signal.addEventListener("abort", () => resolve({ ok: true, value }));
      return promise;
    }) satisfies MoveDeps["moveEntries"] as never);
    return s;
  };

  it("names the file on its way, and ends it on „Abbrechen“", async () => {
    const s = carrying();
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    expect(document.querySelector('[role="status"]')?.textContent).toContain("„Netzplan.pdf“");
    await s.click("Abbrechen");
    expect(document.querySelector("dialog")).toBeNull();
    expect(s.went).toEqual([]);
  });

  it("ends it when the dialog goes away, and leaves one opened since alone", async () => {
    const s = carrying();
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    s.move.start([telekom]);
    flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
    expect(s.dialog()).toContain("„Telekom“ verschieben");
  });

  it("stays through Esc until it can name the copy that is left in the target", async () => {
    const s = setup();
    const ended = Promise.withResolvers<void>();
    s.deps.moveEntries.mockImplementationOnce((async (_from, ids, _to, watch) => {
      watch?.onFile("Netzplan.pdf");
      await ended.promise;
      const copy = { id: "halb", in: "trash" as const };
      const filesLeft = [{ id: ids[0] ?? "", error: "stopped" as const, copy }];
      return {
        ok: true,
        value: { moved: [], notMoved: ids, notDeleted: [], gone: [], filesLeft },
      };
    }) satisfies MoveDeps["moveEntries"] as never);
    s.move.start([bank]);
    flush();
    await s.click("Verschieben");
    // Esc closes a dialog before the app hears of it
    document.querySelector("dialog")?.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
    expect(document.querySelector("dialog")?.open).toBe(true);
    expect(document.querySelector('[role="status"]')?.textContent).toContain("Wird abgebrochen");
    ended.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
    const status = document.querySelector('[role="status"]')?.textContent;
    expect(status).toContain("in den Papierkorb von „Buchhaltung“");
    expect(status).toContain("Kopie von „Sparkasse“");
    await s.click("Schließen");
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("says for each entry why it stayed", async () => {
    const s = setup();
    s.deps.moveEntries.mockResolvedValueOnce({
      ok: true,
      value: {
        moved: [],
        notMoved: ["e1", "e2"],
        notDeleted: [],
        gone: [],
        filesLeft: [
          { id: "e1", error: "unreadable" },
          { id: "e2", error: "no-room" },
        ],
      },
    } as never);
    s.move.start([bank, telekom]);
    flush();
    await s.click("Verschieben");
    const lines = [...document.querySelectorAll('[role="status"] p')].map((p) => p.textContent);
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain("nicht öffnen lässt: „Sparkasse“");
    expect(lines[1]).toContain("kein Platz für die Dateien ist: „Telekom“");
  });
});

describe("the target of a move", () => {
  it("never takes another target by itself when the one shown goes away (#274)", async () => {
    const s = setup();
    const [targets, setTargets] = createSignal(vaults);
    const move = createMove(
      { ...s.deps, targets },
      { route: () => ({}) } as unknown as Navigation,
      createToasts(),
    );
    const root = document.createElement("div");
    document.body.append(root);
    const end = render(() => move.dialog(), root);
    move.start([bank]);
    flush();
    expect(document.querySelector("select")?.value).toBe("v2");
    setTargets(vaults.filter((v) => v.idText !== "v2"));
    flush();
    expect(s.dialog()).toContain("nicht mehr schreiben");
    await s.click("Verschieben");
    expect(s.deps.moveEntries).not.toHaveBeenCalled();
    end();
  });
});
