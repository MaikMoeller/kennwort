/**
 * #274: from every open vault one click leads to its people and rights, from there one click to its
 * entries, and the browser's back button returns to the vault and the link one came from.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test, unlock } from "./account.ts";
import { addVaultMembers, annaJoins, createVault, openVaults, selectVault } from "./company.ts";
import { goInApp, unique } from "./entries.ts";

test.use({ locale: "de-DE" });

const WIDTHS = [
  [360, 780],
  [768, 1024],
  [1280, 800],
] as const;

const access = (page: Page) => page.getByRole("link", { name: /^Zugriff · \d+: wer .+ sieht$/ });
const toEntries = (page: Page) => page.getByRole("link", { name: /^\d+ Einträge? in .+ öffnen$/ });
const vaultHeading = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
const listHeading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const pathOf = (url: string) => new URL(url).pathname;

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" "))}`)).toEqual([]);
};

test.describe("a vault's entries and its people", { tag: "@phone" }, () => {
  test("lead to each other from every kind of vault, at the same place", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    // Read only: Anna manages it, Jonas reads
    await openVaults(anna);
    const wages = await createVault(anna, "Lohn");
    await selectVault(anna, "Lohn");
    await addVaultMembers(anna, ["Jonas Krüger"], "Lesen");
    await expect(anna.getByRole("region", { name: "Lesen", exact: true })).toContainText("Jonas");
    // Shared, and one nobody else is in yet; both without entries
    await openVaults(page);
    const tablets = await createVault(page, "Baustellen-Tablets");
    await selectVault(page, "Baustellen-Tablets");
    await addVaultMembers(page, ["Anna"], "Lesen");
    await expect(page.getByRole("region", { name: "Lesen", exact: true })).toContainText("Anna");
    await openVaults(page);
    const lager = await createVault(page, "Lager");
    await selectVault(page, "Persönlich");
    await toEntries(page).click();
    const kinds = [
      { name: "Persönlich", path: pathOf(page.url()), people: 1 },
      { name: "Baustellen-Tablets", path: pathOf(tablets), people: 2 },
      { name: "Lager", path: pathOf(lager), people: 1 },
      { name: "Lohn", path: pathOf(wages), people: 2 },
    ];
    for (const [width, height] of WIDTHS) {
      await page.setViewportSize({ width, height });
      const places: string[] = [];
      for (const { name, path, people } of kinds) {
        await goInApp(page, path);
        await expect(listHeading(page, name)).toBeVisible();
        await expect(access(page)).toHaveText(`Zugriff · ${people}`);
        const box = await access(page).boundingBox();
        places.push(`${Math.round(box?.x ?? 0)} ${Math.round(box?.y ?? 0)}`);
        if (width < 768) expect(box?.height).toBeGreaterThanOrEqual(44);
        // It takes nothing from the title, whose room #281 is about
        const title = await listHeading(page, name).boundingBox();
        expect((title?.y ?? 0) + (title?.height ?? 0)).toBeLessThanOrEqual(box?.y ?? 0);

        await access(page).click();
        await expect(page).toHaveURL(new RegExp(`${path}/access$`));
        await expect(vaultHeading(page, name)).toBeVisible();
        const back = await toEntries(page).boundingBox();
        if (width < 768) expect(back?.height).toBeGreaterThanOrEqual(44);
        await toEntries(page).click();
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(listHeading(page, name)).toBeVisible();
      }
      // The number's digits may differ by a pixel in width; the place is the same
      const xs = places.map((place) => Number(place.split(" ")[0]));
      expect(Math.max(...xs) - Math.min(...xs), places.join(", ")).toBeLessThanOrEqual(3);
      expect(new Set(places.map((place) => place.split(" ")[1])).size).toBe(1);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
    }
  });

  test("the back button returns to the vault and the link one came from", async ({
    page,
    open,
  }) => {
    await open("/entries");
    await openVaults(page);
    await createVault(page, unique("Büro"));
    const second = unique("Werkstatt");
    await createVault(page, second);
    // Not the first of the list, which the page shows without a choice
    await selectVault(page, second);
    await toEntries(page).focus();
    await page.keyboard.press("Enter");
    await expect(listHeading(page, second)).toBeVisible();
    await access(page).focus();
    await page.keyboard.press("Enter");
    await expect(vaultHeading(page, second)).toBeVisible();

    await page.goBack();
    await expect(listHeading(page, second)).toBeVisible();
    await expect(access(page)).toBeFocused();
    await page.goBack();
    await expect(vaultHeading(page, second)).toBeVisible();
    await expect(toEntries(page)).toBeFocused();
    await axe(page);
  });

  test("a vault one has no access to says so, as its entries do, and nothing else shows first", async ({
    page,
    browser,
  }) => {
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await openVaults(page);
    const link = await createVault(page, "Büro");
    // Notes the list of vaults, also when it shows only for a moment
    await anna.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('nav[aria-label="Tresore"]'))
          document.documentElement.dataset.listed = "yes";
      }).observe(document, { childList: true, subtree: true });
    });
    const unknown = `${new URL(link).origin}/vaults/${"A".repeat(22)}`;
    for (const address of [
      `${link}/access`,
      `${unknown}/access`,
      `${new URL(link).origin}/vaults/x/access`,
    ]) {
      await anna.goto(address);
      await unlock(anna, "Anna Heizung Bad Fliese");
      await expect(listHeading(anna, "Kein Zugriff")).toBeVisible();
      await expect(anna.locator("html"), address).not.toHaveAttribute("data-listed");
    }
    // The observer does see the list where it belongs
    await openVaults(anna);
    await expect(anna.locator("html")).toHaveAttribute("data-listed", "yes");
    await anna.goto(`${link}/access`);
    await unlock(anna, "Anna Heizung Bad Fliese");
    await anna.getByRole("button", { name: "Zugriff anfragen" }).click();
    await expect(anna.getByRole("main").getByRole("status")).toContainText("bei den Verwaltern");
    await axe(anna);
  });

  test("the back button closes what is open for the vault it leaves", async ({ page, open }) => {
    await open("/entries");
    await openVaults(page);
    const first = unique("Büro");
    const second = unique("Werkstatt");
    await createVault(page, first);
    await createVault(page, second);
    await selectVault(page, first);
    await selectVault(page, second);
    const add = page.getByRole("button", { name: "Personen hinzufügen" });
    const phone = await add.isVisible();
    if (phone) await add.click();
    else {
      await page.getByRole("button", { name: `Weitere Aktionen für ${second}` }).click();
      await page.getByRole("menuitem", { name: "Umbenennen" }).click();
    }
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The page takes clicks again, on the vault that was open before
    await selectVault(page, first);
    // „Neuer Tresor“ too; on a phone it opens from the list
    if (phone) await page.getByRole("button", { name: "Zurück zu den Tresoren" }).click();
    await page.getByRole("button", { name: "Neuer Tresor" }).click();
    await expect(page.getByRole("dialog", { name: "Neuer Tresor" })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a deleted vault's address says it is gone and never shows another vault", async ({
    page,
  }) => {
    await setUpCompany(page);
    await openVaults(page);
    await createVault(page, "Archiv");
    const gone = await createVault(page, "Büro");
    await selectVault(page, "Büro");
    await page.getByRole("button", { name: "Weitere Aktionen für Büro" }).click();
    await page.getByRole("menuitem", { name: "Tresor löschen …" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel(/Zur Bestätigung/).fill("Büro");
    await dialog.getByRole("button", { name: "Endgültig löschen" }).click();
    await expect(dialog).toBeHidden();
    const note = page.getByText("Diesen Tresor gibt es nicht mehr.");
    const all = page.getByRole("main").getByRole("link", { name: "Alle Tresore" });
    // At once, on the page it was deleted on
    await expect(note).toBeVisible();
    await expect(vaultHeading(page, "Archiv")).toHaveCount(0);
    for (const path of [pathOf(gone), `${pathOf(gone)}/access`]) {
      await goInApp(page, "/entries");
      await goInApp(page, path);
      await expect(note).toBeVisible();
      await expect(vaultHeading(page, "Archiv")).toHaveCount(0);
      await expect(page.getByRole("combobox", { name: "Person hinzufügen" })).toHaveCount(0);
      expect((await all.boundingBox())?.height).toBeGreaterThanOrEqual(
        (page.viewportSize()?.width ?? 0) < 768 ? 44 : 24,
      );
      await axe(page);
    }
    await all.click();
    await expect(page).toHaveURL(/\/vaults$/);
    await expect(page.getByRole("navigation", { name: "Tresore" })).toContainText("Archiv");
  });

  test("a vault that goes away while it is on screen does not give way to another", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Archiv");
    await createVault(page, "Büro");
    for (const name of ["Archiv", "Büro"]) {
      await selectVault(page, name);
      await addVaultMembers(page, ["Anna"], "Verwalten");
      await expect(page.getByRole("region", { name: "Verwalten", exact: true })).toContainText(
        "Anna",
      );
    }
    // Wide enough for the first vault to show without a choice, at the address without an ID
    await anna.setViewportSize({ width: 1280, height: 800 });
    await openVaults(anna);
    await expect(anna).toHaveURL(/\/vaults$/);
    const shown = anna.getByRole("main").getByRole("heading", { level: 2 }).first();
    await expect(shown).toHaveText(/^(Archiv|Büro)$/);
    const name = (await shown.textContent()) ?? "";
    const other = name === "Archiv" ? "Büro" : "Archiv";
    await selectVault(page, name);
    await page.getByRole("button", { name: `Weitere Aktionen für ${name}` }).click();
    await page.getByRole("menuitem", { name: "Tresor löschen …" }).click();
    const dialog = page.getByRole("alertdialog");
    await dialog.getByLabel(/Zur Bestätigung/).fill(name);
    await dialog.getByRole("button", { name: "Endgültig löschen" }).click();
    await expect(dialog).toBeHidden();
    await expect(anna.getByRole("navigation", { name: "Tresore" })).not.toContainText(name, {
      timeout: 15_000,
    });
    await expect(anna.getByText("Diesen Tresor gibt es nicht mehr.")).toBeVisible();
    await expect(vaultHeading(anna, other)).toHaveCount(0);
    await selectVault(anna, other);
  });

  test("people picked for the vault on screen stay when it is clicked in the list", async ({
    page,
    browser,
  }) => {
    // Where the first vault shows without a choice; the phone shows the list there
    await page.setViewportSize({ width: 1280, height: 800 });
    await setUpCompany(page);
    await annaJoins(page, browser);
    await openVaults(page);
    await createVault(page, "Archiv");
    await expect(vaultHeading(page, "Archiv")).toBeVisible();
    await page.getByRole("combobox", { name: "Person hinzufügen" }).fill("Anna");
    await page.getByRole("option", { name: /Anna/ }).click();
    const add = page.getByRole("button", { name: "Hinzufügen", exact: true });
    await expect(add).toBeEnabled();
    await selectVault(page, "Archiv");
    await expect(page).toHaveURL(/\/access$/);
    await expect(add).toBeEnabled();
  });
});
