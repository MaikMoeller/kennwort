import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { test } from "./account.ts";
import { createVault, openVaults } from "./company.ts";
import { addEntry, goInApp, unique } from "./entries.ts";

// K-302: every page opens on the desktop and on a phone, in light and dark, and axe finds nothing
test.use({ locale: "de-DE" });

const pages = [
  { path: "/entries", title: "Alle Einträge" },
  { path: "/favorites", title: "Favoriten" },
  { path: "/to-change", title: "Zum Ändern" },
  { path: "/generator", title: "Generator" },
  { path: "/settings", title: "Einstellungen" },
  { path: "/nope", title: "Diese Seite gibt es nicht" },
];

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};

test.describe("every page", { tag: "@phone" }, () => {
  for (const scheme of ["light", "dark"] as const)
    for (const { path, title } of pages)
      test(`${path} opens in ${scheme} and axe finds nothing`, async ({ page, open }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await open(path);
        await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
        await axe(page);
      });
});

// A vault of the company, not one of the demo's (#178)
test.describe("a vault", { tag: "@phone" }, () => {
  for (const scheme of ["light", "dark"] as const)
    test(`opens in ${scheme} and axe finds nothing`, async ({ page, open }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open("/vaults");
      const name = unique("Büro");
      const { pathname } = new URL(await createVault(page, name));
      await goInApp(page, pathname);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      await axe(page);
    });
});

test.describe("an entry", { tag: "@phone" }, () => {
  for (const scheme of ["light", "dark"] as const)
    test(`opens in ${scheme} and axe finds nothing`, async ({ page, open }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open("/entries");
      const title = unique("Sparkasse");
      await addEntry(page, {
        title,
        username: "jonas",
        password: "Weber-2026!",
        website: "https://sparkasse.de",
      });
      await axe(page);
    });
});

test("the desktop shows rail, sidebar, list and detail side by side", async ({ page, open }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open("/entries");
  const first = unique("A Sparkasse");
  await addEntry(page, { title: unique("B Tablet") });
  await addEntry(page, { title: first });
  await expect(page.getByRole("navigation", { name: "Hauptnavigation" }).first()).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Bereiche" })).toBeVisible();
  await expect(page.getByRole("listbox", { name: "Alle Einträge" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: first })).toBeVisible();
  const at = page.url();
  await page.getByRole("listbox", { name: "Alle Einträge" }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page).not.toHaveURL(at);
  await expect(page).toHaveURL(/\/entries\/[\w-]{22}$/);
  await page.getByRole("link", { name: "Zum Ändern" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Zum Ändern" })).toBeVisible();
});

// #250: from md to lg there is no sidebar, so the list carries the phone's filters there
test("a tablet opens a single vault and the favorites", async ({ page, open }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await open("/entries");
  const vault = unique("Baustellen");
  await openVaults(page);
  const vaultUrl = await createVault(page, vault);
  await goInApp(page, "/entries");
  const own = unique("Sparkasse");
  await addEntry(page, { title: own });
  const shared = unique("Tablet");
  await addEntry(page, { title: shared, vault });
  const star = page.getByRole("button", { name: "Favorit" });
  await star.click();
  await expect(star).toHaveAttribute("aria-pressed", "true");

  const sidebar = page.getByRole("complementary", { name: "Bereiche" });
  const filters = page.getByRole("navigation", { name: "Filter" });
  const choice = filters.getByLabel("Tresor");
  for (const width of [768, 1023]) {
    await page.setViewportSize({ width, height: 1024 });
    await goInApp(page, "/entries");
    await expect(sidebar).toBeHidden();

    await filters.getByRole("link", { name: "Favoriten" }).click();
    const favorites = page.getByRole("listbox", { name: "Favoriten" });
    await expect(favorites.getByRole("option", { name: new RegExp(shared) })).toBeVisible();
    await expect(favorites.getByRole("option", { name: new RegExp(own) })).toHaveCount(0);

    await choice.selectOption({ label: vault });
    await expect(page).toHaveURL(vaultUrl);
    await expect(page.getByRole("heading", { level: 1, name: vault })).toBeVisible();
    await expect(page.getByRole("listbox", { name: vault }).getByRole("option")).toHaveCount(1);

    // A tablet is tapped: every filter is at least 44 px high (DESIGN.md)
    for (const target of [...(await filters.getByRole("link").all()), choice])
      expect((await target.boundingBox())?.height, `${width}px`).toBeGreaterThanOrEqual(44);
  }

  await page.setViewportSize({ width: 768, height: 1024 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // axe would measure the colors halfway through their fade (transition-colors)
    await page.evaluate(() => Promise.all(document.getAnimations().map((fade) => fade.finished)));
    await axe(page);
  }
  // The security overview has no sidebar here, so it links back to the entries
  await filters.getByRole("link", { name: "Sicherheit" }).click();
  // Exact: findings of the worker's other tests may say „Steht in 2 Einträgen“
  await page.getByRole("main").getByRole("link", { name: "Einträge", exact: true }).click();
  await expect(choice).toBeVisible();

  // From lg the sidebar has these ways, not the list
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(sidebar).toBeVisible();
  await expect(filters).toBeHidden();
});

// #250: on a tablet the list stays beside the editor, so its selection must not run ahead of a
// change of page that "Weiter bearbeiten" stops
test("a tablet keeps the chosen vault true while unsaved changes are kept", async ({
  page,
  open,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await open("/entries");
  await addEntry(page, { title: unique("Router") });
  await page.getByRole("button", { name: "Bearbeiten" }).click();
  const form = page.getByRole("form", { name: "Eintrag bearbeiten" });
  await form.getByLabel("Titel").fill(unique("Router neu"));
  const choice = page.getByRole("navigation", { name: "Filter" }).getByLabel("Tresor");
  const ask = page.getByRole("dialog", { name: "Änderungen verwerfen?" });

  await choice.selectOption({ label: "Persönlich" });
  await ask.getByRole("button", { name: "Weiter bearbeiten" }).click();
  await expect(form).toBeVisible();
  await expect(choice).toHaveValue("");

  await choice.selectOption({ label: "Persönlich" });
  await ask.getByRole("button", { name: "Verwerfen" }).click();
  await expect(page).toHaveURL(/\/vaults\/[^/]+$/);
  await expect(choice.locator("option:checked")).toHaveText("Persönlich");
});

test("a phone shows one screen at a time with the tab bar @phone", async ({ page, open }) => {
  // A phone's width in both projects, so the desktop run checks the narrow layout too
  await page.setViewportSize({ width: 412, height: 839 });
  await open("/entries");
  await expect(page.getByRole("complementary", { name: "Bereiche" })).toBeHidden();
  const title = unique("Sparkasse");
  const id = await addEntry(page, { title });
  await page.getByRole("link", { name: "Zurück" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Alle Einträge" })).toBeVisible();
  await page.getByRole("option", { name: new RegExp(title) }).click();
  await expect(page).toHaveURL(new RegExp(`/entries/${id}$`));
  await expect(page.getByRole("listbox", { name: "Alle Einträge" })).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await page.getByRole("link", { name: "Zurück" }).click();
  // The worker's account keeps the entries of other tests, so its count is theirs too (K-306 part
  // 5); with nothing to change the chip carries no number (issue 199)
  await page.getByRole("link", { name: /^Zum Ändern( · [1-9]\d*)?$/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Zum Ändern" })).toBeVisible();
  const tabs = page.getByRole("navigation", { name: "Hauptnavigation" });
  await tabs.getByRole("link", { name: "Einstellungen" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeVisible();
  await page.getByRole("radio", { name: "Dunkel" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});

test("switching the language in the settings changes the texts", async ({ page, open }) => {
  await open("/settings");
  await page.getByRole("radio", { name: "English" }).check();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
});
