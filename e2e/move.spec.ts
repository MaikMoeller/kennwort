import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import {
  addVaultMembers,
  annaJoins,
  createVault,
  heading,
  openVaults,
  selectVault,
} from "./company.ts";

// Issue 176, part 2 (P-09): an entry moves to another vault its owner may edit in, with its fields,
// earlier passwords and tags; several entries chosen in the list move or go to the trash together;
// another device that is open follows, and who may only read sees no „Verschieben“
test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};

const toEntries = (page: Page) =>
  page.getByRole("link", { name: "Einträge" }).filter({ visible: true }).first().click();
const row = (page: Page, title: string) => page.getByRole("option", { name: new RegExp(title) });
const backToList = async (page: Page) => {
  const back = page.getByRole("link", { name: "Zurück" });
  if (await back.isVisible()) await back.click();
};

/** Writes a login into a vault through the editor; the app then shows it */
const addTo = async (page: Page, vault: string, title: string, password: string) => {
  await backToList(page);
  await page
    .getByRole("button", { name: "Neu", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  const editor = page.getByRole("form", { name: "Neuer Eintrag" });
  await editor.getByLabel("Tresor").selectOption({ label: vault });
  await editor.getByLabel("Titel").fill(title);
  await editor.getByLabel("Benutzername").fill("weber-haustechnik");
  await editor.getByLabel("Passwort", { exact: true }).fill(password);
  await editor.getByRole("button", { name: "Speichern" }).click();
  await expect(heading(page, title)).toBeVisible();
};

/** Jonas with Büro (Anna in the given role) and Buchhaltung (Anna reads); Anna's list is open */
const twoVaults = async (page: Page, anna: Page, role: "Lesen" | "Bearbeiten") => {
  await openVaults(page);
  await createVault(page, "Büro");
  await selectVault(page, "Büro");
  await addVaultMembers(page, ["Anna"], role);
  await expect(page.getByRole("region", { name: role, exact: true })).toContainText("Anna");
  await createVault(page, "Buchhaltung");
  await selectVault(page, "Buchhaltung");
  await addVaultMembers(page, ["Anna"], "Lesen");
  await expect(page.getByRole("region", { name: "Lesen", exact: true })).toContainText("Anna");
  await openVaults(anna);
  await toEntries(anna);
  await toEntries(page);
};

test.describe("moving entries", { tag: "@phone" }, () => {
  test("Jonas moves a login to Buchhaltung with its earlier password; Anna's open device follows", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await twoVaults(page, anna, "Lesen");
    await addTo(page, "Büro", "Sparkasse", "Alt-2026!");
    await page.getByRole("button", { name: "Bearbeiten" }).click();
    const change = page.getByRole("form", { name: "Eintrag bearbeiten" });
    await change.getByLabel("Passwort", { exact: true }).fill("Neu-2027!");
    await change.getByRole("button", { name: "Speichern" }).click();
    await expect(change).toBeHidden();
    await expect(page.getByText("Tresor Büro")).toBeVisible();
    await expect(row(anna, "Sparkasse")).toBeVisible();

    await page.getByRole("button", { name: "Weitere Aktionen" }).click();
    await page.getByRole("menuitem", { name: "Verschieben …" }).click();
    const dialog = page.getByRole("dialog", { name: "„Sparkasse“ verschieben" });
    await expect(dialog).toContainText("im alten Tresor endgültig gelöscht");
    await axe(page);
    await dialog.getByLabel("Ziel-Tresor").selectOption({ label: "Buchhaltung" });
    await dialog.getByRole("button", { name: "Verschieben", exact: true }).click();
    await expect(dialog).toBeHidden();
    // The app follows the entry to where it is now, with what it had
    await expect(heading(page, "Sparkasse")).toBeVisible();
    await expect(page.getByText("Login · Tresor Buchhaltung")).toBeVisible();
    await page.getByRole("button", { name: "Passwort aufdecken" }).click();
    await expect(page.getByText("Neu-2027!")).toBeVisible();
    await expect(page.getByText("Frühere Passwörter")).toBeVisible();

    // Anna reads both vaults: one Sparkasse, now in Buchhaltung, and no way to move it
    await expect(row(anna, "Sparkasse")).toHaveCount(1);
    await row(anna, "Sparkasse").click();
    await expect(anna.getByText("Tresor Buchhaltung")).toBeVisible();
    await anna.getByRole("button", { name: "Weitere Aktionen" }).click();
    await expect(anna.getByRole("menuitem", { name: "Etikett" })).toBeVisible();
    await expect(anna.getByRole("menuitem", { name: /Verschieben|Löschen/ })).toHaveCount(0);
    await anna.keyboard.press("Escape");
    await backToList(anna);
    await expect(anna.getByRole("button", { name: "Auswählen" })).toHaveCount(0);
  });

  test("Jonas chooses several entries in the list, moves two and deletes one", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await twoVaults(page, anna, "Bearbeiten");
    for (const title of ["Sparkasse", "Telekom", "Dublette"])
      await addTo(page, "Büro", title, "Rohr-Ventil-2026!");
    await backToList(page);
    await expect(row(anna, "Dublette")).toBeVisible();

    await page.getByRole("button", { name: "Auswählen" }).click();
    const list = page.getByRole("list", { name: "Alle Einträge" });
    await list.getByRole("checkbox", { name: /Sparkasse/ }).check();
    await list.getByRole("checkbox", { name: /Telekom/ }).check();
    await expect(page.getByRole("status").filter({ hasText: "ausgewählt" })).toHaveText(
      "2 ausgewählt",
    );
    await axe(page);
    await page.getByRole("button", { name: "Verschieben …" }).click();
    const dialog = page.getByRole("dialog", { name: "2 Einträge verschieben" });
    await dialog.getByLabel("Ziel-Tresor").selectOption({ label: "Buchhaltung" });
    await dialog.getByRole("button", { name: "Verschieben", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("2 Einträge sind jetzt im Tresor Buchhaltung.")).toBeVisible();
    await expect(row(page, "Sparkasse")).toBeVisible();

    // Two to the trash, and both back again with one button (#326)
    await page.getByRole("button", { name: "Auswählen" }).click();
    await list.getByRole("checkbox", { name: /Sparkasse/ }).check();
    await list.getByRole("checkbox", { name: /Dublette/ }).check();
    await page.getByRole("button", { name: "Löschen …" }).click();
    await page
      .getByRole("alertdialog", { name: "2 Einträge löschen?" })
      .getByRole("button", { name: "Löschen", exact: true })
      .click();
    await expect(row(page, "Dublette")).toHaveCount(0);
    await page.getByRole("button", { name: "Rückgängig" }).click();
    await expect(row(page, "Dublette")).toBeVisible();
    await expect(row(page, "Sparkasse")).toBeVisible();

    await page.getByRole("button", { name: "Auswählen" }).click();
    await list.getByRole("checkbox", { name: /Dublette/ }).check();
    await page.getByRole("button", { name: "Löschen …" }).click();
    const question = page.getByRole("alertdialog", { name: "„Dublette“ löschen?" });
    await question.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(question).toBeHidden();
    await expect(row(page, "Dublette")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Papierkorb · 1" })).toBeVisible();

    // Anna's open list: the two moved entries once each, the third in the trash of Büro
    await expect(row(anna, "Dublette")).toHaveCount(0);
    await expect(row(anna, "Sparkasse")).toHaveCount(1);
    await expect(row(anna, "Telekom")).toHaveCount(1);
    await expect(anna.getByRole("button", { name: "Papierkorb · 1" })).toBeVisible();
    await row(anna, "Telekom").click();
    await expect(anna.getByText("Tresor Buchhaltung")).toBeVisible();
  });
});
