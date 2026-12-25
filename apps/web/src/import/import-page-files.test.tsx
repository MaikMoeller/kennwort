import { readFileSync } from "node:fs";
import { IMPORT_FORMATS, type ImportFormat } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush } from "solid-js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildZip } from "../../../../packages/core/src/import/test/zip.ts";
import {
  connectionOf,
  exportOffice,
  inBooks,
  inThread,
  KEY,
} from "../export/export-files.test-kit.ts";
import { attach, filesIn } from "../files/attached-move.test-kit.ts";
import { type Office, office } from "../files/files.test-kit.ts";
import type { Navigation } from "../navigation.ts";
import { chooseFormat } from "./choose-format.test-kit.ts";
import { ImportPage } from "./import-page.tsx";

// #195: the page „Importieren“ with Kennwort's export that brings files
const page = { dispose: () => {} };
afterEach(() => {
  page.dispose();
  document.body.innerHTML = "";
});
const keepass = readFileSync("packages/core/src/import/fixtures/keepassxc.kdbx");
const world = {} as { bytes: Uint8Array };
beforeAll(async () => {
  const o = await office();
  await attach(o, "Vertrag.txt");
  await attach(o, "Portliste.txt");
  world.bytes = new Uint8Array(await ((await exportOffice(o)).file as Blob).arrayBuffer());
}, 30_000);

const shows = (root: ParentNode, text: string) =>
  vi.waitFor(
    () => {
      flush();
      expect(root.textContent).toContain(text);
    },
    { timeout: 15_000 },
  );
const press = (root: ParentNode, name: string) => {
  const found = [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === name);
  if (!found) throw new Error(`no button ${name}`);
  found.click();
  flush();
};

const LOCKS = "Nach 5 Minuten ohne Eingabe sperrt sich Kennwort; der Import bricht dann ab.";
/** The lock cut an import short before */
const lock = {
  minutes: () => 5,
  cut: (kind: string) =>
    kind === "import" ? ({ kind, finished: 4, total: 9 } as const) : undefined,
  clear: () => {},
  locked: () => false,
  keep: () => {},
};
/** The page after a lock cut an import short, with this format chosen */
const chosen = (o: Office, format: string) => {
  setLocale("de", { reload: false });
  const deps = {
    vaults: () => [{ idText: o.books, name: "Buchhaltung" }],
    existing: () => [],
    settled: () => true as const,
    save: () => o.store.saveImport,
    files: {
      connection: () => connectionOf(o),
      addFile: o.store.addFile,
      work: inThread,
      wait: async () => {},
      lock,
    },
  };
  const nav = { go: vi.fn(), route: () => ({ page: "import" }) } as unknown as Navigation;
  const root = document.createElement("div");
  document.body.append(root);
  page.dispose = render(() => <ImportPage nav={nav} deps={deps} />, root);
  flush();
  expect(root.querySelector('[role="alert"]')?.textContent).toContain(
    "Kennwort hat sich während des Imports gesperrt und ihn abgebrochen. Fertig: 4 von 9.",
  );
  chooseFormat(root, format);
  return root;
};
/** Puts the file into the form; opened with a password where the format has one */
const pick = (root: ParentNode, file: File, password?: string) => {
  const picker = root.querySelector<HTMLInputElement>('input[type="file"]');
  const field = root.querySelector<HTMLInputElement>('input[name="password"]');
  if (!picker) throw new Error("no form");
  Object.defineProperty(picker, "files", { value: [file], configurable: true });
  if (field && password) {
    field.value = password;
    root.querySelector("form")?.requestSubmit();
  } else picker.dispatchEvent(new Event("change", { bubbles: true }));
  flush();
};
/** The page with Kennwort's export chosen and its passphrase sent */
const opened = async (o: Office, bytes: Uint8Array) => {
  const root = chosen(o, "Kennwort-Export");
  pick(root, new File([bytes as BlobPart], "kennwort-export.kennwort"), KEY);
  return root;
};

describe("ImportPage with files", () => {
  it("says how many files come along, brings them, and names the one that was changed", async () => {
    const o = await office();
    const bytes = world.bytes.slice();
    bytes[bytes.length - 50] = (bytes.at(-50) as number) ^ 1;
    const root = await opened(o, bytes);
    await shows(root, "2 angehängte Dateien kommen mit (1 KiB).");
    expect(root.textContent).toContain(LOCKS);
    press(root, "1 Eintrag importieren");
    expect(root.textContent).toContain(LOCKS);
    expect(root.textContent).toContain("Abbrechen");
    await shows(root, "Import fertig");
    const alert = root.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain("Eine Datei fehlt jetzt in ihrem Eintrag:");
    expect(alert?.textContent).toContain("Sie ist beschädigt oder verändert.");
    expect(alert?.querySelector("li")?.textContent).toBe("Portliste.txt (Router Lager)");
    expect(await inBooks(o)).toHaveLength(1);
  }, 30_000);

  it("refuses an export that was cut on its way", async () => {
    const root = await opened(await office(), world.bytes.slice(0, -1));
    await shows(root, "Die Datei ist beschädigt oder wurde verändert.");
  }, 30_000);
});

describe("ImportPage with another manager's files", () => {
  it("brings the files of a Bitwarden ZIP, and names those that stay out", async () => {
    const o = await office();
    const items = ["Router", "Bank", "Bank"].map((name) => ({ type: 1, name }));
    const { bytes } = buildZip([
      { name: "data.json", data: JSON.stringify({ items }) },
      { name: "attachments/Router/Port\u0007liste.txt", data: "8080" },
      { name: "attachments/Router/geheim.txt", data: "x", flags: 1 },
      { name: "attachments/Bank\u202E/Voll\u0007macht.txt", data: "wessen?" },
    ]);
    const root = chosen(o, "Bitwarden (ZIP)");
    const file = new File([bytes as BlobPart], "bitwarden_export.zip");
    const whole = vi.spyOn(file, "arrayBuffer");
    pick(root, file);
    await shows(root, "2 angehängte Dateien kommen mit (1 KiB).");
    const unplaced = "Eine Datei gehört zu keinem Eintrag eindeutig:";
    expect(root.textContent).toContain(unplaced);
    expect(root.textContent).toContain("Vollmacht.txt (Bank)");
    press(root, "2 Einträge importieren");
    await shows(root, "Import fertig");
    expect(root.textContent).toContain(
      "Diese Datei ist im Export beschädigt oder lässt sich nicht auspacken.",
    );
    expect(root.textContent).toContain("geheim.txt (Router)");
    expect(root.textContent).toContain(unplaced);
    expect(root.textContent).not.toMatch(/[\p{Cc}\p{Cf}]/u);
    expect(whole).not.toHaveBeenCalled();
    const all = await inBooks(o);
    const router = all.find(({ content }) => content.title === "Router");
    expect(all).toHaveLength(2);
    // No control character in a name anyone sees
    expect(router && (await filesIn(o, router))).toEqual([["Portliste.txt", "8080"]]);
  }, 30_000);

  // Review of #195: a parser that threw left the page at „Datei wird gelesen …“
  it("says that a file cannot be opened when its reader breaks down", async () => {
    const breaks = () => {
      throw new RangeError("Maximum call stack size exceeded");
    };
    const formatOf = (id: string) => IMPORT_FORMATS.find((f) => f.id === id) as ImportFormat;
    vi.spyOn(formatOf("keepass-xml"), "parse").mockImplementation(breaks);
    vi.spyOn(formatOf("keepass-kdbx"), "unlock").mockImplementation(breaks);
    const o = await office();
    for (const [format, password] of [
      ["KeePass (XML)", undefined],
      ["KeePass / KeePassXC (KDBX)", "Weber-Haustechnik-2026"],
    ] as const) {
      const root = chosen(o, format);
      pick(root, new File(["x"], "weber"), password);
      await shows(root, "Die Datei ließ sich nicht öffnen.");
      expect(root.textContent).not.toContain("Datei wird gelesen");
      page.dispose();
    }
    vi.restoreAllMocks();
  }, 30_000);

  it("overwrites a KeePass database when the page is left, before it is open or after", async () => {
    const o = await office();
    /** The largest array overwritten since: of all here only the open database has 4,000 bytes */
    const wiped = vi.spyOn(Uint8Array.prototype, "fill");
    const largest = () =>
      Math.max(0, ...wiped.mock.contexts.map((bytes) => (bytes as Uint8Array).length));
    const database = () => new File([keepass as BlobPart], "weber.kdbx");
    const open = chosen(o, "KeePass / KeePassXC (KDBX)");
    pick(open, database(), "Weber-Haustechnik-2026");
    await shows(open, "1 angehängte Datei kommt mit (1 KiB).");
    wiped.mockClear();
    page.dispose();
    const after = largest();
    const early = chosen(o, "KeePass / KeePassXC (KDBX)");
    pick(early, database(), "Weber-Haustechnik-2026");
    page.dispose();
    wiped.mockClear();
    await vi.waitFor(() => expect(wiped.mock.calls.length).toBeGreaterThan(0));
    await vi.waitFor(() => expect(largest()).toBe(after), { timeout: 15_000 });
    wiped.mockRestore();
    expect(after).toBeGreaterThan(4_000);
  }, 60_000);

  it("brings the files of a KeePass database, and overwrites it when the import is through", async () => {
    const o = await office();
    const root = chosen(o, "KeePass / KeePassXC (KDBX)");
    const wiped = vi.spyOn(Uint8Array.prototype, "fill");
    pick(root, new File([keepass as BlobPart], "weber.kdbx"), "Weber-Haustechnik-2026");
    await shows(root, "1 angehängte Datei kommt mit (1 KiB).");
    wiped.mockClear();
    press(root, "4 Einträge importieren");
    await shows(root, "Import fertig");
    // Of all that is overwritten here only the open database is as large
    const largest = Math.max(...wiped.mock.contexts.map((bytes) => (bytes as Uint8Array).length));
    wiped.mockRestore();
    expect(largest).toBeGreaterThan(4_000);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    const all = await inBooks(o);
    const files = await Promise.all(all.map((entry) => filesIn(o, entry)));
    expect(files.flat()).toEqual([["anhang.txt", "Rechnung Wärmepumpe"]]);
  }, 60_000);
});
