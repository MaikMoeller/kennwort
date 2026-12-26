import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { type EntryContent, EXPIRES_FIELD } from "@kennwort/core";
import { createToasts, setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createHistory, type HistoryDeps } from "./entry-versions.tsx";

// Issue 194: „Verlauf …“ lists the versions with the server's time and the person, shows one with
// its secrets covered, and restores an earlier one for whoever may write

let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const content = (password: string): EntryContent => ({
  type: "login",
  title: "Sparkasse",
  fields: [
    { id: "username", name: "Benutzername", value: "jonas", kind: "text" },
    { id: "password", name: "Passwort", value: password, kind: "secret" },
    { id: "totp", name: "Einmalcode", value: "JBSWY3DPEHPK3PXP", kind: "totp" },
    { id: "empty", name: "Leeres Feld", value: "", kind: "text" },
    { id: "note", name: "Notiz", value: "Zeile eins\nZeile zwei", kind: "note" },
    { id: EXPIRES_FIELD, name: "Läuft ab", value: "2027-03-01", kind: "text" },
  ],
  tags: [],
  favorite: false,
  history: [],
});
const entry = (role: "edit" | "read" = "edit"): ShownEntry =>
  shown({ idText: "e1", vaultIdText: "v1", role, version: 2, content: content("Neu-2027!") });
const anna = new Uint8Array(16).fill(1);
const stranger = new Uint8Array(16).fill(2);
const DAY = Date.UTC(2027, 0, 15, 10, 30);
const versions = [
  {
    version: 2,
    epoch: 0,
    author: anna,
    seal: "s2",
    storedAt: DAY,
    content: content("Neu-2027!"),
  },
  {
    version: 1,
    epoch: 0,
    author: stranger,
    seal: "s1",
    storedAt: DAY - 86_400_000,
    content: content("Rohr-Ventil-2026!"),
  },
];

const newest = versions[0] as (typeof versions)[number];

const setup = (listed: Awaited<ReturnType<HistoryDeps["history"]>> | undefined, role?: "read") => {
  setLocale("de", { reload: false });
  const deps = {
    history: vi.fn(async () => listed ?? { ok: true as const, value: { versions, withoutKey: 0 } }),
    restoreVersion: vi.fn(
      async (
        _vault: string,
        id: string,
        _version: number,
        _seal: string,
      ): ReturnType<HistoryDeps["restoreVersion"]> => ({ ok: true, value: id }),
    ),
    personName: (id: Uint8Array) => (id === anna ? "Anna Weber" : null),
  } satisfies HistoryDeps;
  const toasts = createToasts();
  const history = createHistory(deps, toasts);
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => history.dialog(), root);
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
  };
  const button = (name: string) =>
    [...document.querySelectorAll("button")].find((b) =>
      (b.getAttribute("aria-label") ?? b.textContent?.trim())?.includes(name),
    );
  const click = async (name: string) => {
    const found = button(name);
    expect(found, name).toBeDefined();
    found?.click();
    await settle();
  };
  const text = () => document.querySelector("dialog")?.textContent ?? "";
  return {
    deps,
    history,
    toasts,
    settle,
    click,
    button,
    text,
    open: () => history.start(entry(role)),
  };
};

describe("„Verlauf …“", () => {
  it("lists every version with its time and the person, newest first and marked as current", async () => {
    const s = setup(undefined);
    s.open();
    flush();
    expect(s.text()).toContain("Verlauf wird geladen");
    await s.settle();
    expect(s.deps.history).toHaveBeenCalledWith("v1", "e1");
    const rows = [...document.querySelectorAll('ul[aria-label="Stände"] button')];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Anna Weber");
    expect(rows[0]?.textContent).toContain("aktuell");
    expect(rows[1]?.textContent).toContain("Jemand aus der Firma");
    expect(rows[1]?.textContent).not.toContain("aktuell");
    expect(s.text()).toContain("nicht signiert");
  });

  it("names each version by the server's time as the person's own clock shows it", async () => {
    // A zone far from UTC and from the one of the machine: a time shown in UTC would differ
    const zone = process.env.TZ;
    process.env.TZ = "Pacific/Auckland";
    onTestFinished(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });
    const s = setup(undefined);
    s.open();
    await s.settle();
    const day = (at: number) =>
      new Intl.DateTimeFormat("de", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Pacific/Auckland",
      }).format(at);
    const rows = [...document.querySelectorAll('ul[aria-label="Stände"] button')];
    expect(rows[0]?.textContent).toContain(day(DAY));
    expect(rows[1]?.textContent).toContain(day(DAY - 86_400_000));
    expect(rows[1]?.textContent).not.toContain(day(DAY));
    expect(document.querySelector("fieldset legend")?.textContent).toBe(
      `Inhalt des Stands vom ${day(DAY)}`,
    );
  });

  it("shows the fields as the entry does: no empty one, the day of an expiry, a note whole", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    expect(s.text()).not.toContain("Leeres Feld");
    expect(s.text()).toContain("Läuft ab");
    expect(s.text()).not.toContain("2027-03-01");
    expect(s.text()).toContain("01.03.2027");
    const note = [...document.querySelectorAll("fieldset span")].find((el) =>
      el.textContent?.includes("Zeile eins"),
    );
    expect(note?.className).toContain("whitespace-pre-wrap");
  });

  it("covers secret fields until they are revealed", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    expect(s.text()).not.toContain("Rohr-Ventil-2026!");
    expect(s.text()).not.toContain("Neu-2027!");
    // The seed of a one-time code is a secret like a password
    expect(s.text()).not.toContain("JBSWY3DPEHPK3PXP");
    expect(s.text()).toContain("jonas");
    await s.click("Passwort aufdecken");
    expect(s.text()).toContain("Rohr-Ventil-2026!");
  });

  it("offers a reader the versions but no restore, and says why", async () => {
    const s = setup(undefined, "read");
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    expect(s.text()).toContain("nur lesen");
    expect(s.text()).toContain("Passwort aufdecken");
    expect(s.button("Diesen Stand wiederherstellen")).toBeUndefined();
    expect(s.text()).not.toContain("Nichts wird überschrieben");
    expect(s.deps.restoreVersion).not.toHaveBeenCalled();
  });
});

describe("„Verlauf …“ restoring a version", () => {
  it("restores an earlier version after a click, tells so and closes", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    // The newest version is the entry itself: nothing to restore
    expect(s.button("Diesen Stand wiederherstellen")).toBeUndefined();
    await s.click("Jemand aus der Firma");
    expect(s.text()).toContain("Nichts wird überschrieben");
    await s.click("Diesen Stand wiederherstellen");
    expect(s.deps.restoreVersion).toHaveBeenCalledWith("v1", "e1", 1, "s1");
    expect(document.querySelector("dialog")).toBeNull();
    expect(s.toasts.toasts().map((t) => t.text)).toEqual([
      expect.stringContaining("wiederhergestellt"),
    ]);
  });

  it("stays open and says why when the restore did not work", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "unreachable" } as never);
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("nicht erreichbar");
    expect(s.toasts.toasts()).toEqual([]);
  });

  it("says the state changed when the server holds another record under it now", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "changed" });
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("geändert");
    expect(document.querySelector("dialog")).not.toBeNull();
    // The list is read again, so the next try goes by what the server has now, and stays on screen
    expect(s.deps.history).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('ul[aria-label="Stände"] button')).toHaveLength(2);
  });
});

describe("„Verlauf …“ after a restore that did not go through", () => {
  it('goes by the record the server holds now when it is tried again after "changed"', async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "changed" });
    s.open();
    await s.settle();
    const [, old] = versions;
    s.deps.history.mockResolvedValueOnce({
      ok: true as const,
      value: {
        versions: [newest, { ...(old as NonNullable<typeof old>), seal: "s1-new" }],
        withoutKey: 0,
      },
    });
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    await s.click("Diesen Stand wiederherstellen");
    expect(s.deps.restoreVersion).toHaveBeenNthCalledWith(1, "v1", "e1", 1, "s1");
    expect(s.deps.restoreVersion).toHaveBeenNthCalledWith(2, "v1", "e1", 1, "s1-new");
  });

  it("moves the focus to the error, where the button that had it is off or built anew", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "changed" });
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    const box = document.activeElement;
    expect(box?.getAttribute("tabindex")).toBe("-1");
    expect(box?.textContent).toContain("geändert");
  });

  it("tells by a toast when the restore fails after the dialog was closed", async () => {
    const s = setup(undefined);
    let fail: (value: { ok: false; error: "unreachable" }) => void = () => {};
    s.deps.restoreVersion.mockReturnValueOnce(new Promise((resolve) => (fail = resolve)));
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    await s.click("Schließen");
    expect(document.querySelector("dialog")).toBeNull();
    fail({ ok: false, error: "unreachable" });
    await s.settle();
    expect(s.toasts.toasts()).toEqual([
      expect.objectContaining({
        tone: "danger",
        text: expect.stringContaining("nicht erreichbar"),
      }),
    ]);
  });

  it("clears the error of one version when another is looked at", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "unreachable" });
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    await s.click("Anna Weber");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("tells a restore that found the server changed, after the dialog was closed, in its own words", async () => {
    const s = setup(undefined);
    let answer: (value: { ok: false; error: "changed" }) => void = () => {};
    s.deps.restoreVersion.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    await s.click("Schließen");
    answer({ ok: false, error: "changed" });
    await s.settle();
    const said = s.toasts.toasts().map((toast) => toast.text);
    // The list was not loaded anew, so the text of the open dialog would be wrong here
    expect(said).toEqual([expect.stringContaining("nicht wiederhergestellt")]);
    expect(said[0]).not.toContain("neu geladen");
  });

  it("does not close the dialog of another entry when a restore ends after its own was closed", async () => {
    const s = setup(undefined);
    let finish: (value: { ok: true; value: string }) => void = () => {};
    s.deps.restoreVersion.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    await s.click("Schließen");
    s.history.start(entry());
    await s.settle();
    expect(document.querySelector("dialog")).not.toBeNull();
    finish({ ok: true, value: "e1" });
    await s.settle();
    expect(document.querySelector("dialog")).not.toBeNull();
    expect(s.toasts.toasts().map((toast) => toast.text)).toEqual([
      expect.stringContaining("wiederhergestellt"),
    ]);
  });

  it("does not say a time when the server gave none", async () => {
    const [, old] = versions;
    const s = setup({
      ok: true,
      value: {
        versions: [newest, { ...(old as NonNullable<typeof old>), storedAt: undefined }],
        withoutKey: 0,
      },
    });
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    const said = s.toasts.toasts().map((toast) => toast.text);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("wiederhergestellt");
    expect(said[0]).not.toContain("unbekannt");
  });

  it("names the restore under way and keeps the button off until it is done", async () => {
    const s = setup(undefined);
    let finish: (value: { ok: true; value: string }) => void = () => {};
    s.deps.restoreVersion.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    expect(s.button("Wird wiederhergestellt")?.hasAttribute("disabled")).toBe(true);
    // Another row cannot be chosen meanwhile: the button names the state that is being written
    const rows = [...document.querySelectorAll('ul[aria-label="Stände"] button')];
    expect(rows.every((row) => row.hasAttribute("disabled"))).toBe(true);
    finish({ ok: true, value: "e1" });
    await s.settle();
    expect(document.querySelector("dialog")).toBeNull();
  });

  it("frees the button and says why when the restore call itself fails", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockRejectedValueOnce(new Error("network"));
    s.open();
    await s.settle();
    await s.click("Jemand aus der Firma");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("nicht erreichbar");
    expect(s.button("Diesen Stand wiederherstellen")?.hasAttribute("disabled")).toBe(false);
    expect(document.querySelector("dialog")).not.toBeNull();
  });
});

describe("„Verlauf …“ where something is missing", () => {
  it("shows the list of the newest ask when two are under way", async () => {
    const s = setup({ ok: false, error: "unreachable" });
    s.open();
    await s.settle();
    const [, old] = versions;
    let late: (value: Awaited<ReturnType<HistoryDeps["history"]>>) => void = () => {};
    s.deps.history
      .mockReturnValueOnce(new Promise((resolve) => (late = resolve)))
      .mockResolvedValueOnce({
        ok: true,
        value: { versions: [newest, old as never], withoutKey: 0 },
      });
    // Two clicks before the screen is built anew: two asks, the second answered first
    const retry = s.button("Noch einmal versuchen");
    retry?.click();
    retry?.click();
    await s.settle();
    late({ ok: true, value: { versions: [newest], withoutKey: 0 } });
    await s.settle();
    expect(document.querySelectorAll('ul[aria-label="Stände"] button')).toHaveLength(2);
  });

  it("says it in the singular for one version it cannot open", async () => {
    const s = setup({ ok: true, value: { versions: [newest], withoutKey: 1 } });
    s.open();
    await s.settle();
    expect(s.text()).toContain("Ein älterer Stand");
    expect(s.text()).not.toContain("1 ältere");
  });

  it("says how many versions this device cannot open for want of an old key", async () => {
    const s = setup({ ok: true, value: { versions: [newest], withoutKey: 2 } });
    s.open();
    await s.settle();
    expect(s.text()).toContain("2 ältere Stände");
    expect(s.text()).toContain("Schlüssel");
  });

  it("says so when no version could be checked, and when the server did not answer", async () => {
    const none = setup({ ok: true, value: { versions: [], withoutKey: 0 } });
    none.open();
    await none.settle();
    expect(none.text()).toContain("Kein Stand dieses Eintrags ließ sich prüfen");
    dispose();
    document.body.innerHTML = "";
    const failed = setup({ ok: false, error: "unreachable" });
    failed.open();
    await failed.settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "ließ sich nicht laden",
    );
  });

  it("tries again after a failure, and the loading note is announced from one place", async () => {
    const s = setup({ ok: false, error: "unreachable" });
    s.open();
    flush();
    const status = document.querySelector('[role="status"]');
    expect(status?.textContent).toContain("Verlauf wird geladen");
    await s.settle();
    // The same element now says nothing: a screen reader hears what it gets, not a new element
    expect(document.querySelector('[role="status"]')).toBe(status);
    expect(status?.textContent).toBe("");
    let answer: (value: Awaited<ReturnType<HistoryDeps["history"]>>) => void = () => {};
    s.deps.history.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    await s.click("Noch einmal versuchen");
    // The button is gone: the focus moves to the note that says it loads, not to nowhere
    expect(document.activeElement).toBe(status);
    expect(s.deps.history).toHaveBeenCalledTimes(2);
    answer({ ok: true, value: { versions: [newest], withoutKey: 0 } });
    await s.settle();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(s.text()).toContain("Anna Weber");
    // The note is empty again and cannot keep the focus: it goes to the version looked at
    expect(document.activeElement).toBe(
      document.querySelector('ul[aria-label="Stände"] [aria-pressed="true"]'),
    );
  });

  it("puts the focus on the note that there is nothing to show, when a retry finds an empty list", async () => {
    const s = setup({ ok: false, error: "unreachable" });
    s.open();
    await s.settle();
    s.deps.history.mockResolvedValueOnce({ ok: true, value: { versions: [], withoutKey: 0 } });
    await s.click("Noch einmal versuchen");
    expect(document.activeElement?.textContent).toContain("Kein Stand dieses Eintrags");
  });

  it("shows a version whose time the server did not give without one", async () => {
    const s = setup({
      ok: true,
      value: { versions: [{ ...newest, storedAt: undefined }], withoutKey: 0 },
    });
    s.open();
    await s.settle();
    expect(s.text()).toContain("Zeit unbekannt");
  });
});
