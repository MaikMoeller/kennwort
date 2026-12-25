import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import {
  addVaultMembers,
  annaJoins,
  changeVaultMemberRole,
  createVault,
  heading,
  openVaults,
  selectVault,
} from "./company.ts";

// Issue 176 (P-09, P-21): an entry goes to the trash of its vault, comes back from there or is
// deleted for good; another device that is open shows each step as it happens, and who may only
// read sees neither „Löschen“ nor the trash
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
const trashButton = (page: Page) => page.getByRole("button", { name: /^Papierkorb · \d+$/ });

/** Writes a login into Büro through the editor; the app then shows it */
const addToBuero = async (page: Page, title: string) => {
  await page
    .getByRole("button", { name: "Neu", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  const editor = page.getByRole("form", { name: "Neuer Eintrag" });
  await editor.getByLabel("Tresor").selectOption({ label: "Büro" });
  await editor.getByLabel("Titel").fill(title);
  await editor.getByLabel("Passwort", { exact: true }).fill("Rohr-Ventil-2026!");
  await editor.getByRole("button", { name: "Speichern" }).click();
  await expect(heading(page, title)).toBeVisible();
};

/** „⋯“ → „Löschen …“ on the entry that is open, and the question answered with „Löschen“ */
const deleteOpenEntry = async (page: Page, title: string) => {
  await page.getByRole("button", { name: "Weitere Aktionen" }).click();
  await page.getByRole("menuitem", { name: "Löschen …" }).click();
  const question = page.getByRole("alertdialog", { name: `„${title}“ löschen?` });
  await expect(question).toContainText("Papierkorb des Tresors Büro");
  await expect(question.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  return question;
};

test.describe("the trash", { tag: "@phone" }, () => {
  test("Jonas deletes an entry, restores it and deletes it for good; Anna's open device follows", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Büro");
    await selectVault(page, "Büro");
    await addVaultMembers(page, ["Anna"], "Bearbeiten");
    await expect(page.getByRole("region", { name: "Bearbeiten", exact: true })).toContainText(
      "Anna",
    );
    // Anna opens her list once and leaves it open: from here on nothing reloads it for her
    await openVaults(anna);
    await toEntries(anna);

    await toEntries(page);
    await addToBuero(page, "Sparkasse");
    await expect(row(anna, "Sparkasse")).toBeVisible();

    const question = await deleteOpenEntry(page, "Sparkasse");
    await axe(page);
    await question.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(question).toBeHidden();
    await expect(row(page, "Sparkasse")).toHaveCount(0);
    await expect(heading(page, "Sparkasse")).toHaveCount(0);
    await expect(row(anna, "Sparkasse")).toHaveCount(0);
    // Both may edit in Büro: both find the entry in its trash
    await expect(trashButton(anna)).toHaveText("Papierkorb · 1");

    await trashButton(page).click();
    const trash = page.getByRole("dialog", { name: "Papierkorb" });
    await expect(trash.getByRole("listitem")).toContainText(["Sparkasse"]);
    await expect(trash.getByRole("listitem")).toContainText(["Tresor Büro · bis "]);
    await axe(page);
    await trash.getByRole("button", { name: "Sparkasse wiederherstellen" }).click();
    await expect(trash).toContainText("Der Papierkorb ist leer.");
    await trash.getByRole("button", { name: "Schließen" }).click();
    await expect(row(page, "Sparkasse")).toBeVisible();
    await expect(row(anna, "Sparkasse")).toBeVisible();
    await expect(trashButton(anna)).toHaveCount(0);
    // restored with what it had
    await row(anna, "Sparkasse").click();
    await anna.getByRole("button", { name: "Passwort aufdecken" }).click();
    await expect(anna.getByText("Rohr-Ventil-2026!")).toBeVisible();

    // Anna deletes it, Jonas deletes it for good from the trash
    const annaAsks = await deleteOpenEntry(anna, "Sparkasse");
    await annaAsks.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(row(page, "Sparkasse")).toHaveCount(0);
    await trashButton(page).click();
    await trash.getByRole("button", { name: "Sparkasse endgültig löschen …" }).click();
    const forGood = page.getByRole("alertdialog", { name: "„Sparkasse“ endgültig löschen?" });
    await expect(forGood).toContainText("lässt sich nicht wiederherstellen");
    await forGood.getByRole("button", { name: "Endgültig löschen", exact: true }).click();
    await expect(forGood).toBeHidden();
    await expect(trash).toContainText("Der Papierkorb ist leer.");
    await trash.getByRole("button", { name: "Schließen" }).click();
    await expect(trashButton(page)).toHaveCount(0);
    await expect(trashButton(anna)).toHaveCount(0);
    await expect(row(anna, "Sparkasse")).toHaveCount(0);
    // and it stays gone after both load everything anew
    // Jonas owns the company: with no entry at all his list shows the first steps (#179)
    for (const [device, empty] of [
      [page, page.getByRole("heading", { name: "Erste Schritte" })],
      [anna, anna.getByText("Keine Einträge")],
    ] as const) {
      await openVaults(device);
      await toEntries(device);
      await expect(empty).toBeVisible();
      await expect(row(device, "Sparkasse")).toHaveCount(0);
      await expect(trashButton(device)).toHaveCount(0);
    }
  });

  // #326: the message says what happened and takes it back, also without a mouse
  test("Jonas takes a deletion back with the keyboard; the lock takes the offer away", async ({
    page,
  }) => {
    test.slow();
    await setUpCompany(page);
    await openVaults(page);
    await createVault(page, "Büro");
    await toEntries(page);
    await addToBuero(page, "Sparkasse");
    const message = page
      .getByRole("status")
      .filter({ hasText: "„Sparkasse“ liegt im Papierkorb." });
    const undo = message.getByRole("button", { name: "Rückgängig" });

    const question = await deleteOpenEntry(page, "Sparkasse");
    await page.keyboard.press("Tab");
    await expect(question.getByRole("button", { name: "Löschen", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(message).toBeVisible();
    await expect(trashButton(page)).toBeVisible();
    await axe(page);
    await expect(async () => {
      await page.keyboard.press("Tab");
      await expect(undo).toBeFocused({ timeout: 100 });
    }).toPass({ timeout: 8000, intervals: [0] });
    await page.keyboard.press("Enter");
    await expect(page.getByText("„Sparkasse“ ist wiederhergestellt.")).toBeVisible();
    await expect(row(page, "Sparkasse")).toBeVisible();
    await expect(trashButton(page)).toHaveCount(0);

    await row(page, "Sparkasse").click();
    await (await deleteOpenEntry(page, "Sparkasse"))
      .getByRole("button", { name: "Löschen", exact: true })
      .click();
    await expect(undo).toBeVisible();
    await page.getByRole("button", { name: "Sperren" }).filter({ visible: true }).click();
    await expect(page.getByLabel("Passphrase")).toBeVisible();
    await expect(page.getByText("Sparkasse")).toHaveCount(0);
  });

  test("Anna, who may only read, sees neither „Löschen“ nor the trash", async ({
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
    await expect(page.getByRole("region", { name: "Lesen", exact: true })).toContainText("Anna");
    await toEntries(page);
    await addToBuero(page, "Sparkasse");

    await openVaults(anna);
    await toEntries(anna);
    await row(anna, "Sparkasse").click();
    await expect(heading(anna, "Sparkasse")).toBeVisible();
    await anna.getByRole("button", { name: "Weitere Aktionen" }).click();
    await expect(anna.getByRole("menuitem", { name: "Etikett" })).toBeVisible();
    await expect(anna.getByRole("menuitem", { name: /Löschen/ })).toHaveCount(0);
    await anna.keyboard.press("Escape");

    const question = await deleteOpenEntry(page, "Sparkasse");
    await question.getByRole("button", { name: "Löschen", exact: true }).click();
    await expect(trashButton(page)).toHaveText("Papierkorb · 1");
    // For Anna the entry is gone from the list, and there is no trash to look into
    await expect(heading(anna, "Sparkasse")).toHaveCount(0);
    await expect(anna.getByText("Diesen Eintrag gibt es hier nicht.")).toBeVisible();
    await expect(trashButton(anna)).toHaveCount(0);

    // Once she may edit, the trash is hers too
    await openVaults(page);
    await selectVault(page, "Büro");
    await changeVaultMemberRole(page, "Anna", "Bearbeiten");
    await expect(page.getByRole("region", { name: "Bearbeiten", exact: true })).toContainText(
      "Anna",
    );
    await openVaults(anna);
    await toEntries(anna);
    await expect(trashButton(anna)).toHaveText("Papierkorb · 1");
  });
});
