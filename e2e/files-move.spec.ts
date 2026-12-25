/**
 * What becomes of an entry's files (#195, P-29) against the real server and worker: Anna leaves the
 * vault, so the contract is to change and Jonas ticks it off; a deleted file stays to be opened; a
 * move takes files along, sealed anew, and a move that breaks off leaves the entry with its files.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import {
  addVaultMembers,
  annaJoins,
  createVault,
  heading,
  openVaults,
  removeVaultMember,
  selectVault,
} from "./company.ts";
import { addEntry } from "./entries.ts";
import { attach, filesCard, textFile } from "./files.ts";

test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const toEntries = (page: Page) =>
  page.getByRole("link", { name: "Einträge" }).filter({ visible: true }).first().click();
const file = (page: Page, name: string, action: string) =>
  page.getByRole("button", { name: `${name} ${action}` });
/** Closes what the app told so far: under a resting pointer it would stay, over the phone's rows */
const closeToasts = async (page: Page) => {
  const close = page
    .getByRole("region", { name: "Benachrichtigungen" })
    .getByRole("button", { name: "Schließen" });
  while ((await close.count()) > 0) await close.first().click();
};
const router = { title: "Router Lager", username: "admin", password: "Kupfer-17!" };
const startMove = async (page: Page) => {
  await page.getByRole("button", { name: "Weitere Aktionen" }).filter({ visible: true }).click();
  await page.getByRole("menuitem", { name: "Verschieben …" }).click();
  const dialog = page.getByRole("dialog", { name: "„Router Lager“ verschieben" });
  await dialog.getByLabel("Ziel-Tresor").selectOption({ label: "Buchhaltung" });
  await dialog.getByRole("button", { name: "Verschieben" }).click();
  return dialog;
};

test.describe("what becomes of an entry's files", { tag: "@phone" }, () => {
  test("Jonas ticks off a contract Anna knew, and still opens a file he deleted", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Büro");
    await selectVault(page, "Büro");
    await addVaultMembers(page, ["Anna"], "Lesen");
    await expect(page.getByRole("region", { name: "Lesen", exact: true })).toContainText("Anna");
    await toEntries(page);
    await addEntry(page, { ...router, vault: "Büro" });
    await attach(page, [
      textFile("Mietvertrag.txt", "Router gemietet bis 2028"),
      textFile("Portliste.txt", "Port 1: Büro"),
    ]);
    await expect(file(page, "Portliste.txt", "ansehen")).toBeVisible();

    await openVaults(page);
    await selectVault(page, "Büro");
    await removeVaultMember(page, "Anna");
    await toEntries(page);
    await page.getByRole("option", { name: /Router Lager/ }).click();
    const note = page.getByRole("note", { name: "Zum Ändern" });
    await expect(note).toContainText("Passwort, Mietvertrag.txt, Portliste.txt");
    await axe(page);
    await file(page, "Mietvertrag.txt", "abhaken: bleibt, wie sie ist").click();
    await expect(note).toContainText("Passwort, Portliste.txt");
    await expect(file(page, "Mietvertrag.txt", "ansehen")).toBeVisible();

    // The pointer now rests on the button that moved up, whose tooltip lies over the next row
    await page.mouse.move(0, 0);
    await file(page, "Portliste.txt", "löschen").click();
    await page
      .getByRole("alertdialog", { name: "Datei löschen?" })
      .getByRole("button", { name: "Löschen", exact: true })
      .click();
    const earlier = filesCard(page).getByRole("list", { name: "Frühere Dateien" });
    await expect(earlier).toContainText("Portliste.txt");
    await expect(earlier).toContainText("gelöscht am");
    await expect(note).not.toContainText("Portliste.txt");
    await closeToasts(page);
    await axe(page);
    await file(page, "Portliste.txt", "ansehen").click();
    await expect(page.getByRole("dialog", { name: "Portliste.txt" })).toContainText("Port 1: Büro");
  });

  test("a move takes the files along, and one that breaks off leaves them", async ({ page }) => {
    await setUpCompany(page);
    await openVaults(page);
    await createVault(page, "Büro");
    await createVault(page, "Buchhaltung");
    await toEntries(page);
    await addEntry(page, { ...router, vault: "Büro" });
    await attach(page, [
      textFile("Mietvertrag.txt", "Router gemietet bis 2028"),
      textFile("Portliste.txt", "Port 1: Büro"),
    ]);
    await expect(file(page, "Portliste.txt", "ansehen")).toBeVisible();

    // The second file does not get through
    const uploads = { seen: 0 };
    await page.route("**/attachments/*/chunks/*", async (route) => {
      const upload = route.request().method() === "PUT";
      if (upload) uploads.seen++;
      if (upload && uploads.seen === 2) await route.abort();
      else await route.continue();
    });
    const failed = await startMove(page);
    await expect(failed.getByRole("status")).toContainText("weil der Server nicht geantwortet hat");
    await axe(page);
    await failed.getByRole("button", { name: "Schließen" }).last().click();
    await expect(page.getByText("Tresor Büro")).toBeVisible();
    await expect(filesCard(page).getByRole("listitem")).toHaveCount(2);
    await page.unroute("**/attachments/*/chunks/*");

    const moved = await startMove(page);
    await expect(moved).toBeHidden();
    await expect(page.getByText("Login · Tresor Buchhaltung")).toBeVisible();
    await expect(heading(page, "Router Lager")).toBeVisible();
    await file(page, "Mietvertrag.txt", "ansehen").click();
    await expect(page.getByRole("dialog", { name: "Mietvertrag.txt" })).toContainText("bis 2028");
    await page.keyboard.press("Escape");
    await expect(file(page, "Portliste.txt", "ansehen")).toBeVisible();
  });
});
