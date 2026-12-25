/**
 * The phone (#191): the list narrows to a vault and every row names its vault; every tab shows its
 * whole name (#250); locking is one tap away on every page; members, the offline notice and the monthly report show everything at 360
 * and 390 px; the keyboard hint of the editor shows only where there is a keyboard.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { createVault, openVaults, personJoins } from "./company.ts";
import { goInApp, unique } from "./entries.ts";

test.use({ locale: "de-DE" });

const WIDTHS = [360, 390] as const;
type Box = { x: number; y: number; width: number; height: number };
const boxOf = async (locator: Locator): Promise<Box> => {
  await expect(locator).toBeVisible();
  return (await locator.boundingBox()) as Box;
};
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
/** Inside the screen from left to right: nothing cut off, nothing to scroll sideways for */
const expectInWidth = (box: Box, width: number) => {
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
};
const expectNoSidewaysScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
/** What a tap in the middle of the element would hit is the element itself */
const expectTappable = async (locator: Locator) =>
  expect(
    await locator.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const hit = document.elementFromPoint(x + width / 2, y + height / 2);
      return hit !== null && el.contains(hit);
    }),
  ).toBe(true);

const addIn = async (page: Page, vault: string, title: string, password = "Weber-2026!") => {
  await goInApp(page, "/entries");
  await page.getByRole("button", { name: "Neu", exact: true }).click();
  const form = page.getByRole("form", { name: "Neuer Eintrag" });
  await form.getByLabel("Tresor").selectOption({ label: vault });
  await form.getByLabel("Titel").fill(title);
  await form.getByLabel("Benutzername").fill("jonas");
  await form.getByLabel("Passwort", { exact: true }).fill(password);
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  return new URL(page.url()).pathname.split("/").pop() ?? "";
};

test.describe("the phone", { tag: "@phone" }, () => {
  test("narrows the list to a vault, and every row names its vault", async ({ page, open }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open("/entries");
    const office = unique("Büro");
    await openVaults(page);
    const vaultUrl = await createVault(page, office);
    const own = unique("Sparkasse");
    const shared = unique("Stadtwerke");
    await addIn(page, "Persönlich", own);
    await addIn(page, office, shared);
    await goInApp(page, "/entries");
    const options = page.getByRole("listbox", { name: "Alle Einträge" }).getByRole("option");
    await expect(options.filter({ hasText: own })).toContainText("Persönlich");
    await expect(options.filter({ hasText: shared })).toContainText(office);

    const filters = page.getByRole("navigation", { name: "Filter" });
    await filters.getByLabel("Tresor").selectOption({ label: office });
    await expect(page).toHaveURL(vaultUrl);
    await expect(page.getByRole("heading", { level: 1, name: office })).toBeVisible();
    const narrowed = page.getByRole("listbox", { name: office }).getByRole("option");
    await expect(narrowed).toHaveCount(1);
    await expect(narrowed).toContainText(shared);
    await expect(narrowed).toContainText(office);
    expect((await boxOf(filters.getByLabel("Tresor"))).height).toBeGreaterThanOrEqual(44);
    // Chosen, the selection is on like a chip: another surface than with all vaults
    const surface = () =>
      filters.getByLabel("Tresor").evaluate((el) => getComputedStyle(el).backgroundColor);
    const chosenSurface = await surface();

    await filters.getByLabel("Tresor").selectOption({ label: "Alle Tresore" });
    await expect(page).toHaveURL(/\/entries$/);
    expect(await surface()).not.toBe(chosenSurface);
    await expect(options.filter({ hasText: own })).toBeVisible();
    await expect(options.filter({ hasText: shared })).toBeVisible();
  });

  test("keeps the list inside the screen with a long vault name at 360 and 390 px", async ({
    page,
    open,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open("/entries");
    // A vault's name may have 100 characters; the selection is as wide as its longest option
    const long = unique("Kunden-Zugänge Heizung Sanitär Lüftung Nord-West");
    await openVaults(page);
    await createVault(page, long);
    await goInApp(page, "/entries");
    const choice = page.getByRole("navigation", { name: "Filter" }).getByLabel("Tresor");
    for (const chosen of ["Alle Tresore", long]) {
      await choice.selectOption({ label: chosen });
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 844 });
        expectInWidth(await boxOf(choice), width);
        expectInWidth(await boxOf(page.getByRole("button", { name: "Neu", exact: true })), width);
        expectInWidth(await boxOf(page.getByRole("searchbox")), width);
        await expectTappable(choice);
        await expectNoSidewaysScroll(page);
      }
    }
  });

  test("shows every tab's name whole at 360 px", async ({ page, open }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await open("/entries");
    const tabs = page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link");
    await expect(tabs).toHaveText(["Einträge", "Generator", "Links", "Team", "Einstellungen"]);
    await page.evaluate(() => document.fonts.ready);
    for (const tab of await tabs.all()) {
      const box = await boxOf(tab);
      expectInWidth(box, 360);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      // A column narrower than the name would let it reach into its neighbors
      const label = tab.locator("span");
      const name = await boxOf(label);
      expect(name.x).toBeGreaterThanOrEqual(box.x);
      expect(name.x + name.width).toBeLessThanOrEqual(box.x + box.width);
      // Cut off with an ellipsis, the name would be wider than its own box
      expect(
        await label.evaluate((el) => el.scrollWidth <= el.clientWidth),
        (await label.textContent()) ?? "",
      ).toBe(true);
    }
    await expectNoSidewaysScroll(page);
  });

  test("keeps the tabs equally wide, unless a name needs more", async ({ page, open }) => {
    await page.setViewportSize({ width: 412, height: 839 });
    await open("/entries");
    const tabs = page.getByRole("navigation", { name: "Hauptnavigation" }).getByRole("link");
    await expect(tabs).toHaveCount(5);
    await page.evaluate(() => document.fonts.ready);
    const widths = async () =>
      Promise.all((await tabs.all()).map(async (tab) => Math.round((await boxOf(tab)).width)));
    // At 412 px every name fits into a fifth, 82.4 px
    expect(await widths()).toEqual([82, 82, 82, 82, 82]);
    // At 360 px „Einstellungen“ may need more than a fifth: the other four share the rest alike
    await page.setViewportSize({ width: 360, height: 780 });
    const [first = 0, second, third, fourth, settings = 0] = await widths();
    expect([second, third, fourth]).toEqual([first, first, first]);
    expect(settings).toBeGreaterThanOrEqual(first);
  });

  // #325: by the button itself, not by a class at each one
  test("gives every button of an entry and the lock screen 44 px, and a long title two lines", async ({
    page,
    open,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await open("/entries");
    const title = unique("Großhandel Sanitär und Heizung");
    await addIn(page, "Persönlich", title);
    const main = page.getByRole("main");
    // Again if need be: right after saving, a sync may make the entry's pane anew
    await expect(async () => {
      for (const name of ["Favorit", "Bearbeiten", "Weitere Aktionen", "Passwort kopieren"]) {
        const box = await boxOf(main.getByRole("button", { name, exact: true }));
        expect(box.width, name).toBeGreaterThanOrEqual(44);
        expect(box.height, name).toBeGreaterThanOrEqual(44);
        expectInWidth(box, 360);
      }
    }).toPass({ timeout: 10_000 });
    const heading = page.getByRole("heading", { level: 1, name: title });
    const whole = await heading.evaluate((el) => el.scrollHeight <= el.clientHeight + 1);
    expect(whole).toBe(true);
    expect((await boxOf(heading)).height).toBeGreaterThan(40);
    await page.getByRole("button", { name: "Sperren", exact: true }).click();
    for (const name of ["Entsperren", "Passphrase vergessen?"]) {
      const box = await boxOf(page.getByRole("button", { name, exact: true }));
      expect(box.height, name).toBeGreaterThanOrEqual(44);
    }
  });

  test("locks with one tap from every page, the target at least 44 px", async ({ page, open }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await open("/entries");
    const id = await addIn(page, "Persönlich", unique("Router"));
    const lock = page.getByRole("button", { name: "Sperren", exact: true });
    const paths = [
      "/entries",
      `/entries/${id}`,
      "/favorites",
      "/security",
      "/generator",
      "/links",
      "/members",
      "/vaults",
      "/notifications",
      "/settings",
      "/import",
      "/export",
      "/audit",
      "/emergency",
      "/companies",
      "/privacy",
      "/renew",
      "/nope",
    ];
    for (const path of paths) {
      await goInApp(page, path);
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      const box = await boxOf(lock);
      expect(box.width, path).toBeGreaterThanOrEqual(44);
      expect(box.height, path).toBeGreaterThanOrEqual(44);
      expectInWidth(box, 360);
      await expectTappable(lock);
    }
    // The editor has the screen of its own; the lock stays above it
    await goInApp(page, `/entries/${id}`);
    await page.getByRole("button", { name: "Bearbeiten" }).click();
    await expect(page.getByRole("form", { name: "Eintrag bearbeiten" })).toBeVisible();
    await expectTappable(lock);
    // No red „Gefahrenzone“ for a harmless button any more
    await goInApp(page, "/settings");
    await expect(page.getByRole("tab", { name: "Allgemein" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Gefahrenzone" })).toHaveCount(0);
    await lock.click();
    await expect(page.getByRole("heading", { name: "Kennwort ist gesperrt" })).toBeVisible();
  });

  test("shows the members without anything overlapping at 360 and 390 px", async ({
    page,
    browser,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await setUpCompany(page);
    // Mehmet joined but nobody confirmed him: his row carries the mark „Name unbestätigt“
    await personJoins(page, browser, "Mehmet", "Mehmet Lager Regal Palette", { confirm: false });
    await personJoins(page, browser, "Anna", "Anna Heizung Bad Fliese");
    const rows = page.getByRole("list", { name: "Mitglieder" }).getByRole("listitem");
    const jonas = rows.first();
    const anna = rows.filter({ hasText: "Anna" });
    const mehmet = rows.filter({ hasText: "Mehmet" });
    const signName = jonas.getByRole("button", { name: "Namen von Jonas Krüger ändern" });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      const ownerParts = [
        jonas.getByText("Du", { exact: true }),
        jonas.getByText("Bestätigt", { exact: true }),
        // Signed at the setup (#178), and the way to change it
        jonas.getByText("Jonas Krüger", { exact: true }),
        signName,
        jonas.getByText("Inhaber"),
      ];
      const annaParts = [
        anna.getByText("Anna", { exact: true }),
        anna.getByText("Bestätigt", { exact: true }),
        anna.getByRole("button", { name: "Namen von Anna ändern" }),
        anna.getByRole("combobox", { name: "Rolle von Anna" }),
        anna.getByRole("button", { name: "Anna aus der Firma entfernen" }),
      ];
      const mehmetParts = [
        mehmet.getByText("Mehmet", { exact: true }),
        mehmet.getByText("Name unbestätigt", { exact: true }),
        ...(await mehmet.getByRole("button").all()),
      ];
      expect(mehmetParts.length).toBeGreaterThan(2);
      for (const parts of [ownerParts, annaParts, mehmetParts]) {
        const boxes = await Promise.all(parts.map(boxOf));
        for (const box of boxes) expectInWidth(box, width);
        for (const [i, a] of boxes.entries())
          for (const b of boxes.slice(i + 1)) expect(overlap(a, b), `${width}px`).toBe(false);
      }
      for (const part of [...annaParts.slice(2), ...mehmetParts.slice(2), signName])
        await expectTappable(part);
      await expectNoSidewaysScroll(page);
    }
  });

  test("keeps „Abbrechen“ and „Speichern“ free of the offline notice at 360 and 390 px", async ({
    page,
    open,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open("/entries");
    const title = unique("Telekom");
    await addIn(page, "Persönlich", title);
    await page.getByRole("button", { name: "Bearbeiten" }).click();
    const form = page.getByRole("form", { name: "Eintrag bearbeiten" });
    // The connection goes while the form is open: the save fails, the app says it is offline
    await page.route("**/api/**", (route) => route.abort());
    await form.getByLabel("Titel").fill(`${title} neu`);
    await form.getByRole("button", { name: "Speichern" }).click();
    const notice = page.getByRole("status").filter({ hasText: "Offline – nur lesen." });
    await expect(notice.locator("> *")).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      const noticeBox = await boxOf(notice.locator("> *"));
      expectInWidth(noticeBox, width);
      await expect(notice).toContainText("Änderungen gehen erst wieder mit Verbindung.");
      for (const name of ["Abbrechen", "Speichern"]) {
        const button = form.getByRole("button", { name });
        expect(overlap(noticeBox, await boxOf(button)), `${name} at ${width}px`).toBe(false);
        await expectTappable(button);
      }
      const tabs = page.getByRole("navigation", { name: "Hauptnavigation" }).last();
      expect(overlap(noticeBox, await boxOf(tabs))).toBe(false);
      await expectNoSidewaysScroll(page);
    }
  });

  test("shows every count of the monthly report at 360 and 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setUpCompany(page);
    await addIn(page, "Persönlich", "Mail info@", "sommer2019");
    await goInApp(page, "/security");
    const report = page.getByRole("region", { name: /^Monatsbericht / });
    await expect(report).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 844 });
      const vault = report.getByRole("listitem").filter({ hasText: "Persönlich" });
      const counts = [
        ["Einträge", "1"],
        ["Schwach", "1"],
        ["Mehrfach verwendet", "0"],
        ["In Datenlecks", "nicht geprüft"],
        ["Nach Austritt zu ändern", "0"],
      ] as const;
      for (const [term, value] of counts) {
        const label = vault.getByRole("term").filter({ hasText: term });
        expectInWidth(await boxOf(label), width);
        const number = label.locator("xpath=following-sibling::dd[1]");
        await expect(number).toHaveText(value);
        expectInWidth(await boxOf(number), width);
      }
      // Nothing inside the report is wider than its box: no column to scroll to
      expect(
        await report.evaluate((card) =>
          [card, ...card.querySelectorAll("*")].every((el) => el.scrollWidth <= el.clientWidth + 1),
        ),
      ).toBe(true);
      await expectNoSidewaysScroll(page);
    }
  });

  test("shows the editor's keyboard hint only where there is a keyboard", async ({
    page,
    open,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open("/entries");
    await page.getByRole("button", { name: "Neu", exact: true }).click();
    const form = page.getByRole("form", { name: "Neuer Eintrag" });
    await expect(form.getByRole("heading", { level: 1, name: "Neuer Eintrag" })).toBeVisible();
    const hint = form.getByText("Esc bricht ab, Strg+Enter speichert.");
    await expect(hint).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(hint).toBeVisible();
  });
});
