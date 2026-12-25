/**
 * The pages loaded apart from the start file (#275): an open tab keeps all pages of its version when
 * the server has only newer files, a page that cannot be loaded says so instead of staying empty,
 * and after a start without the server the service worker has every page.
 */
import { expect, type Page, test } from "@playwright/test";
import { setUpCompany, unlock } from "./account.ts";
import { goInApp } from "./entries.ts";

test.use({ locale: "de-DE" });

const PAGES = [
  { path: "/import", title: "Importieren" },
  { path: "/export", title: "Exportieren" },
  { path: "/audit", title: "Protokoll" },
  { path: "/emergency", title: "Notfallzugriff" },
  { path: "/privacy", title: "Datenschutz" },
  { path: "/security", title: "Sicherheit" },
  { path: "/members", title: "Mitglieder" },
  { path: "/vaults", title: "Tresore" },
];

const opensEveryPage = async (page: Page) => {
  for (const { path, title } of PAGES) {
    await goInApp(page, path);
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  }
};

/** The server after an update, or gone: no script file of this version answers any more */
const dropScripts = (page: Page) =>
  page.route("**/assets/*.js", (route) => route.fulfill({ status: 404, body: "not found" }));

test("an open tab still opens every page once the server has only a newer version", {
  tag: "@phone",
}, async ({ page }) => {
  // The QR reader is among what loads when the app is idle, after the first page
  const preloaded = page.waitForResponse(/\/assets\/jsQR-.*\.js$/);
  await setUpCompany(page);
  await (await preloaded).finished();
  await page.waitForLoadState("networkidle");
  await dropScripts(page);
  await opensEveryPage(page);
});

test("a page that cannot be loaded says so, and the rest of the app goes on", {
  tag: "@phone",
}, async ({ page }) => {
  await page.route("**/assets/import-page-*.js", (route) => route.abort());
  await setUpCompany(page);
  await goInApp(page, "/import");
  const failed = page.getByRole("alert").filter({ hasText: "konnte nicht geladen werden" });
  await expect(failed).toBeVisible();
  await goInApp(page, "/export");
  await expect(page.getByRole("heading", { level: 1, name: "Exportieren" })).toBeVisible();
  await goInApp(page, "/import");
  await expect(failed).toBeVisible();
  // The connection is back: the message's button brings the page
  await page.unroute("**/assets/import-page-*.js");
  await page.getByRole("button", { name: "Neu laden" }).click();
  await unlock(page);
  await expect(page.getByRole("heading", { level: 1, name: "Importieren" })).toBeVisible();
});

test.describe("with the service worker", () => {
  test.use({ serviceWorkers: "allow" });

  test("every page opens after a start without the server", async ({ page, context }) => {
    await setUpCompany(page);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            new Promise<number>((resolve) => {
              const request = indexedDB.open("kennwort-offline", 1);
              request.onsuccess = () => {
                const keys = request.result.transaction("copy").objectStore("copy").getAllKeys();
                keys.onsuccess = () => {
                  request.result.close();
                  resolve(keys.result.filter((key) => key === "keys" || key === "state").length);
                };
              };
            }),
        ),
      )
      .toBe(2);
    await context.setOffline(true);
    expect((await page.reload())?.fromServiceWorker()).toBe(true);
    await unlock(page);
    await opensEveryPage(page);
  });
});
