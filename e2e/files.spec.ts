/**
 * Files attached to an entry (#195, P-29) against the real server and worker, under the real CSP:
 * Jonas attaches a photo and a list to the router's login, looks at them and downloads one; Anna
 * opens it through a share. A file that only calls itself harmless shows nothing and runs nothing,
 * a server that changes a file gets it refused, and a broken connection is tried again.
 */
import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { annaJoins, createVault, heading, openVaults } from "./company.ts";
import { addEntry } from "./entries.ts";
import { attach, filesCard, png, textFile } from "./files.ts";

test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const visibleLink = (page: Page, name: string) =>
  page.getByRole("link", { name }).filter({ visible: true }).first();
/** Everything the browser refused or complained about on the way */
const complaints = (page: Page) => {
  const seen: string[] = [];
  page.on("console", (message) => {
    // Two changes of the account state at once: the server turns the later one down with a 409 and
    // the app merges and writes it again (state-sync.ts), which the browser logs all the same
    const merged =
      message.location().url.endsWith("/api/account/state") && message.text().includes("409");
    if (message.type() === "error" && !merged) seen.push(message.text());
  });
  page.on("pageerror", (error) => seen.push(error.message));
  page.on("dialog", (dialog) => {
    seen.push(`dialog: ${dialog.message()}`);
    void dialog.dismiss();
  });
  return seen;
};
const photo = {
  name: "Verteiler Lager.png",
  mimeType: "image/png",
  buffer: png(640, 400, [180, 83, 9]),
};
const router = async (page: Page) => {
  await visibleLink(page, "Einträge").click();
  await addEntry(page, { title: "Router Lager", username: "admin", password: "Kupfer-17!" });
};
const row = (page: Page, name: string) =>
  filesCard(page)
    .getByRole("list", { name: "Dateien", exact: true })
    .getByRole("listitem")
    .filter({ hasText: name });

test.describe("files of an entry", { tag: "@phone" }, () => {
  test("Jonas attaches files, looks at them, downloads and deletes one", async ({ page }) => {
    const seen = complaints(page);
    await setUpCompany(page);
    await router(page);
    // Three chunks, so there is progress to see
    const list = `Port 1;Büro\r\n${"Port 2;Lager\r\n".repeat(180_000)}`;
    await attach(page, [photo, textFile("Portliste.csv", "Port 1;Büro\r\nPort 2;Lager\r\n")]);
    await expect(row(page, "Verteiler Lager.png")).toContainText("KiB");
    await expect(row(page, "Portliste.csv")).toContainText("KiB");
    await axe(page);

    await page.getByRole("button", { name: "Verteiler Lager.png ansehen" }).click();
    const look = page.getByRole("dialog", { name: "Verteiler Lager.png" });
    const image = look.getByRole("img", { name: "Bild Verteiler Lager.png" });
    await expect(image).toBeVisible();
    const pixel = await image.evaluate((canvas: HTMLCanvasElement) => [
      canvas.width,
      canvas.height,
      ...(canvas.getContext("2d")?.getImageData(5, 5, 1, 1).data ?? []),
    ]);
    expect(pixel).toEqual([640, 400, 180, 83, 9, 255]);
    await axe(page);
    await page.keyboard.press("Escape");
    await expect(look).toBeHidden();
    // The focus is back on the button; its tooltip leaves the buttons of the next row free
    await expect(page.getByRole("tooltip", { name: "Ansehen" })).toBeVisible();
    await page.getByRole("button", { name: "Portliste.csv ansehen" }).click();
    await expect(page.getByRole("dialog", { name: "Portliste.csv" })).toContainText("Port 2;Lager");
    await page.keyboard.press("Escape");

    await attach(page, [textFile("Portliste lang.csv", list)]);
    await expect(row(page, "Portliste lang.csv")).toContainText("2,4 MiB");
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Portliste lang.csv herunterladen" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe("Portliste lang.csv");
    expect((await readFile(await download.path())).toString()).toBe(list);

    await page.getByRole("button", { name: "Portliste.csv löschen" }).click();
    const question = page.getByRole("alertdialog", { name: "Datei löschen?" });
    await expect(question).toContainText("„Portliste.csv“");
    await question.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(row(page, "Portliste.csv")).toHaveCount(0);
    await expect(filesCard(page).getByRole("list", { name: "Frühere Dateien" })).toContainText(
      "Portliste.csv",
    );
    await expect(row(page, "Portliste lang.csv")).toBeVisible();
    expect(seen).toEqual([]);
  });

  test("shows and runs nothing of a file that only calls itself harmless", async ({ page }) => {
    const seen = complaints(page);
    await setUpCompany(page);
    await router(page);
    const script =
      "<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'><script>alert(1)</script></svg>";
    await attach(page, [
      textFile("Logo.png", script, "image/png"),
      textFile("Notiz.txt", script),
      textFile("Rechnung\u202Efdp.exe", "MZ", "application/pdf"),
      textFile("Logo.svg", script, "image/svg+xml"),
    ]);
    // Every ending in the order it is, and no look at a document with scripts
    await expect(row(page, "Rechnungfdp.exe")).toBeVisible();
    await expect(row(page, "Logo.svg")).toBeVisible();
    await expect(page.getByRole("button", { name: "Logo.svg ansehen" })).toHaveCount(0);
    for (const name of ["Logo.png", "Notiz.txt"]) {
      await page.getByRole("button", { name: `${name} ansehen` }).click();
      await expect(row(page, name).getByRole("alert")).toContainText("keine Vorschau");
    }
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(seen).toEqual([]);
  });

  test("refuses a file the server changed, and goes on after a broken connection", async ({
    page,
  }) => {
    await setUpCompany(page);
    await router(page);
    const chunks = "**/attachments/*/chunks/*";
    await page.route(chunks, (route) => route.abort());
    await attach(page, [photo]);
    await expect(row(page, photo.name).getByRole("alert")).toContainText("Server antwortet nicht");
    await page.unroute(chunks);
    await page.getByRole("button", { name: `${photo.name} noch einmal versuchen` }).click();
    await expect(page.getByRole("button", { name: `${photo.name} herunterladen` })).toBeVisible();

    await page.route(chunks, async (route) => {
      const answer = await route.fetch();
      const body = await answer.body();
      body[100] = (body[100] ?? 0) ^ 1;
      await route.fulfill({ response: answer, body });
    });
    const saved: unknown[] = [];
    page.on("download", (download) => saved.push(download));
    await page.getByRole("button", { name: `${photo.name} herunterladen` }).click();
    await expect(row(page, photo.name).getByRole("alert")).toContainText("nicht bestanden");
    expect(saved).toEqual([]);
  });

  test("Anna opens the file of an entry shared with her", async ({ page, browser }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Büro");
    await router(page);
    await attach(page, [textFile("Portliste.txt", "Port 1: Büro")]);
    await expect(page.getByRole("button", { name: "Portliste.txt ansehen" })).toBeVisible();
    await page.getByRole("button", { name: "Weitere Aktionen" }).filter({ visible: true }).click();
    await page.getByRole("menuitem", { name: "Teilen" }).click();
    const dialog = page.getByRole("dialog", { name: "Router Lager teilen" });
    await dialog.getByLabel("Person").selectOption({ label: "Anna" });
    await dialog.getByRole("button", { name: "Teilen" }).click();
    await expect(dialog.getByRole("list", { name: "Geteilt mit" })).toContainText("Anna");

    await openVaults(anna);
    await visibleLink(anna, "Einträge").click();
    await visibleLink(anna, "Mit mir geteilt").click();
    await anna.getByRole("option", { name: /Router Lager/ }).click();
    await expect(heading(anna, "Router Lager")).toBeVisible();
    await expect(filesCard(anna).getByRole("button", { name: "Datei hinzufügen" })).toHaveCount(0);
    await anna.getByRole("button", { name: "Portliste.txt ansehen" }).click();
    await expect(anna.getByRole("dialog", { name: "Portliste.txt" })).toContainText("Port 1: Büro");
  });
});
