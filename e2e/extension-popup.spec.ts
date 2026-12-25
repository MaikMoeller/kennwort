import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import texts from "../apps/extension/src/popup/popup.test-data.json" with { type: "json" };
import { newDevice, PASSPHRASE, setUpCompany } from "./account.ts";
import { addEntry } from "./entries.ts";
import {
  collectErrors,
  databaseContents,
  expectNoAxeViolations,
  expectOnlyDeviceRemembered,
  expectOnlySealedStateOnDisk,
  extensionWorker,
  launchExtension,
  openPopup,
} from "./extension.ts";

// K-402: the popup of the extension in a real Chromium against the e2e server. Jonas sets up his
// company in the web app and saves two logins; the extension connects to the same server, unlocks
// with the web app's flow, shows the login for the page's exact host, searches, filters favorites,
// copies, generates and locks. Keys only ever in chrome.storage.session; nothing is filled in.
const SERVER = "http://localhost:5176";
const PORTAL = "https://portal.weber-haustechnik.test/login";
const SUBDOMAIN = "https://www.portal.weber-haustechnik.test/";
const PORTAL_PASSWORD = "Kupfer-Rohr-17!";
const BANK_PASSWORD = "Rohr-Ventil-2026!";

type Chrome = {
  alarms: { create(name: string, info: { when: number }): Promise<void> };
  storage: Record<"session" | "local" | "sync", { get(keys: null): Promise<object> }>;
};

type WritableAreas = {
  session: {
    get(key: string): Promise<Record<string, object>>;
    set(items: Record<string, object>): Promise<void>;
  };
};

/**
 * Jonas's company with two logins and one he deleted, made in the web app; what the extension
 * needs to connect
 */
const companyWithLogins = async (page: Page) => {
  const owner = await setUpCompany(page);
  await addEntry(page, {
    title: "Großhandel Portal",
    username: "jonas.weber",
    password: PORTAL_PASSWORD,
    website: PORTAL,
  });
  await page.getByRole("button", { name: "Favorit" }).click();
  await expect(page.getByRole("button", { name: "Favorit" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await addEntry(page, {
    title: "Sparkasse",
    username: "weber",
    password: BANK_PASSWORD,
    website: "https://sparkasse.test",
  });
  // Issue 176: a second login for the portal's host lies in the trash; the popup must not offer it
  await addEntry(page, {
    title: "Altes Portal",
    username: "weber-alt",
    password: "Altes-Rohr-3!",
    website: PORTAL,
  });
  await page.getByRole("button", { name: "Weitere Aktionen" }).click();
  await page.getByRole("menuitem", { name: "Löschen …" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen", exact: true }).click();
  await expect(page.getByRole("button", { name: "Papierkorb · 1" })).toBeVisible();
  const { accountId } = JSON.parse(owner.device) as { accountId: string };
  return { accountId, secretKey: owner.secretKey };
};

const storageAreas = async (context: BrowserContext) =>
  (await extensionWorker(context)).evaluate(async () => {
    const chrome = (globalThis as unknown as { chrome: Chrome }).chrome;
    return {
      session: (await chrome.storage.session.get(null)) as Record<string, unknown>,
      local: await chrome.storage.local.get(null),
      sync: await chrome.storage.sync.get(null),
    };
  });

/** The first screen with its note on what the server receives needs no scrolling (#278) */
const expectConnectFits = async (popup: Page, shot: string) => {
  const main = popup.getByRole("main");
  if (process.env.SHOT_DIR) await popup.screenshot({ path: `${process.env.SHOT_DIR}/${shot}.png` });
  expect(await main.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
};

const testPage = (title: string) =>
  `<!doctype html><html lang="de"><title>${title}</title><h1>${title}</h1>`;

const cases = [
  { locale: "de-DE", colorScheme: "light", text: texts.de },
  { locale: "en-US", colorScheme: "dark", text: texts.en },
] as const;

for (const { locale, colorScheme, text } of cases) {
  test(`the popup unlocks, finds the page's login, searches, filters, copies, generates and locks in ${locale}`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const web = await newDevice(browser);
    const { accountId, secretKey } = await companyWithLogins(web);
    await web.context().close();

    const { context, close } = await launchExtension(locale, colorScheme, "e2e");
    try {
      await context.route("https://*.weber-haustechnik.test/**", (route) =>
        route.fulfill({ contentType: "text/html", body: testPage("Portal") }),
      );
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      const tab = context.pages()[0] ?? (await context.newPage());
      await tab.goto(PORTAL);

      const popup = await openPopup(context);
      const errors = collectErrors(popup);
      await expect(popup.getByRole("heading", { level: 1 })).toHaveText(text.connectTitle);
      await expectConnectFits(popup, `connect-${locale}`);
      // Also with a message above the form: this server is refused without a request
      await popup.getByLabel(text.server, { exact: true }).fill("http://kennwort.test");
      await popup.getByLabel(text.accountId, { exact: true }).fill(accountId);
      await popup.getByLabel(text.secretKey, { exact: true }).fill(secretKey);
      await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
      await popup.getByRole("button", { name: text.connect }).click();
      await expect(popup.getByRole("alert")).toHaveText(text.insecureServer);
      await expectConnectFits(popup, `connect-error-${locale}`);
      await popup.getByLabel(text.server, { exact: true }).fill(SERVER);
      await popup.getByLabel(text.accountId, { exact: true }).fill(accountId);
      await popup.getByLabel(text.secretKey, { exact: true }).fill(secretKey);
      await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
      await popup.getByRole("button", { name: text.connect }).click();

      // The login for the page's exact host, and both logins below
      const forPortal = popup.getByRole("region", {
        name: text.forHost.replace("{host}", "portal.weber-haustechnik.test"),
      });
      await expect(forPortal.getByRole("listitem")).toHaveText([/Großhandel Portal/], {
        timeout: 30_000,
      });
      await expect(popup.getByRole("listitem")).toHaveCount(3);
      // The same letter before a login as in the web app (#271)
      await expect(forPortal.getByText("G", { exact: true })).toBeVisible();
      await expect(popup.getByText(PORTAL_PASSWORD)).toHaveCount(0);
      await expectNoAxeViolations(popup);

      // Copying on a click: the password reaches the clipboard, the page gets nothing filled in
      await popup.bringToFront();
      await forPortal
        .getByRole("button", { name: text.copyPassword.replace("{title}", "Großhandel Portal") })
        .click();
      await expect
        .poll(() => popup.evaluate(() => navigator.clipboard.readText()))
        .toBe(PORTAL_PASSWORD);
      expect(await tab.evaluate(() => document.querySelectorAll("input").length)).toBe(0);

      // Keys only in chrome.storage.session (kennwort-alert: the tags of the phishing warning,
      // K-405, made once the entries are loaded); on the disk only the account state, sealed
      // under AK (#189), and the device's account (#269); no other store holds anything
      await expect
        .poll(async () => Object.keys((await storageAreas(context)).session).sort())
        .toEqual(["kennwort-alert", "kennwort-device", "kennwort-keys"]);
      const areas = await storageAreas(context);
      expectOnlySealedStateOnDisk(areas.local);
      expect(areas.sync).toEqual({});
      expect(
        await popup.evaluate(async () => [localStorage.length, sessionStorage.length]),
      ).toEqual([0, 0]);
      await expectOnlyDeviceRemembered(popup);

      // Search, never in passwords
      const search = popup.getByRole("searchbox", { name: text.search });
      await search.fill("sparkasse");
      await expect(popup.getByRole("listitem")).toHaveText([/Sparkasse/]);
      await search.fill(BANK_PASSWORD);
      await expect(popup.getByRole("listitem")).toHaveCount(0);
      await search.fill("");

      // Favorites
      await popup.getByRole("button", { name: text.favorites, exact: true }).click();
      await expect(popup.getByRole("listitem")).toHaveText([/Großhandel Portal/]);
      await popup.getByRole("button", { name: text.all, exact: true }).click();

      // Generator
      await popup.getByRole("button", { name: text.generator, exact: true }).click();
      await expect(popup.locator("output")).toHaveText(/^.{20}$/);
      await expectNoAxeViolations(popup);
      expect(errors).toEqual([]);
      await popup.close();

      // Another host, even a subdomain, has no login; the popup opens still unlocked
      const other = await context.newPage();
      await other.goto(SUBDOMAIN);
      await other.bringToFront();
      const again = await openPopup(context);
      const forSubdomain = again.getByRole("region", {
        name: text.forHost.replace("{host}", "www.portal.weber-haustechnik.test"),
      });
      await expect(forSubdomain).toContainText(text.noMatches, { timeout: 30_000 });
      await expect(forSubdomain.getByRole("listitem")).toHaveCount(0);

      // Locking clears the keys and the alert list from the session area and keeps the device
      await again.getByRole("button", { name: text.lock, exact: true }).click();
      await expect(again.getByRole("heading", { level: 1 })).toHaveText(text.lockedTitle);
      // Type at once (#325): the cursor is in the passphrase, and in the search once unlocked
      await expect(again.getByLabel(text.passphrase, { exact: true })).toBeFocused();
      expect(Object.keys((await storageAreas(context)).session)).toEqual(["kennwort-device"]);
      expectOnlySealedStateOnDisk((await storageAreas(context)).local);
      await expectNoAxeViolations(again);

      // The passphrase alone unlocks again; the lock alarm clears keys and alert list when it rings
      await again.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
      await again.getByRole("button", { name: text.unlock, exact: true }).click();
      await expect(again.getByRole("searchbox", { name: text.search })).toBeVisible({
        timeout: 30_000,
      });
      await expect(again.getByRole("searchbox", { name: text.search })).toBeFocused();
      // Compact for the mouse, though the popup is as narrow as a phone
      const generator = again.getByRole("button", { name: text.generator });
      expect((await generator.boundingBox())?.height).toBe(28);
      // Loading ends with the company's lock time, which sets the alarm anew: only then ring it
      await expect(forSubdomain).toContainText(text.noMatches, { timeout: 30_000 });
      await (await extensionWorker(context)).evaluate(() =>
        (globalThis as unknown as { chrome: Chrome }).chrome.alarms.create("kennwort-lock", {
          when: Date.now() + 500,
        }),
      );
      await expect
        .poll(async () => Object.keys((await storageAreas(context)).session).sort(), {
          timeout: 15_000,
        })
        .toEqual(["kennwort-device"]);
    } finally {
      await close();
    }
  });
}

/** Runs in the isolated world of the extension's content script in a page, as its code does */
const inContentScript = async <T>(page: Page, run: () => Promise<T>): Promise<T> => {
  const session = await page.context().newCDPSession(page);
  const worlds: { id: number; origin: string; isolated: boolean }[] = [];
  session.on("Runtime.executionContextCreated", ({ context }) =>
    worlds.push({
      id: context.id,
      origin: context.origin,
      isolated: context.auxData?.type === "isolated",
    }),
  );
  await session.send("Runtime.enable");
  const own = () =>
    worlds.find((world) => world.isolated && world.origin.startsWith("chrome-extension://"));
  await expect.poll(() => own() !== undefined).toBe(true);
  const { result, exceptionDetails } = await session.send("Runtime.evaluate", {
    expression: `(${run})()`,
    contextId: own()?.id ?? 0,
    awaitPromise: true,
    returnByValue: true,
  });
  expect(exceptionDetails).toBeUndefined();
  await session.detach();
  return result.value as T;
};

// #189, #269: what the extension checked at the server and the account of this device outlive the
// browser, the keys do not
test("a restart of the browser asks for the passphrase only, and no page gets at what is kept", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const web = await newDevice(browser);
  const { accountId, secretKey } = await companyWithLogins(web);
  await web.context().close();
  const text = texts.de;

  const first = await launchExtension("de-DE", "light", "e2e");
  const connected = async (context: BrowserContext) => {
    const popup = await openPopup(context);
    await expect(popup.getByRole("heading", { level: 1 })).toHaveText(text.connectTitle);
    await popup.getByLabel(text.server, { exact: true }).fill(SERVER);
    await popup.getByLabel(text.accountId, { exact: true }).fill(accountId);
    await popup.getByLabel(text.secretKey, { exact: true }).fill(secretKey);
    await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
    await popup.getByRole("button", { name: text.connect }).click();
    // Both logins; no tab is on the portal here, so none is listed a second time for the page
    await expect(popup.getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
    const device = await expectOnlyDeviceRemembered(popup);
    return { device, areas: await storageAreas(context) };
  };
  const before = await connected(first.context).catch(async (error) => {
    await first.close();
    throw error;
  });
  expectOnlySealedStateOnDisk(before.areas.local);
  const unlocked = before.areas.session["kennwort-keys"] as Record<string, number[]>;
  await first.quit();

  const second = await launchExtension("de-DE", "light", "e2e", 1, first.userDataDir);
  try {
    // The session area is empty: no key and no token; the popup knows the account from the disk
    const after = await storageAreas(second.context);
    expect(after.session).toEqual({});
    expect(after.local).toEqual(before.areas.local);
    expect(after.sync).toEqual({});
    const popup = await openPopup(second.context);
    await expect(popup.getByRole("heading", { level: 1 })).toHaveText(text.lockedTitle);
    await expect(popup.getByText("localhost:5176")).toBeVisible();
    expect(await expectOnlyDeviceRemembered(popup)).toEqual(before.device);
    // Neither the passphrase nor AK nor the token is on the disk
    const onDisk = JSON.stringify([after.local, before.device]);
    const bytesOf = (value: number[]) => JSON.stringify(value).slice(1, -1);
    expect(Object.keys(unlocked).sort()).toEqual(["account-key", "token"]);
    for (const secret of [...Object.values(unlocked), [...new TextEncoder().encode(PASSPHRASE)]])
      expect(onDisk).not.toContain(bytesOf(secret));
    expect(JSON.stringify(after.local)).not.toContain(bytesOf(before.device.secret ?? []));

    // A content script runs in a web page: a database it asks for is the page's
    await second.context.route("https://*.weber-haustechnik.test/**", (route) =>
      route.fulfill({ contentType: "text/html", body: testPage("Portal") }),
    );
    const tab = await second.context.newPage();
    await tab.goto(PORTAL);
    expect(await inContentScript(tab, databaseContents)).toEqual([]);
    await tab.evaluate(() => {
      indexedDB.open("the-page");
    });
    const names = async () => (await indexedDB.databases()).map(({ name }) => name);
    await expect.poll(() => inContentScript(tab, names)).toEqual(["the-page"]);

    await popup.bringToFront();
    await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
    await popup.getByRole("button", { name: text.unlock, exact: true }).click();
    await expect(popup.getByRole("searchbox", { name: text.search })).toBeVisible({
      timeout: 30_000,
    });
    expectOnlySealedStateOnDisk((await storageAreas(second.context)).local);

    // "Anderes Konto" forgets it on the disk as well
    await popup.getByRole("button", { name: text.lock, exact: true }).click();
    await popup.getByRole("button", { name: text.other, exact: true }).click();
    await expect(popup.getByRole("heading", { level: 1 })).toHaveText(text.connectTitle);
    expect(await popup.evaluate(databaseContents)).toEqual([]);
    const forgotten = await storageAreas(second.context);
    expect([forgotten.session, forgotten.local]).toEqual([{}, {}]);
  } finally {
    await second.quit();
  }

  const third = await launchExtension("de-DE", "light", "e2e", 1, first.userDataDir);
  try {
    const popup = await openPopup(third.context);
    await expect(popup.getByRole("heading", { level: 1 })).toHaveText(text.connectTitle);
  } finally {
    await third.close();
  }
});

// #269: the Secret Key kept here is an old one once the keys were renewed on another device
test("a Secret Key that no longer fits leads to the fields for the new one", async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const web = await newDevice(browser);
  const { accountId, secretKey } = await companyWithLogins(web);
  await web.context().close();
  const text = texts.de;
  const { context, close } = await launchExtension("de-DE", "light", "e2e");
  try {
    const popup = await openPopup(context);
    await popup.getByLabel(text.server, { exact: true }).fill(SERVER);
    await popup.getByLabel(text.accountId, { exact: true }).fill(accountId);
    await popup.getByLabel(text.secretKey, { exact: true }).fill(secretKey);
    await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
    await popup.getByRole("button", { name: text.connect }).click();
    await expect(popup.getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
    await popup.getByRole("button", { name: text.lock, exact: true }).click();
    // As after a renewal elsewhere: what is kept here is not what the server knows
    await (await extensionWorker(context)).evaluate(async () => {
      const { session } = (globalThis as unknown as { chrome: { storage: WritableAreas } }).chrome
        .storage;
      const stored = (await session.get("kennwort-device"))["kennwort-device"];
      await session.set({ "kennwort-device": { ...stored, secret: new Array(16).fill(9) } });
    });
    await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
    await popup.getByRole("button", { name: text.unlock, exact: true }).click();
    await expect(popup.getByRole("alert")).toHaveText(text.wrongPassphrase, { timeout: 30_000 });
    await expectNoAxeViolations(popup);
    await popup.getByRole("button", { name: text.newKey }).click();
    await expect(popup.getByRole("heading", { level: 1 })).toHaveText(text.newKey);
    await expect(popup.getByLabel(text.server, { exact: true })).toHaveValue(SERVER);
    await expect(popup.getByLabel(text.accountId, { exact: true })).toHaveValue(accountId);
    await expectNoAxeViolations(popup);
    await popup.getByLabel(text.secretKey, { exact: true }).fill(secretKey);
    await popup.getByLabel(text.passphrase, { exact: true }).fill(PASSPHRASE);
    await popup.getByRole("button", { name: text.connect }).click();
    await expect(popup.getByRole("listitem")).toHaveCount(2, { timeout: 30_000 });
  } finally {
    await close();
  }
});
