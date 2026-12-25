import { type Browser, expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { addEntry, goInApp } from "./entries.ts";

// K-803 in the web app, with the headers of production (#182): the app may not read the clipboard
// (Permissions-Policy: clipboard-read=()), and no browser lets a page write to it without a gesture.
// So a copied secret is cleared when its 30 s are over if a gesture is still fresh, otherwise with
// the next click or key in Kennwort.
// The full Chromium, as people run it: the bundled headless shell does not grant a write inside a
// gesture by itself (its permission stays "prompt", the write is refused), so nothing would copy
test.use({ locale: "de-DE", ...(process.env.CHROMIUM_PATH ? {} : { channel: "chromium" }) });

const PASSWORD = "Kupfer-Rohr-17!";
const COPIED =
  "Passwort kopiert. Nach 30 Sekunden leert dein nächster Klick in Kennwort die ganze Zwischenablage, auch später Kopiertes. Ohne Klick bleibt die Kopie.";
const READER = "/__e2e-clipboard-reader";

/**
 * Reads the clipboard from a context of its own, so the app's context has no grant at all, like a
 * person's browser: a grant there would let Chromium write without a gesture, which it never does
 * for the app (Playwright also denies what a grant leaves out).
 */
const readElsewhere = async (browser: Browser, origin: string) => {
  const context = await browser.newContext();
  try {
    await context.grantPermissions(["clipboard-read"], { origin: new URL(origin).origin });
    const reader = await context.newPage();
    await reader.route(`**${READER}`, (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><title>reader</title>" }),
    );
    await reader.goto(new URL(READER, origin).href);
    await reader.bringToFront();
    return await reader.evaluate(() => navigator.clipboard.readText());
  } finally {
    await context.close();
  }
};

/** The app with a login on screen, its password copied, and a clock the test moves */
const copiedPassword = async (page: Page) => {
  await setUpCompany(page);
  await addEntry(page, { title: "Großhandel Portal", username: "jonas.weber", password: PASSWORD });
  await page.clock.install();
  await page.getByRole("button", { name: "Passwort kopieren" }).click();
  await expect(page.getByText(COPIED)).toBeVisible();
};

const heading = (page: Page) => page.getByRole("heading", { level: 1, name: "Großhandel Portal" });

/**
 * The 30 s pass with nobody touching the page. Playwright moves the clock inside a user gesture
 * (Runtime.callFunctionOn with userGesture), so the timer must not fire in there: 22 s by the
 * clock, then the rest in real time, by which the gesture (5 s in Chromium) is long over.
 */
const thirtySecondsUntouched = async (page: Page) => {
  await page.clock.runFor(22_000);
  await page.waitForTimeout(9_500);
};

test.describe("clipboard", { tag: "@phone" }, () => {
  test("a password Jonas copied is gone with his next click after 30 seconds", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    const policy = (await page.request.get(page.url())).headers()["permissions-policy"];
    expect(policy).toContain("clipboard-read=()");
    await page.clock.runFor(22_000);
    await heading(page).click();
    expect(await readElsewhere(browser, page.url())).toBe(PASSWORD);

    await page.bringToFront();
    await page.waitForTimeout(9_500);
    await heading(page).click();
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });

  test("a key pressed after the 30 seconds clears as well", async ({ page, browser }) => {
    await copiedPassword(page);
    await thirtySecondsUntouched(page);
    await page.keyboard.press("Tab");
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });

  test("the 30 seconds end while Jonas is still clicking around: gone at once", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    // The clock moves inside a gesture, as if Jonas had just clicked when the 30 s end
    await page.clock.runFor(30_000);
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });

  test("what Jonas copies from the page afterwards stays", async ({ page, browser }) => {
    await copiedPassword(page);
    await heading(page).selectText();
    await page.keyboard.press("ControlOrMeta+C");
    await thirtySecondsUntouched(page);
    await page.getByRole("region", { name: "Felder" }).click({ position: { x: 5, y: 5 } });
    expect(await readElsewhere(browser, page.url())).toBe("Großhandel Portal");
  });

  test("the user name Jonas copies with the click that would clear stays for its own 30 seconds", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    await thirtySecondsUntouched(page);
    await page.getByRole("button", { name: "Benutzername kopieren" }).click();
    await expect(page.getByText("Benutzername kopiert")).toBeVisible();
    expect(await readElsewhere(browser, page.url())).toBe("jonas.weber");
  });

  test("an invitation link Jonas copies afterwards stays", async ({ page, browser }) => {
    await copiedPassword(page);
    await goInApp(page, "/members");
    await page.getByLabel("Name", { exact: true }).fill("Anna");
    await page.getByRole("button", { name: "Einladen" }).click();
    const link = await page.getByLabel("Einladungslink").inputValue();
    await page.getByRole("button", { name: "Kopieren", exact: true }).click();
    await expect(page.getByRole("button", { name: "Kopiert", exact: true })).toBeVisible();
    await thirtySecondsUntouched(page);
    await page.getByRole("heading", { name: "Jemanden einladen" }).click();
    expect(await readElsewhere(browser, page.url())).toBe(link);
  });

  // Chromium fires copy and cut before it checks whether there is anything to take
  test("Ctrl+C with nothing selected leaves the password to be cleared", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    await page.evaluate(() => getSelection()?.removeAllRanges());
    await page.keyboard.press("ControlOrMeta+C");
    expect(await readElsewhere(browser, page.url())).toBe(PASSWORD);
    await page.bringToFront();
    await thirtySecondsUntouched(page);
    await heading(page).click();
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });

  test("Ctrl+X on text of the page, which cuts nothing, leaves the password to be cleared", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    await heading(page).selectText();
    await page.keyboard.press("ControlOrMeta+X");
    expect(await readElsewhere(browser, page.url())).toBe(PASSWORD);
    await page.bringToFront();
    await thirtySecondsUntouched(page);
    await page.keyboard.press("Tab");
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });

  test("a page loaded anew within the 30 seconds still clears the password", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    await page.clock.runFor(5_000);
    await page.reload();
    const passphrase = page.locator("input[type=password]");
    await expect(passphrase).toBeVisible();
    expect(await readElsewhere(browser, page.url())).toBe(PASSWORD);
    await page.bringToFront();
    await page.clock.runFor(17_000);
    await page.waitForTimeout(9_500);
    await passphrase.click();
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });

  test("locking within the 30 seconds does not keep the password on the clipboard", async ({
    page,
    browser,
  }) => {
    await copiedPassword(page);
    await page
      .getByRole("button", { name: "Sperren", exact: true })
      .filter({ visible: true })
      .click();
    const passphrase = page.locator("input[type=password]");
    await expect(passphrase).toBeVisible();
    await thirtySecondsUntouched(page);
    await passphrase.click();
    await expect.poll(() => readElsewhere(browser, page.url())).toBe("");
  });
});
