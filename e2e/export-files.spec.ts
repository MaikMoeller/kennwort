/**
 * The encrypted export with attached files (#195, F-18) against the real server and worker: Jonas
 * takes Büro's files out and brings them back, sealed anew; one the server lost is named, and an
 * export he cancels leaves no file. The same with KeePass's database, and with a Bitwarden ZIP.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { buildZip } from "../packages/core/src/import/test/zip.ts";
import { setUpCompany, test, unlock } from "./account.ts";
import { heading } from "./company.ts";
import { addEntry } from "./entries.ts";
import { attach, filesCard, png, textFile } from "./files.ts";

test.use({ locale: "de-DE" });
const PASSPHRASE = "Kessel Rohr Ventil Export";
const MIB = 1024 * 1024;

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const toEntries = (page: Page) =>
  page.getByRole("link", { name: "Einträge" }).filter({ visible: true }).first().click();
const openData = async (page: Page, action: string) => {
  await page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true }).first().click();
  await page.getByRole("tab", { name: "Daten" }).click();
  await page.getByRole("button", { name: action }).click();
  await expect(heading(page, action)).toBeVisible();
};
const startExport = async (page: Page) => {
  await page.getByLabel("Passphrase für die Datei").fill(PASSPHRASE);
  await page.getByLabel("Passphrase wiederholen").fill(PASSPHRASE);
  await page.getByRole("button", { name: "Exportieren", exact: true }).last().click();
};
const chunks = /\/attachments\/[\w-]{22}\/chunks\/\d+$/;

test.describe("export with files", { tag: "@phone" }, () => {
  test("Jonas takes the files out and brings them back", async ({ page }, testInfo) => {
    test.slow();
    await setUpCompany(page);
    await addEntry(page, { title: "Router Lager", username: "admin", password: "Kupfer-17!" });
    await attach(page, [
      textFile("Portliste.txt", "Port 1: Büro"),
      { name: "Schrank.png", mimeType: "image/png", buffer: png(60, 40, [20, 90, 160]) },
      { name: "Plan.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(3 * MIB, "Plan") },
    ]);
    await expect(page.getByRole("button", { name: "Plan.pdf herunterladen" })).toBeVisible();

    await openData(page, "Exportieren");
    await expect(page.getByLabel("3 angehängte Dateien mitnehmen (3 MiB)")).toBeChecked();
    await axe(page);
    // Slow enough to see the way through the files
    await page.route(chunks, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    const downloading = page.waitForEvent("download");
    await startExport(page);
    await expect(page.getByText(/^Datei \d von 3: /)).toBeVisible({ timeout: 20_000 });
    await axe(page);
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^kennwort-export-\d{4}-\d{2}-\d{2}\.kennwort$/);
    const file = testInfo.outputPath("export.kennwort");
    await download.saveAs(file);
    await expect(page.getByText("Export fertig")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);

    await openData(page, "Importieren");
    await page.getByRole("button", { name: "Kennwort-Export", exact: true }).click();
    await page.getByLabel("Exportdatei (.json oder .kennwort) wählen").setInputFiles(file);
    await page.getByLabel("Passphrase des Exports").fill(PASSPHRASE);
    await page.getByRole("button", { name: "Export öffnen" }).click();
    await expect(page.getByText("1 Eintrag gibt es schon und wird übersprungen.")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByLabel("Router Lager trotzdem importieren").check();
    await expect(page.getByText("3 angehängte Dateien kommen mit (3 MiB).")).toBeVisible();
    await axe(page);
    await page.getByRole("button", { name: "1 Eintrag importieren" }).click();
    await expect(page.getByText(/wird verschlüsselt und hochgeladen/)).toBeVisible();
    await expect(page.getByText("Import fertig")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.unroute(chunks);

    // Both entries open their own copy
    await toEntries(page);
    const both = page.getByRole("option", { name: /Router Lager/ });
    await expect(both).toHaveCount(2);
    for (const one of [0, 1]) {
      await both.nth(one).click();
      await expect(filesCard(page).getByRole("listitem")).toHaveCount(3);
      await page.getByRole("button", { name: "Portliste.txt ansehen" }).click();
      const shown = page.getByRole("dialog", { name: "Portliste.txt" });
      await expect(shown).toContainText("Port 1: Büro");
      await page.keyboard.press("Escape");
      await expect(shown).toHaveCount(0);
      if (one === 0) await toEntries(page);
    }
  });

  test("Jonas takes the files to KeePass and back", async ({ page }, testInfo) => {
    test.slow();
    await setUpCompany(page);
    await addEntry(page, { title: "Router Lager", username: "admin", password: "Kupfer-17!" });
    await attach(page, [textFile("Portliste.txt", "Port 1: Büro")]);
    await expect(page.getByRole("button", { name: "Portliste.txt ansehen" })).toBeVisible();
    await openData(page, "Exportieren");
    await page.getByRole("radio", { name: /KeePass/ }).check();
    await expect(page.getByLabel("1 angehängte Datei mitnehmen (1 KiB)")).toBeChecked();
    await axe(page);
    const downloading = page.waitForEvent("download");
    await startExport(page);
    const file = testInfo.outputPath("export.kdbx");
    await (await downloading).saveAs(file);
    await expect(page.getByText("Export fertig")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);

    await openData(page, "Importieren");
    await page.getByRole("button", { name: "KeePass / KeePassXC", exact: true }).click();
    await page.getByLabel("Datenbank (.kdbx) wählen").setInputFiles(file);
    await page.getByLabel("Master-Passwort").fill(PASSPHRASE);
    await page.getByRole("button", { name: "Datenbank öffnen" }).click();
    await page.getByLabel("Router Lager trotzdem importieren").check({ timeout: 20_000 });
    await expect(page.getByText("1 angehängte Datei kommt mit (1 KiB).")).toBeVisible();
    await page.getByRole("button", { name: "1 Eintrag importieren" }).click();
    await expect(page.getByText("Import fertig")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await toEntries(page);
    const both = page.getByRole("option", { name: /Router Lager/ });
    await expect(both).toHaveCount(2);
    for (const one of [0, 1]) {
      await both.nth(one).click();
      await page.getByRole("button", { name: "Portliste.txt ansehen" }).click();
      const shown = page.getByRole("dialog", { name: "Portliste.txt" });
      await expect(shown).toContainText("Port 1: Büro");
      await page.keyboard.press("Escape");
      await expect(shown).toHaveCount(0);
      if (one === 0) await toEntries(page);
    }
  });

  test("Jonas brings the files of a Bitwarden ZIP; one of two banks' is left to him", async ({
    page,
  }) => {
    await setUpCompany(page);
    const login = (name: string, username: string) => ({ type: 1, name, login: { username } });
    const items = [login("Router", "admin"), login("Bank", "jonas"), login("Bank", "anna")];
    const { bytes } = buildZip([
      { name: "data.json", data: JSON.stringify({ items }) },
      { name: "attachments/Router/Portliste.txt", data: "Port 1: Büro" },
      { name: "attachments/Router/Kaputt.txt", data: "x", flags: 1 },
      { name: "attachments/Bank/Vollmacht.txt", data: "wessen?" },
    ]);
    await openData(page, "Importieren");
    await page.getByRole("button", { name: "Bitwarden", exact: true }).click();
    await page.getByLabel("Format").selectOption({ label: "Bitwarden (ZIP)" });
    await page.getByLabel("Exportdatei wählen").setInputFiles({
      name: "bitwarden_export.zip",
      mimeType: "application/zip",
      buffer: Buffer.from(bytes),
    });
    await expect(page.getByText("2 angehängte Dateien kommen mit (1 KiB).")).toBeVisible();
    await expect(page.getByRole("alert").getByRole("listitem")).toHaveText([
      "Vollmacht.txt (Bank)",
    ]);
    await axe(page);
    await page.getByRole("button", { name: "3 Einträge importieren" }).click();
    await expect(page.getByText("Import fertig")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("alert").getByRole("listitem")).toHaveText([
      "Kaputt.txt (Router)",
      "Vollmacht.txt (Bank)",
    ]);
    await axe(page);
    await toEntries(page);
    await page.getByRole("option", { name: /Router/ }).click();
    await expect(filesCard(page).getByRole("listitem")).toHaveCount(1);
    await page.getByRole("button", { name: "Portliste.txt ansehen" }).click();
    await expect(page.getByRole("dialog", { name: "Portliste.txt" })).toContainText("Port 1: Büro");
  });

  test("a file the server lost is named; a cancelled export leaves nothing", async ({ page }) => {
    await setUpCompany(page);
    await addEntry(page, { title: "Router Lager", username: "admin", password: "Kupfer-17!" });
    await attach(page, [
      textFile("Portliste.txt", "Port 1: Büro"),
      textFile("Mietvertrag.txt", "2028"),
    ]);
    await expect(page.getByRole("button", { name: "Mietvertrag.txt ansehen" })).toBeVisible();

    const downloads: string[] = [];
    page.on("download", (download) => downloads.push(download.suggestedFilename()));
    const release = { now: () => {} };
    await page.route(chunks, async (route) => {
      await new Promise<void>((resolve) => {
        release.now = resolve;
      });
      await route.abort().catch(() => {});
    });
    await openData(page, "Exportieren");
    await startExport(page);
    await expect(page.getByText("Datei 1 von 2: Portliste.txt")).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Abbrechen" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Export abgebrochen. Es ist keine Datei entstanden.",
    );
    release.now();
    await page.unroute(chunks);
    expect(downloads).toEqual([]);

    const first = { path: "" };
    await page.route(chunks, async (route) => {
      first.path ||= route.request().url();
      if (route.request().url() === first.path) await route.fulfill({ status: 404 });
      else await route.continue();
    });
    await startExport(page);
    const missing = page.getByRole("alert");
    await expect(missing).toContainText("Eine Datei fehlt im Export:", { timeout: 20_000 });
    await expect(missing.getByRole("listitem")).toHaveText(["Portliste.txt (Router Lager)"]);
    await expect.poll(() => downloads.length).toBe(1);
    await axe(page);
  });

  // Review of #195: the page says „Lass diese Seite offen“; who does, and touches nothing, is locked
  test("the automatic lock ends an export and an import, and the page says so after unlocking", async ({
    page,
  }) => {
    test.slow();
    await page.clock.install();
    await setUpCompany(page);
    await addEntry(page, { title: "Router Lager", username: "admin", password: "Kupfer-17!" });
    await attach(page, [textFile("a.txt", "a"), textFile("b.txt", "b")]);
    await expect(page.getByRole("button", { name: "b.txt ansehen" })).toBeVisible();
    await openData(page, "Exportieren");
    await expect(page.getByText(/Nach \d+ Minuten ohne Eingabe sperrt sich/)).toBeVisible();
    const downloading = page.waitForEvent("download");
    await startExport(page);
    const file = test.info().outputPath("export.kennwort");
    await (await downloading).saveAs(file);
    await page.getByRole("button", { name: "Noch einen Export" }).click();

    // From here on no chunk gets through, down or up
    await page.route(chunks, () => {});
    const idleAndUnlock = async () => {
      await page.clock.fastForward("15:01");
      await expect(page.getByText("Kennwort ist gesperrt")).toBeVisible();
      await unlock(page);
    };
    await startExport(page);
    await expect(page.getByText("Datei 1 von 2: a.txt")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Nach \d+ Minuten ohne Eingabe sperrt sich/)).toBeVisible();
    await idleAndUnlock();
    await expect(page.getByRole("alert")).toHaveText(
      "Kennwort hat sich gesperrt und den Export abgebrochen. Es ist keine Datei entstanden.",
      { timeout: 20_000 },
    );
    await axe(page);

    await openData(page, "Importieren");
    await page.getByRole("button", { name: "Kennwort-Export", exact: true }).click();
    await page.getByLabel("Exportdatei (.json oder .kennwort) wählen").setInputFiles(file);
    await page.getByLabel("Passphrase des Exports").fill(PASSPHRASE);
    await page.getByRole("button", { name: "Export öffnen" }).click();
    await page.getByLabel("Router Lager trotzdem importieren").check({ timeout: 20_000 });
    await page.getByRole("button", { name: "1 Eintrag importieren" }).click();
    await expect(page.getByText(/wird verschlüsselt und hochgeladen/)).toBeVisible();
    await idleAndUnlock();
    await expect(page.getByRole("alert")).toContainText("Fertig: 0 von 1.", { timeout: 20_000 });
    await axe(page);
  });
});
