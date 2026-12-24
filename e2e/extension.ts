/**
 * The extension in a real Chromium for the end-to-end tests: an extension needs a persistent
 * context of its own, launched with the built extension (playwright.config.ts builds dist/chrome,
 * the release build, and dist/e2e, which may also read the addresses of the test pages under .test).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, chromium, expect, type Page } from "@playwright/test";

const dist = join(import.meta.dirname, "..", "apps", "extension", "dist");

export const launchExtension = async (
  locale: string,
  colorScheme: "light" | "dark",
  build: "chrome" | "e2e" = "chrome",
  deviceScaleFactor = 1,
  /** The profile of an earlier launch, for a restart of the browser; `close` removes it */
  profile?: string,
  /** An X display to show a real window on (":99"), for input the browser itself handles */
  display?: string,
) => {
  const extension = join(dist, build);
  const userDataDir = profile ?? mkdtempSync(join(tmpdir(), "kennwort-extension-"));
  const executablePath = process.env.CHROMIUM_PATH;
  const context = await chromium.launchPersistentContext(userDataDir, {
    // The bundled headless shell cannot load extensions; the full Chromium can, headless too
    ...(executablePath ? { executablePath } : { channel: "chromium" }),
    locale,
    colorScheme,
    viewport: { width: 360, height: 600 },
    deviceScaleFactor,
    ...(display ? { headless: false, env: { ...process.env, DISPLAY: display } } : {}),
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  return {
    context,
    userDataDir,
    /** Closes the browser and keeps its profile, as closing a real browser does */
    quit: () => context.close(),
    close: () =>
      context.close().finally(() => rmSync(userDataDir, { recursive: true, force: true })),
  };
};

/**
 * What a page finds in the databases of its origin: name, store and key of every record, with the
 * names of the values in it. For a page of the extension that is what is remembered over a restart
 * (#269, apps/extension/src/device-disk.ts); serialised, so it closes over nothing
 */
export const databaseContents = async () => {
  const done = <T>(request: IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const found: { path: string; value: Record<string, number[]> }[] = [];
  for (const { name } of await indexedDB.databases()) {
    const db = await done(indexedDB.open(name ?? ""));
    for (const store of db.objectStoreNames) {
      const records = db.transaction(store).objectStore(store);
      const [keys, values] = await Promise.all([
        done(records.getAllKeys()),
        done(records.getAll()),
      ]);
      keys.forEach((key, index) => {
        found.push({ path: `${name}/${store}/${key}`, value: values[index] });
      });
    }
    db.close();
  }
  return found;
};

/** Server, account ID, Secret Key and device ID, and nothing else (#269) */
export const expectOnlyDeviceRemembered = async (page: Page) => {
  const found = await page.evaluate(databaseContents);
  expect(found.map(({ path }) => path)).toEqual(["kennwort-remembered/device/kennwort-device"]);
  const value = found[0]?.value ?? {};
  expect(Object.keys(value).sort()).toEqual(["account", "device", "secret", "server"]);
  expect([value.account, value.secret, value.device].map((bytes) => bytes?.length)).toEqual([
    16, 16, 16,
  ]);
  return value;
};

/**
 * What the extension keeps in chrome.storage.local: the account state sealed under AK
 * with its counter, and nothing else (#189, apps/extension/src/disk-state.ts)
 */
export const expectOnlySealedStateOnDisk = (local: object) => {
  expect(Object.keys(local)).toEqual(["kennwort-state"]);
  expect(Object.keys(Object.values(local)[0] as object).sort()).toEqual(["counter", "sealed"]);
};

/** The extension's service worker, where the test reads the browser's storage areas */
export const extensionWorker = async (context: BrowserContext) =>
  context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));

/** The extension's ID, read from its service worker's URL (chrome-extension://<id>/...) */
export const extensionId = async (context: BrowserContext) =>
  new URL((await extensionWorker(context)).url()).host;

/** Every error a page logs, to check that there was none */
export const collectErrors = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
};

export const expectNoAxeViolations = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};

type Windows = { chrome: { windows: { create(options: object): Promise<unknown> } } };

/**
 * The popup over the active tab. Playwright cannot click the extension's button, so the service
 * worker opens popup.html in a window of its own; the popup reads the active tab of the last
 * focused normal window, as it does over a real click (apps/extension/src/page/current-page.ts).
 */
export const openPopup = async (context: BrowserContext) => {
  const worker = await extensionWorker(context);
  const opened = context.waitForEvent("page");
  await worker.evaluate(() =>
    (globalThis as unknown as Windows).chrome.windows.create({
      url: "popup.html",
      type: "popup",
      width: 360,
      height: 600,
    }),
  );
  const popup = await opened;
  await popup.waitForLoadState();
  return popup;
};
