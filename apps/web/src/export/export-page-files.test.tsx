import type { EntryContent } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LockTold } from "../files/lock-told.ts";
import type { Cut } from "../session/cut-short.ts";
import type { ExportFile } from "./export.ts";
import { inThread } from "./export-files.test-kit.ts";
import { ExportPage } from "./export-page.tsx";

// #195: the page „Exportieren“ with attached files, from the choice to those that are missing
const page = { dispose: () => {} };
afterEach(() => {
  page.dispose();
  document.body.innerHTML = "";
});

const MIB = 1024 * 1024;
const ID = "AAAAAAAAAAAAAAAAAAAAAA";
const KEY = "A".repeat(43);
const file = (name: string, size: number) =>
  ({
    id: `attachment:${name}`,
    name,
    value: JSON.stringify({ version: 1, id: ID, key: KEY, digest: KEY, type: "", size }),
    kind: "secret",
  }) as const;
const entry = (fields: EntryContent["fields"]): EntryContent => ({
  type: "login",
  title: "Router Lager", // i18n-ignore: sample data
  fields,
  tags: [],
  favorite: false,
  history: [],
});

/** A lock after 5 minutes; `cut` is what it cut short before */
const lockWith = (cut?: Cut): LockTold => ({
  minutes: () => 5,
  cut: (kind) => (cut?.kind === kind ? cut : undefined),
  clear: () => {},
  locked: () => false,
  keep: () => {},
});
const show = (files: EntryContent["fields"], answer: typeof fetch, lock = lockWith()) => {
  setLocale("de", { reload: false });
  const saved: ExportFile[] = [];
  const deps = {
    allowed: () => true,
    vaults: () => [{ idText: ID, name: "Büro", entries: [entry(files)], ids: [ID] }],
    audit: async () => true,
    watchLock: () => () => false,
    save: (one: ExportFile) => saved.push(one),
    files: {
      connection: () => ({ fetch: answer, baseUrl: "", token: "t" }),
      work: inThread,
      wait: async () => {},
      lock,
    },
    now: () => Date.UTC(2026, 10, 22, 12),
    newId: () => ID,
  };
  const root = document.createElement("div");
  document.body.append(root);
  page.dispose = render(() => <ExportPage deps={deps} />, root);
  flush();
  return { root, saved };
};
const input = (root: ParentNode, name: string) => {
  const found = root.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!found) throw new Error(`no ${name}`);
  return found;
};
const choose = (root: ParentNode, format: string) => {
  root.querySelector<HTMLInputElement>(`input[value="${format}"]`)?.click();
  flush();
};
const start = (root: ParentNode) => {
  input(root, "passphrase").value = "Pumpe Kessel Rohr";
  input(root, "passphrase-repeat").value = "Pumpe Kessel Rohr";
  root.querySelector("form")?.requestSubmit();
  flush();
};
const shows = (root: ParentNode, text: string) =>
  vi.waitFor(
    () => {
      flush();
      expect(root.textContent).toContain(text);
    },
    { timeout: 15_000 },
  );
const gone = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
const silent = ((_input, init) =>
  new Promise((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  })) as typeof fetch;

const LOCKS = "Nach 5 Minuten ohne Eingabe sperrt sich Kennwort; der Export bricht dann ab.";

describe("ExportPage with attached files", () => {
  it("says before the start that the automatic lock ends it, with files only", () => {
    const { root } = show([file("Plan.pdf", 3)], gone);
    expect(root.textContent).toContain(LOCKS);
    input(root, "with-files").click();
    flush();
    expect(root.textContent).not.toContain(LOCKS);
    page.dispose();
    expect(show([], gone).root.textContent).not.toContain(LOCKS);
  });

  it("says after unlocking that the lock ended the export and there is no file", () => {
    const text =
      "Kennwort hat sich gesperrt und den Export abgebrochen. Es ist keine Datei entstanden.";
    expect(show([], gone).root.textContent).not.toContain(text);
    page.dispose();
    const { root } = show([], gone, lockWith({ kind: "export", finished: 0, total: 1 }));
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(text);
  });

  it("takes them along unless told otherwise, and says how large they are together", () => {
    const { root } = show([file("Plan.pdf", 3 * MIB), file("Vertrag.pdf", MIB / 2)], gone);
    expect(input(root, "with-files").checked).toBe(true);
    expect(root.textContent).toContain("2 angehängte Dateien mitnehmen (3,5 MiB)");
    expect(root.textContent).not.toContain("kommen nicht mit");
    input(root, "with-files").click();
    flush();
    expect(root.textContent).toContain("2 angehängte Dateien kommen nicht mit.");
    // CSV takes none, and offers none
    choose(root, "csv");
    expect(root.querySelector('input[name="with-files"]')).toBeNull();
    expect(root.textContent).toContain("2 angehängte Dateien kommen nicht mit.");
  });

  it("names the files that are missing from the export, and why", async () => {
    const { root, saved } = show([file("Plan.pdf", 3), file("Vertrag.pdf", 3)], gone);
    start(root);
    await shows(root, "Export fertig");
    const missing = root.querySelector('[role="alert"]');
    expect(missing?.textContent).toContain("2 Dateien fehlen im Export:");
    expect(missing?.textContent).toContain("Der Server hat diese Datei nicht.");
    expect([...(missing?.querySelectorAll("li") ?? [])].map((li) => li.textContent)).toEqual([
      "Plan.pdf (Router Lager)",
      "Vertrag.pdf (Router Lager)",
    ]);
    expect(saved.map((one) => one.name)).toEqual(["kennwort-export-2026-11-22.kennwort"]);
  }, 30_000);

  it("shows the file on its way, and ends without an export when cancelled", async () => {
    const { root, saved } = show([file("Plan.pdf", 3)], silent);
    start(root);
    await shows(root, "Datei 1 von 1: Plan.pdf");
    expect(root.textContent).toContain("Lass diese Seite offen");
    expect(root.textContent).toContain(LOCKS);
    const leaving = new Event("beforeunload", { cancelable: true });
    dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    root.querySelector<HTMLButtonElement>("button")?.click();
    await shows(root, "Export abgebrochen. Es ist keine Datei entstanden.");
    expect(saved).toEqual([]);
    const free = new Event("beforeunload", { cancelable: true });
    dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  }, 30_000);

  it("ends the export when the page goes away, as it does when the app locks", async () => {
    const seen: AbortSignal[] = [];
    const { root, saved } = show([file("Plan.pdf", 3)], ((from, init) => {
      if (init?.signal) seen.push(init.signal);
      return silent(from, init);
    }) as typeof fetch);
    start(root);
    await shows(root, "Datei 1 von 1");
    await vi.waitFor(() => expect(seen).toHaveLength(1));
    page.dispose();
    expect(seen[0]?.aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saved).toEqual([]);
  }, 30_000);
});

describe("ExportPage with more files than fit", () => {
  it("refuses more than an export takes before anything is logged or loaded", async () => {
    const many = Array.from({ length: 41 }, (_, n) => file(`Film ${n}`, 25 * MIB));
    const { root, saved } = show(many, gone);
    expect(root.querySelector('[role="note"]')?.textContent).toContain("Mehr als 1 GiB");
    start(root);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain("Mehr als 1 GiB");
    expect(saved).toEqual([]);
  });

  it("offers them for KeePass too, up to 48 MiB, and says what to do about more", () => {
    const { root, saved } = show([file("Plan.pdf", 24 * MIB), file("Bild.png", 24 * MIB)], gone);
    choose(root, "kdbx");
    expect(input(root, "with-files").checked).toBe(true);
    expect(root.textContent).toContain("2 angehängte Dateien mitnehmen (48 MiB)");
    expect(root.textContent).not.toContain(".kennwort statt .json");
    expect(root.querySelector('[role="note"]')).toBeNull();
    page.dispose();
    const more = show(
      [24, 24, 1].map((size, n) => file(`Film ${n}`, size * MIB)),
      gone,
    ).root;
    choose(more, "kdbx");
    expect(more.querySelector('[role="note"]')?.textContent).toContain("Mehr als 48 MiB");
    start(more);
    expect(more.querySelector('[role="alert"]')?.textContent).toContain("Mehr als 48 MiB");
    expect(saved).toEqual([]);
    choose(more, "kennwort-json");
    expect(more.querySelector('[role="note"]')).toBeNull();
  });
});
