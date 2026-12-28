import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { addVaultMembers, annaJoins, createVault, openVaults, selectVault } from "./company.ts";

// Issue #177: a manager renames and deletes a vault. Both are signed entries of the vault's log;
// the other members see them live, and a deletion needs the vault's name typed.
test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const vaultList = (page: Page) => page.getByRole("navigation", { name: "Tresore" });
const vaultMenu = (page: Page, vault: string) =>
  page.getByRole("button", { name: new RegExp(`Aktionen für ${vault}`) });
const toast = (page: Page) =>
  page.getByRole("region", { name: "Benachrichtigungen" }).getByRole("status");
/** Back to the list of vaults where the phone shows the detail alone */
const backToList = async (page: Page) => {
  const back = page.getByRole("button", { name: "Zurück zu den Tresoren" });
  if (await back.isVisible()) await back.click();
  // A deleted vault's page has the way there in its place
  const all = page.getByRole("main").getByRole("link", { name: "Alle Tresore" });
  if (await all.isVisible()) await all.click();
};

test.describe("renaming and deleting a vault (issue #177)", { tag: "@phone" }, () => {
  test("Jonas renames Büro: Anna sees the new name live, and the history names it", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Büro");
    await selectVault(page, "Büro");
    await addVaultMembers(page, ["Anna"], "Lesen");
    await openVaults(anna);
    await expect(vaultList(anna)).toContainText("Büro");

    await vaultMenu(page, "Büro").click();
    await page.getByRole("menuitem", { name: "Umbenennen" }).click();
    const dialog = page.getByRole("dialog", { name: "Tresor umbenennen" });
    const name = dialog.getByLabel("Name", { exact: true });
    await expect(name).toHaveValue("Büro");
    await expect(dialog.getByRole("button", { name: "Umbenennen" })).toBeDisabled();
    await axe(page);
    await name.fill("Werkstatt");
    await dialog.getByRole("button", { name: "Umbenennen" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { level: 2, name: "Werkstatt" })).toBeVisible();
    await expect(toast(page)).toContainText("Tresor heißt jetzt Werkstatt");
    const history = page.getByRole("complementary", { name: "Verlauf" });
    await expect(history).toContainText("hat den Tresor in Werkstatt umbenannt");

    // Anna has not touched her device: the new name arrives over the live channel
    await expect(vaultList(anna)).toContainText("Werkstatt", { timeout: 15_000 });
    await expect(vaultList(anna)).not.toContainText("Büro");
    // An editor or reader has no menu to rename or delete
    await selectVault(anna, "Werkstatt");
    await expect(vaultMenu(anna, "Werkstatt")).toHaveCount(0);
  });

  test("Jonas deletes a vault only with its name typed; it is gone for Anna and in the audit log", async ({
    page,
    browser,
  }) => {
    test.slow();
    const owner = await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Testtresor");
    await selectVault(page, "Testtresor");
    await addVaultMembers(page, ["Anna"], "Bearbeiten");
    await openVaults(anna);
    await expect(vaultList(anna)).toContainText("Testtresor");

    await vaultMenu(page, "Testtresor").click();
    await page.getByRole("menuitem", { name: "Tresor löschen …" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Testtresor löschen?" });
    await expect(dialog).toContainText("0 Einträge werden gelöscht.");
    await expect(dialog).toContainText("2 Personen verlieren den Zugriff.");
    await expect(dialog).toContainText("Tresore haben keinen Papierkorb.");
    await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused();
    const confirm = dialog.getByRole("button", { name: "Endgültig löschen" });
    await expect(confirm).toBeDisabled();
    await axe(page);
    const typed = dialog.getByLabel(/Zur Bestätigung den Namen eingeben/);
    await typed.fill("Testtreso");
    await expect(confirm).toBeDisabled();
    await typed.fill("Testtresor");
    await confirm.click();
    await expect(dialog).toBeHidden();
    await expect(toast(page)).toContainText("Testtresor gelöscht");
    await backToList(page);
    await expect(vaultList(page)).not.toContainText("Testtresor");
    await expect(vaultList(page)).toContainText("Persönlich");

    // Anna's device forgets the vault without a reload, and nothing calls its log wrong
    await expect(vaultList(anna)).not.toContainText("Testtresor", { timeout: 15_000 });
    await expect(anna.getByText("dessen Protokoll nicht stimmt")).toHaveCount(0);

    const audit = await page.request.get("/api/audit", {
      headers: { authorization: `Bearer ${owner.token}` },
    });
    const { events } = (await audit.json()) as { events: { action: string }[] };
    expect(events.filter((event) => event.action === "vault-deleted")).toHaveLength(1);

    // It stays gone after a reload: the log that ends with the deletion is all that is left
    await page.reload();
    await page.locator("input[type=password]").fill("Pumpe Kessel Rohr Ventil");
    await page.locator("input[type=password]").press("Enter");
    await openVaults(page);
    await expect(vaultList(page)).not.toContainText("Testtresor");
    await expect(page.getByText("dessen Protokoll nicht stimmt")).toHaveCount(0);
  });

  test("the personal vault has no way to be deleted", async ({ page }) => {
    await setUpCompany(page);
    await openVaults(page);
    await vaultList(page)
      .getByRole("button", { name: /Persönlich/ })
      .click();
    await expect(page.getByRole("heading", { level: 2, name: "Persönlich" })).toBeVisible();
    await expect(
      page.getByText("Dein persönlicher Tresor lässt sich nicht löschen."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Aktionen für/ })).toHaveCount(0);
  });
});
