import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { newDevice, setUpCompany, test, unlock } from "./account.ts";
import { addEntry, goInApp } from "./entries.ts";
import { LEAKED_COUNT, LEAKED_PASSWORD } from "./pwned.ts";

// K-603: „Sicherheit“ – weak, reused and leaked passwords, the leak check off until switched on,
// and „Jetzt ändern“ to the site's well-known address. The e2e server asks the stand-in of
// e2e/pwned-server.ts, never the real service.
test.use({ locale: "de-DE" });

const visible = (page: Page, role: "link" | "button", name: string | RegExp) =>
  page.getByRole(role, { name }).filter({ visible: true }).first();
const add = async (page: Page, login: Parameters<typeof addEntry>[1]) => {
  await visible(page, "link", "Einträge").click();
  await addEntry(page, login);
};
const toSecurity = async (page: Page) => {
  await goInApp(page, "/entries");
  await visible(page, "link", "Sicherheit").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sicherheit" })).toBeVisible();
};
const rows = (page: Page) =>
  page.getByRole("list", { name: "Zu ändern", exact: true }).getByRole("listitem");
/** The numbers above the list, which filter it */
const number = (page: Page, name: RegExp) =>
  page.getByRole("group", { name: "Nach Grund filtern" }).getByRole("button", { name });
/** Every request the page makes for a range of the leak check */
const rangeRequests = (page: Page) => {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/pwned/")) asked.push(request.url());
  });
  return asked;
};

const shared = "Heizung-Wasser-Licht-42";

test.describe("security overview", { tag: "@phone" }, () => {
  test("shows a weak, a reused and, once switched on, a leaked password; off, nothing goes out", async ({
    page,
  }) => {
    const asked = rangeRequests(page);
    await setUpCompany(page);
    await add(page, { title: "Router", password: shared, website: "http://192.168.178.1/" });
    await add(page, {
      title: "NAS",
      password: shared,
      website: "https://nas.weber-haustechnik.test/",
    });
    await add(page, { title: "Mail info@", password: "sommer2019", website: "https://mail.test/" });
    await add(page, {
      title: "Großhandel",
      password: LEAKED_PASSWORD,
      website: "https://portal.grosshandel.test/login",
    });
    await toSecurity(page);

    // Every entry once with its reasons, the most urgent first
    await expect(rows(page)).toHaveText([
      /NAS.*Gleiches Passwort wie Router/,
      /Router.*Gleiches Passwort wie NAS/,
      /Mail info@.*Schwach/,
    ]);
    await expect(
      page.getByText("Aus. Ohne dein Einschalten geht keine Anfrage hinaus."),
    ).toBeVisible();
    await expect(number(page, /^In Datenlecks/)).toHaveText("In Datenlecks · nicht geprüft");
    // Off: the page asks for no range, however long it stays open
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
    for (const password of [shared, "sommer2019", LEAKED_PASSWORD])
      await expect(page.locator("body")).not.toContainText(password);

    await page.getByRole("switch", { name: "Passwörter gegen bekannte Datenlecks prüfen" }).check();
    await expect(rows(page).first()).toHaveText(
      new RegExp(`Großhandel.*In Datenlecks gesehen: ${LEAKED_COUNT}`),
    );
    await expect(number(page, /^In Datenlecks/)).toHaveText("In Datenlecks · 1");
    await expect(page.getByText("Geprüft.", { exact: true })).toBeVisible();
    expect(asked.length).toBeGreaterThan(0);
    for (const url of asked) expect(new URL(url).pathname).toMatch(/^\/api\/pwned\/[0-9A-F]{5}$/);
    for (const password of [shared, "sommer2019", LEAKED_PASSWORD])
      await expect(page.locator("body")).not.toContainText(password);
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
  });

  test("„Jetzt ändern“ opens the site's well-known address in a new tab, without opener or referrer", async ({
    page,
    context,
  }) => {
    await context.route("https://nas.weber-haustechnik.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>NAS</title>" }),
    );
    await setUpCompany(page);
    await add(page, {
      title: "NAS",
      password: shared,
      website: "https://nas.weber-haustechnik.test/login",
    });
    await add(page, {
      title: "NAS 2",
      password: shared,
      website: "https://nas.weber-haustechnik.test/",
    });
    await toSecurity(page);

    const opened = context.waitForEvent("page");
    await page.getByRole("link", { name: "NAS: jetzt ändern", exact: true }).click();
    const tab = await opened;
    await tab.waitForLoadState();
    expect(tab.url()).toBe("https://nas.weber-haustechnik.test/.well-known/change-password");
    expect(await tab.evaluate(() => [window.opener, document.referrer])).toEqual([null, ""]);
    await tab.close();
  });

  // #273
  test("the numbers filter by keyboard and announce the result; at 360 px nothing runs over", async ({
    page,
  }) => {
    await setUpCompany(page);
    const long = `Zugang ${"Heizungsanlagensteuerung".repeat(5)}`;
    await add(page, { title: long, password: "sommer2019", website: "https://a.test/" });
    await add(page, { title: "Mail info@", password: "sommer2019", website: "https://mail.test/" });
    await add(page, { title: "Router", password: "herbst2019" });
    await toSecurity(page);
    const result = page.getByRole("region", { name: "Zu ändern" }).getByRole("status");
    await expect(result).toHaveText("3 Einträge");
    const reused = number(page, /^Mehrfach verwendet/);
    await expect(reused).toHaveAttribute("aria-pressed", "false");
    await reused.focus();
    await page.keyboard.press("Space");
    await expect(reused).toHaveAttribute("aria-pressed", "true");
    await expect(reused).toBeFocused();
    await expect(result).toHaveText("Mehrfach verwendet: 2 Einträge");
    await expect(rows(page)).toHaveCount(2);
    if ((page.viewportSize()?.width ?? 0) < 768) {
      await page.setViewportSize({ width: 360, height: 780 });
      const targets = [
        ...(await page
          .getByRole("group", { name: "Nach Grund filtern" })
          .getByRole("button")
          .all()),
        ...(await rows(page).getByRole("link").all()),
      ];
      for (const target of targets) {
        const box = await target.boundingBox();
        expect(box?.height).toBeGreaterThanOrEqual(44);
        expect((box?.x ?? 0) + (box?.width ?? 999)).toBeLessThanOrEqual(360);
      }
      expect(
        await page
          .locator("#main-content")
          .evaluate((main) =>
            [main, ...main.children].every((el) => el.scrollWidth <= el.clientWidth),
          ),
      ).toBe(true);
    }
    // With a font twice as large the labels break instead of leaving the screen (WCAG 1.4.4)
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "200%";
    });
    const width = page.viewportSize()?.width ?? 0;
    for (const button of await page
      .getByRole("region", { name: "Zu ändern" })
      .locator("button, button > span, li > a")
      .all()) {
      const box = await button.boundingBox();
      expect((box?.x ?? 0) + (box?.width ?? 9999)).toBeLessThanOrEqual(width);
    }
    await page.evaluate(() => {
      document.documentElement.style.fontSize = "";
    });
    await number(page, /^Alle/).focus();
    await page.keyboard.press("Enter");
    await expect(rows(page)).toHaveCount(3);
    await expect(result).toHaveText("3 Einträge");
  });

  test("an entry settled on another device leaves the list, and the focus goes to the next row", async ({
    page,
    browser,
  }) => {
    const { device } = await setUpCompany(page);
    await add(page, { title: "Bank", password: "sommer2019" });
    await add(page, { title: "Mail info@", password: "herbst2019" });
    await toSecurity(page);
    await rows(page).first().getByRole("link").first().focus();

    const other = await newDevice(browser);
    await other.addInitScript((kept) => localStorage.setItem("kennwort-device", kept), device);
    await other.goto("/entries");
    await unlock(other);
    await other.getByRole("option", { name: /Bank/ }).click();
    await visible(other, "button", "Bearbeiten").click();
    const form = other.getByRole("form").filter({ visible: true }).first();
    await form.getByLabel("Passwort", { exact: true }).fill("Kupfer-Rohr-17!-Ventil-Flansch");
    await form.getByRole("button", { name: "Speichern" }).click();
    await expect(form).toBeHidden();

    await expect(rows(page)).toHaveText([/Mail info@/]);
    await expect(rows(page).first().getByRole("link").first()).toBeFocused();
    await other.context().close();
  });

  test("says that it loads, and never „nothing to do“, before the entries are there or without them", async ({
    page,
  }) => {
    await setUpCompany(page);
    await add(page, { title: "Mail info@", password: "sommer2019" });
    await toSecurity(page);
    await page.getByRole("switch").check();
    await expect(page.getByText("Geprüft.", { exact: true })).toBeVisible();
    const result = page.getByRole("region", { name: "Zu ändern" }).getByRole("status");
    // The vaults' answers held back, then refused
    const held = Promise.withResolvers<void>();
    await page.route(/\/api\/vaults/, async (route) => {
      await held.promise;
      await route.abort();
    });
    const asked = rangeRequests(page);
    await page.goto("/security");
    await unlock(page);
    await expect(result).toHaveText("Einträge werden geladen …");
    await expect(page.getByRole("group", { name: "Nach Grund filtern" })).toHaveCount(0);
    await expect(page.getByText("Geprüft.", { exact: true })).toHaveCount(0);
    expect(asked).toEqual([]);
    held.resolve();
    await expect(result).not.toHaveText("Einträge werden geladen …");
    await expect(page.locator("main")).not.toContainText("Nichts zu tun");
  });

  test("the owner sees the monthly report without titles until it is read, on every load", async ({
    page,
  }) => {
    await setUpCompany(page);
    await add(page, { title: "Mail info@", password: "sommer2019" });
    await toSecurity(page);
    const report = page.getByRole("region", { name: /^Monatsbericht / });
    await expect(report).toBeVisible();
    // A column of the table from md, a term of the vault's card on a phone
    const wide = (page.viewportSize()?.width ?? 0) >= 768;
    await expect(
      wide
        ? report.getByRole("columnheader", { name: "Schwach" })
        : report.getByRole("term").filter({ hasText: /^Schwach$/ }),
    ).toBeVisible();
    await expect(report).not.toContainText("Mail info@");
    await report.getByRole("button", { name: "Gelesen" }).click();
    await expect(report).toHaveCount(0);
    // Remembered in the account state, not on this page: after a reload it stays read
    await page.reload();
    await unlock(page);
    await toSecurity(page);
    await expect(page.getByRole("region", { name: /^Monatsbericht / })).toHaveCount(0);
  });
});
