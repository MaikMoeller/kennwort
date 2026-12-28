import { describe, expect, it, onTestFinished, vi } from "vitest";
import { entry, newest, setup, versions } from "./entry-versions-fixtures.tsx";

describe("„Frühere Stände …“ restoring a version", () => {
  it("restores an earlier version after a click, tells so and closes", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    // The newest version is the entry itself: nothing to restore
    expect(s.button("Diesen Stand wiederherstellen")).toBeUndefined();
    await s.click("Name unbekannt");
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
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("nicht erreichbar");
    expect(s.toasts.toasts()).toEqual([]);
  });

  it("says the state changed when the server holds another record under it now", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "changed" });
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("geändert");
    expect(document.querySelector("dialog")).not.toBeNull();
    // The list is read again, so the next try goes by what the server has now, and stays on screen
    expect(s.deps.history).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('ul[aria-label="Stände"] button')).toHaveLength(2);
  });
});

describe("„Frühere Stände …“ after a restore that did not go through", () => {
  it("takes the error away while the next try is written", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "unreachable" } as never);
    let finish: (done: { ok: true; value: string }) => void = () => {};
    s.deps.restoreVersion.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    await s.click("Diesen Stand wiederherstellen");
    expect(s.text()).toContain("Wird wiederhergestellt");
    expect(document.querySelector('[role="alert"]')).toBeNull();
    finish({ ok: true, value: "e1" });
    await s.settle();
  });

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
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    await s.click("Diesen Stand wiederherstellen");
    expect(s.deps.restoreVersion).toHaveBeenNthCalledWith(1, "v1", "e1", 1, "s1");
    expect(s.deps.restoreVersion).toHaveBeenNthCalledWith(2, "v1", "e1", 1, "s1-new");
  });

  it("gives the focus back to the restore button after a failure, and the alert says why", async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "changed" });
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.activeElement).toBe(s.button("Diesen Stand wiederherstellen"));
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("geändert");
    // One alert only: the focus is not on the text, so a screen reader hears it once
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
  });

  it('keeps the list and the note that explains it when the refresh after "changed" fails', async () => {
    const s = setup(undefined);
    s.deps.restoreVersion.mockResolvedValueOnce({ ok: false, error: "changed" });
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    s.deps.history.mockResolvedValueOnce({ ok: false, error: "unreachable" });
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelectorAll('ul[aria-label="Stände"] button')).toHaveLength(2);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("geändert");
    expect(s.text()).not.toContain("ließ sich nicht laden");
  });

  it("brings the restore button into view when an earlier version is chosen", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    onTestFinished(() => {
      delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });
    const s = setup(undefined);
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    const button = [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Diesen Stand wiederherstellen"),
    );
    expect(scrolled.mock.contexts.at(-1)).toBe(button);
    expect(scrolled).toHaveBeenLastCalledWith({ block: "nearest" });
  });

  it("tells the restore as a success, not as an error", async () => {
    const s = setup(undefined);
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    expect(s.toasts.toasts().map((toast) => toast.tone)).toEqual(["success"]);
  });
});

describe("„Frühere Stände …“ when a restore ends after the dialog was closed", () => {
  it("tells by a toast when the restore fails after the dialog was closed", async () => {
    const s = setup(undefined);
    let fail: (value: { ok: false; error: "unreachable" }) => void = () => {};
    s.deps.restoreVersion.mockReturnValueOnce(new Promise((resolve) => (fail = resolve)));
    s.open();
    await s.settle();
    await s.click("Name unbekannt");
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
    await s.click("Name unbekannt");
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
    await s.click("Name unbekannt");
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
    await s.click("Name unbekannt");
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
});

describe("„Frühere Stände …“ while a restore is under way", () => {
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
    await s.click("Name unbekannt");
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
    await s.click("Name unbekannt");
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
    await s.click("Name unbekannt");
    await s.click("Diesen Stand wiederherstellen");
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("nicht erreichbar");
    expect(s.button("Diesen Stand wiederherstellen")?.hasAttribute("disabled")).toBe(false);
    expect(document.querySelector("dialog")).not.toBeNull();
  });
});
