/**
 * #274: a vault that is deleted or taken away takes nothing along that was being typed, and nothing
 * goes into another vault in its place.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { addVaultMembers, annaJoins, createVault, openVaults, selectVault } from "./company.ts";
import { addEntry, goInApp } from "./entries.ts";

test.use({ locale: "de-DE" });

const vaultHeading = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
const pathOf = (url: string) => new URL(url).pathname;

/** Deletes a vault with „Weitere Aktionen“; `page` is a manager's */
const deleteVault = async (page: Page, name: string) => {
  await openVaults(page);
  await selectVault(page, name);
  await page.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
  await page.getByRole("menuitem", { name: "Tresor löschen …" }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByLabel(/Zur Bestätigung/).fill(name);
  await dialog.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(dialog).toBeHidden();
};

/** Renames a vault: whoever is in it loads their vaults anew */
const renameVault = async (page: Page, from: string, to: string) => {
  await openVaults(page);
  await selectVault(page, from);
  await page.getByRole("button", { name: `Weitere Aktionen für ${from}` }).click();
  await page.getByRole("menuitem", { name: "Umbenennen" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill(to);
  await dialog.getByRole("button", { name: "Umbenennen" }).click();
  await expect(dialog).toBeHidden();
};

/** Vaults of Jonas' that Anna manages too, and their paths */
const sharedVaults = async (page: Page, names: string[]) => {
  await openVaults(page);
  const paths: string[] = [];
  for (const name of names) {
    paths.push(pathOf(await createVault(page, name)));
    await selectVault(page, name);
    await addVaultMembers(page, ["Anna"], "Verwalten");
    await expect(page.getByRole("region", { name: "Verwalten", exact: true })).toContainText(
      "Anna",
    );
  }
  return paths;
};

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" "))}`)).toEqual([]);
};

test.describe("a vault that goes away", { tag: "@phone" }, () => {
  test("an open editor stays with what was typed when its vault goes away", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    const [first = "", second = ""] = await sharedVaults(page, ["Archiv", "Büro"]);
    const title = anna.getByLabel("Titel", { exact: true });
    const save = anna.getByRole("button", { name: "Speichern", exact: true });
    // A change: there is nothing left to write to, and saving says so
    await goInApp(anna, second);
    await addEntry(anna, { title: "DATEV", vault: "Büro" });
    await anna.getByRole("button", { name: "Bearbeiten" }).click();
    await title.fill("Getippt");
    await deleteVault(page, "Büro");
    await expect(async () => {
      await save.click();
      await expect(
        anna.getByText(/^Nicht gespeichert: Der Eintrag wurde gelöscht oder/),
      ).toBeVisible({
        timeout: 500,
      });
    }).toPass({ timeout: 15_000 });
    await expect(title).toHaveValue("Getippt");
    await anna.getByRole("button", { name: "Abbrechen", exact: true }).click();
    await anna.getByRole("button", { name: "Verwerfen" }).click();
    // A new entry at the vault's address; without the editor the page says what happened
    await goInApp(anna, first);
    await anna.getByRole("button", { name: "Neu", exact: true }).first().click();
    await title.fill("Neu getippt");
    await deleteVault(page, "Archiv");
    await expect(anna.getByLabel("Tresor", { exact: true }).last()).not.toContainText("Archiv", {
      timeout: 15_000,
    });
    await expect(title).toHaveValue("Neu getippt");
    await anna.getByRole("button", { name: "Abbrechen", exact: true }).click();
    await anna.getByRole("button", { name: "Verwerfen" }).click();
    await expect(anna.getByRole("heading", { name: "Tresor gelöscht" })).toBeVisible();
  });

  test("a dialog of a vault that goes away does not come up again when it returns", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    const [first = ""] = await sharedVaults(page, ["Archiv", "Büro"]);
    await goInApp(anna, `${first}/access`);
    await anna.getByRole("button", { name: "Weitere Aktionen für Archiv" }).click();
    await anna.getByRole("menuitem", { name: "Umbenennen" }).click();
    await expect(anna.getByRole("dialog")).toBeVisible();
    const log = `**/api/vaults/${first.split("/").pop()}/log`;
    await anna.route(log, (route) => route.fulfill({ status: 500, body: "" }));
    await renameVault(page, "Büro", "Büro 2");
    await expect(anna.getByText("Dein Gerät kann diesen Tresor nicht öffnen")).toBeVisible({
      timeout: 15_000,
    });
    await anna.unroute(log);
    await renameVault(page, "Büro 2", "Büro 3");
    await expect(vaultHeading(anna, "Archiv")).toBeVisible({ timeout: 15_000 });
    await expect(anna.getByRole("dialog")).toHaveCount(0);
  });

  test("a new entry goes into the open vault and never into another by itself", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    const [first = "", second = "", third = ""] = await sharedVaults(page, [
      "Eins",
      "Zwei",
      "Drei",
    ]);
    const form = anna.getByRole("form", { name: "Neuer Eintrag" });
    const vault = form.getByLabel("Tresor", { exact: true });
    const picked = () => vault.evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.text);
    const startNew = async (path: string, title: string) => {
      await goInApp(anna, path);
      await anna.getByRole("button", { name: "Neu", exact: true }).first().click();
      await form.getByLabel("Titel").fill(title);
    };
    for (const [path, name] of [
      [second, "Zwei"],
      [first, "Eins"],
      [third, "Drei"],
    ] as const) {
      await startNew(path, `In ${name}`);
      expect(await picked()).toBe(name);
      await form.getByRole("button", { name: "Speichern" }).click();
      await expect(form).toBeHidden();
      await goInApp(anna, path);
      await expect(anna.getByRole("main").getByText(`In ${name}`).first()).toBeVisible();
    }
    // The vaults load anew: the choice stays, also as the browser shows it
    await startNew(third, "Getippt");
    await renameVault(page, "Eins", "Eins 2");
    await expect(vault).toContainText("Eins 2", { timeout: 15_000 });
    expect(await picked()).toBe("Drei");
    await deleteVault(page, "Drei");
    const note = form.getByText("In diesen Tresor kannst du nicht oder nicht mehr schreiben.");
    await expect(note).toBeVisible({ timeout: 15_000 });
    expect(await picked()).toBe("Tresor wählen");
    await axe(anna);
    await form.getByRole("button", { name: "Speichern" }).click();
    await expect(vault).toBeFocused();
    await vault.selectOption({ label: "Zwei" });
    await expect(note).toBeHidden();
    await form.getByRole("button", { name: "Speichern" }).click();
    await expect(form).toBeHidden();
    await goInApp(anna, second);
    await expect(anna.getByRole("main").getByText("Getippt").first()).toBeVisible();
  });

  test("without any vault left to write to, a new entry says so and keeps what was typed", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    const [only = ""] = await sharedVaults(page, ["Eins"]);
    const form = anna.getByRole("form", { name: "Neuer Eintrag" });
    const vault = form.getByLabel("Tresor", { exact: true });
    await goInApp(anna, only);
    await anna.getByRole("button", { name: "Neu", exact: true }).first().click();
    await form.getByLabel("Titel").fill("Getippt");
    await deleteVault(page, "Eins");
    await expect(vault).not.toContainText("Eins", { timeout: 15_000 });
    await expect(form.getByRole("alert")).toHaveText(
      "Es gibt gerade keinen Tresor, in den du schreiben kannst. Kopiere, was du noch brauchst.",
    );
    await form.getByRole("button", { name: "Speichern" }).click();
    await expect(form.getByLabel("Titel")).toHaveValue("Getippt");
    await axe(anna);
  });
});
