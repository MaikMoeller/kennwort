// Issue 194: „Frühere Stände …“ lists the versions with the server's time and the person and shows one with
// its secrets covered
import { flush } from "solid-js";
import { describe, expect, it, onTestFinished } from "vitest";
import type { HistoryDeps } from "./entry-versions.tsx";
import { DAY, newest, resetDom, setup, versions } from "./entry-versions-fixtures.tsx";

describe("„Frühere Stände …“", () => {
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
    expect(rows[1]?.textContent).toContain("Name unbekannt");
    expect(rows[1]?.textContent).not.toContain("aktuell");
    expect(s.text()).toContain("nicht signiert");
    expect(s.text()).toContain("Frühere Stände von „Sparkasse“");
  });

  it("names each version by the server's time as the person's own clock shows it", async () => {
    // A zone far from UTC and from the one of the machine: a time shown in UTC would differ
    // Deleting TZ again would not bring the machine's zone back: set the zone it had
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    process.env.TZ = "Pacific/Auckland";
    onTestFinished(() => {
      process.env.TZ = zone;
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

  it("says the version looked at once more where the card changes", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    const live = document.querySelector('[aria-live="polite"]');
    const first = live?.textContent;
    await s.click("Name unbekannt");
    expect(live?.textContent).toContain("Inhalt des Stands vom");
    expect(live?.textContent).not.toBe(first);
  });

  it("covers secret fields until they are revealed", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    expect(s.text()).not.toContain("Rohr-Ventil-2026!");
    expect(s.text()).not.toContain("Neu-2027!");
    // The seed of a one-time code is a secret like a password
    expect(s.text()).not.toContain("JBSWY3DPEHPK3PXP");
    expect(s.text()).toContain("jonas");
    await s.click("Passwort aufdecken");
    expect(s.text()).toContain("Rohr-Ventil-2026!");
  });
});

describe("„Frühere Stände …“ covering and revealing", () => {
  it("covers a revealed secret again when another version is looked at", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    await s.click("Passwort aufdecken");
    expect(s.text()).toContain("Rohr-Ventil-2026!");
    await s.click("aktuell");
    expect(s.text()).not.toContain("Rohr-Ventil-2026!");
    expect(s.text()).not.toContain("Neu-2027!");
    await s.click("Name unbekannt");
    expect(s.text()).not.toContain("Rohr-Ventil-2026!");
  });

  it("offers a reader the versions but no restore, and says why", async () => {
    const s = setup(undefined, "read");
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    expect(s.text()).toContain("darfst du nur lesen");
    expect(s.text()).not.toContain("Wähle einen älteren Stand");
    expect(s.text()).toContain("Passwort aufdecken");
    expect(s.button("Diesen Stand wiederherstellen")).toBeUndefined();
    expect(s.text()).not.toContain("Nichts wird überschrieben");
    expect(s.deps.restoreVersion).not.toHaveBeenCalled();
  });
});

describe("„Frühere Stände …“ who may restore, and what the list says", () => {
  it("tells an editor that waits for the key change what it is, and not that they may only read", async () => {
    const s = setup(undefined, "rotation");
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    expect(s.text()).toContain("Schlüsselwechsel");
    expect(s.text()).not.toContain("darfst du nur lesen");
    expect(s.button("Diesen Stand wiederherstellen")).toBeUndefined();
  });

  it("tells an editor how to restore while the newest version is the one looked at", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    expect(s.text()).toContain("Wähle einen älteren Stand");
    await s.click("Name unbekannt");
    expect(s.text()).not.toContain("Wähle einen älteren Stand");
  });

  it("says nothing about a time the server gave when there is no version to show it for", async () => {
    const s = setup({ ok: true, value: { versions: [], withoutKey: 0 } });
    s.open();
    await s.settle();
    expect(s.text()).not.toContain("Zeit nennt der Server");
  });

  it("says nothing about the server's time either when no version has one", async () => {
    const s = setup({
      ok: true,
      value: { versions: versions.map((v) => ({ ...v, storedAt: undefined })), withoutKey: 0 },
    });
    s.open();
    await s.settle();
    expect(s.text()).toContain("Zeit unbekannt");
    expect(s.text()).not.toContain("Zeit nennt der Server");
  });
});

describe("„Frühere Stände …“ where something is missing", () => {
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
    resetDom();
    const failed = setup({ ok: false, error: "unreachable" });
    failed.open();
    await failed.settle();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      "ließ sich nicht laden",
    );
  });
});

describe("„Frühere Stände …“ trying again", () => {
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
    // For a screen reader the note now says that the list is there; the eye has the list itself
    expect(status?.textContent).toBe("Verlauf geladen.");
    expect(status?.className).toContain("sr-only");
  });

  it("puts the focus on the note that there is nothing to show, when a retry finds an empty list", async () => {
    const s = setup({ ok: false, error: "unreachable" });
    s.open();
    await s.settle();
    s.deps.history.mockResolvedValueOnce({ ok: true, value: { versions: [], withoutKey: 0 } });
    await s.click("Noch einmal versuchen");
    expect(document.activeElement?.textContent).toContain("Kein Stand dieses Eintrags");
  });

  it("puts the focus back on the retry button when the retry fails again", async () => {
    const s = setup({ ok: false, error: "unreachable" });
    s.open();
    await s.settle();
    await s.click("Noch einmal versuchen");
    // The note that said it was loading is empty again: the button is there to press once more
    expect(document.activeElement).toBe(s.button("Noch einmal versuchen"));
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
