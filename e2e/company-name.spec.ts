import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { newDevice, setUpCompany, test, unlock } from "./account.ts";
import { annaJoins, createVault, openTeam, openVaults, selectVault } from "./company.ts";
import { goInApp } from "./entries.ts";

// #178: the setup asks what the company and its owner are called; both names are signed, show where
// people look for them, on every device, and change in the settings. No name of the demo shows
test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const openTab = async (page: Page, tab: "Firma" | "Konto") => {
  await goInApp(page, "/settings");
  await page.getByRole("tab", { name: tab }).click();
};
const main = (page: Page) => page.getByRole("main");
const DEMO = /Weber|Sparkasse|DATEV|Baustellen-Tablets|Buchhaltung/;

test.describe("the names from the setup", { tag: "@phone" }, () => {
  test("show in settings, members, vault and history, and change in the settings", async ({
    page,
    browser,
  }, testInfo) => {
    test.setTimeout(150_000);
    await setUpCompany(page);
    const desktop = testInfo.project.name === "desktop";
    if (desktop) await expect(page.locator("aside").first()).toContainText("Fliesen Krüger");
    await expect(page.locator("body")).not.toContainText(DEMO);

    await openTab(page, "Firma");
    await expect(main(page)).toContainText("Fliesen Krüger");
    await axe(page);
    await openTab(page, "Konto");
    await expect(main(page)).toContainText("Jonas Krüger");
    await axe(page);

    const anna = await annaJoins(page, browser);
    await openTeam(page, "Mitglieder");
    await expect(
      page.getByRole("list", { name: "Mitglieder" }).getByRole("listitem").first(),
    ).toContainText("Jonas Krüger");
    await openVaults(page);
    await createVault(page, "Lager");
    await selectVault(page, "Lager");
    await expect(main(page)).toContainText("Jonas Krüger");
    // The history says it by the first name (vault-access.ts)
    await expect(page.getByRole("complementary", { name: "Verlauf" })).toContainText(
      "Jonas hat Lager angelegt",
    );
    await expect(page.locator("body")).not.toContainText(DEMO);

    // The company's name: an owner signs another one, Anna's device takes it from the policy
    await openTab(page, "Firma");
    await page.getByRole("button", { name: "Firmennamen ändern" }).click();
    const company = page.getByRole("dialog", { name: "Firmennamen ändern" });
    await expect(company.getByLabel("Firmenname")).toHaveValue("Fliesen Krüger");
    await axe(page);
    await company.getByLabel("Firmenname").fill("Krüger Bäder");
    await company.getByRole("button", { name: "Speichern" }).click();
    await expect(company).toBeHidden();
    await expect(main(page)).toContainText("Krüger Bäder");
    if (desktop) {
      await goInApp(page, "/entries");
      await expect(page.locator("aside").first()).toContainText("Krüger Bäder");
    }

    // The own name, signed into the certificate
    await openTab(page, "Konto");
    await page.getByRole("button", { name: "Deinen Namen ändern" }).click();
    const own = page.getByRole("dialog", { name: "Namen ändern" });
    await own.getByLabel("Name", { exact: true }).fill("Jonas K. Krüger");
    await own.getByRole("button", { name: "Namen ändern" }).click();
    await expect(own).toBeHidden();
    await expect(main(page)).toContainText("Jonas K. Krüger");

    await anna.reload();
    await unlock(anna, "Anna Heizung Bad Fliese");
    await openTab(anna, "Firma");
    await expect(main(anna)).toContainText("Krüger Bäder");
    await expect(anna.getByRole("button", { name: "Firmennamen ändern" })).toHaveCount(0);
    await openTab(anna, "Konto");
    await expect(anna.getByRole("button", { name: "Deinen Namen ändern" })).toHaveCount(0);
    await anna.context().close();
  });

  test("an invited person is told who gives the name, and the kit names the company", async ({
    page,
    browser,
  }) => {
    await setUpCompany(page);
    await openTeam(page, "Mitglieder");
    await page.getByLabel("Name", { exact: true }).fill("Max");
    await page.getByRole("button", { name: "Einladen" }).click();
    const link = await page.getByLabel("Einladungslink").inputValue();
    const max = await newDevice(browser);
    await max.goto(link);
    await expect(max.getByText("Deinen Namen trägt ein, wer dich eingeladen hat")).toBeVisible();
    for (const field of await max.locator("input[type=password]").all())
      await field.fill("Max Elektro Kabel Schalter");
    await max.getByRole("button", { name: "Konto anlegen" }).click();
    await expect(max.getByTestId("kit-company")).toHaveText("Fliesen Krüger", { timeout: 20_000 });
    await max.context().close();
  });
});
