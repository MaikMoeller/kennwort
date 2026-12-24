import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { heading, personJoins } from "./company.ts";
import { goInApp } from "./entries.ts";

// #179: the first start. Jonas, who just set up the company, finds three first steps instead of an
// empty list; Anna, who accepted his invitation, reads who still has to confirm her (P-08), and
// the notice goes by itself once he has
test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const THEN =
  " Danach hast du deinen persönlichen Tresor und siehst die Tresore, die man dir freigibt. Bis dahin kannst du keine Einträge anlegen.";
const firstSteps = (page: Page) => page.getByRole("list", { name: "Erste Schritte" });
const waitingNotice = (page: Page) =>
  page.getByRole("status").filter({ hasText: "muss dich noch bestätigen" });
const newEntry = (page: Page) =>
  page.getByRole("button", { name: "Neu", exact: true }).filter({ visible: true });
/** Jonas or Anna confirms whom they invited; the members page loads anew when it is opened */
const confirm = async (page: Page, name: string) => {
  await goInApp(page, "/entries");
  await goInApp(page, "/members");
  const row = page.getByRole("list", { name: "Mitglieder" }).getByRole("listitem").filter({
    hasText: name,
  });
  await row.getByRole("button", { name: "Bestätigen" }).click();
  await expect(row).toContainText("Bestätigt");
};
/** A mark in the page that a reload would lose */
const mark = (page: Page) => page.evaluate(() => Object.assign(window, { sameLoad: true }));
const marked = (page: Page) =>
  page.evaluate(() => (window as { sameLoad?: boolean }).sameLoad === true);

test.describe("first start", { tag: "@phone" }, () => {
  test("the owner's empty list shows three first steps, each leads to its page", async ({
    page,
  }) => {
    await setUpCompany(page);
    await expect(heading(page, "Alle Einträge")).toBeVisible();
    const steps = firstSteps(page);
    await expect(steps.getByRole("listitem")).toHaveCount(3);
    await expect(page.getByText("Keine Einträge")).toHaveCount(0);
    await axe(page);

    await steps.getByRole("link", { name: /Team einladen/ }).click();
    await expect(heading(page, "Mitglieder")).toBeVisible();
    await expect(page.getByRole("button", { name: "Einladen" })).toBeVisible();
    await goInApp(page, "/entries");

    await steps
      .getByRole("link", { name: /Aus einem anderen Passwortmanager importieren/ })
      .click();
    await expect(heading(page, "Importieren")).toBeVisible();
    await goInApp(page, "/entries");

    await steps.getByRole("button", { name: /Ersten Eintrag anlegen/ }).click();
    const form = page.getByRole("form", { name: "Neuer Eintrag" });
    await form.getByLabel("Titel").fill("Großhandel Portal");
    await form.getByRole("button", { name: "Speichern" }).click();
    await expect(heading(page, "Großhandel Portal")).toBeVisible();

    // With an entry the steps are gone, also where the list filters it away
    await goInApp(page, "/entries");
    await expect(
      page.getByRole("listbox", { name: "Alle Einträge" }).getByRole("option"),
    ).toContainText(["Großhandel Portal"]);
    await expect(steps).toHaveCount(0);
    await goInApp(page, "/favorites");
    await expect(page.getByText("Keine Einträge")).toBeVisible();
    await expect(steps).toHaveCount(0);
  });

  test("someone invited reads who has to confirm them; the notice goes without a reload", async ({
    page,
    browser,
  }, info) => {
    // Two people wait here, and a waiting client asks only every ten seconds
    test.setTimeout(120_000);
    const onPhone = async (device: Page) => {
      if (info.project.name === "phone") await device.setViewportSize({ width: 412, height: 839 });
    };
    await setUpCompany(page);
    const anna = await personJoins(page, browser, "Anna", "Anna Heizung Bad Fliese", {
      confirm: false,
      onKit: onPhone,
    });
    // Jonas signed his name at the setup (#178), so the notice names him; no first steps, no „Neu“
    await expect(waitingNotice(anna)).toHaveText(`Jonas Krüger muss dich noch bestätigen.${THEN}`);
    await expect(newEntry(anna)).toHaveCount(0);
    await expect(firstSteps(anna)).toHaveCount(0);
    await axe(anna);

    await mark(anna);
    await confirm(page, "Anna");
    await expect(waitingNotice(anna)).toHaveCount(0, { timeout: 30_000 });
    // Her personal vault is there now, so she can write
    await expect(newEntry(anna)).toBeVisible({ timeout: 30_000 });
    expect(await marked(anna)).toBe(true);

    // Anna, now an admin with a name, invites Max: his notice names her
    await page.getByLabel("Rolle von Anna").selectOption("admin");
    await expect(page.getByLabel("Rolle von Anna")).toHaveValue("admin");
    await goInApp(anna, "/members");
    await expect(anna.getByRole("button", { name: "Einladen" })).toBeVisible();
    const max = await personJoins(anna, browser, "Max", "Max Werkstatt Rohr Zange", {
      confirm: false,
      onKit: onPhone,
    });
    await expect(waitingNotice(max)).toHaveText(`Anna muss dich noch bestätigen.${THEN}`);
    await mark(max);
    await confirm(anna, "Max");
    await expect(waitingNotice(max)).toHaveCount(0, { timeout: 30_000 });
    await expect(newEntry(max)).toBeVisible({ timeout: 30_000 });
    expect(await marked(max)).toBe(true);
  });
});

test("the first steps are reached with the keyboard, in their order", async ({ page }) => {
  await setUpCompany(page);
  const steps = firstSteps(page);
  await expect(steps.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("searchbox", { name: "Einträge durchsuchen" }).focus();
  await page.keyboard.press("Tab");
  await expect(steps.getByRole("button", { name: /Ersten Eintrag anlegen/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(steps.getByRole("link", { name: /importieren/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(steps.getByRole("link", { name: /Team einladen/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(heading(page, "Mitglieder")).toBeVisible();
});
