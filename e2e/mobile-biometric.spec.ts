import { expect, type Page } from "@playwright/test";
import { PASSPHRASE, test, unlock } from "./account.ts";
import { fakePhone, inMobileApp } from "./mobile-app.ts";

test.use({ locale: "de-DE" });

// #277: the Android app's own build against the real server, with the phone's Keystore and sensor
// played by e2e/mobile-app.ts

const NAME = "Entsperren mit Fingerabdruck oder Gesicht";
const locked = (page: Page) => page.getByRole("heading", { name: "Kennwort ist gesperrt" });

const toSettings = async (page: Page) => {
  const link = page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true });
  await link.first().click();
  await page.getByRole("tab", { name: "Geräte und Anmeldung" }).click();
};

const lock = async (page: Page) => {
  const button = page
    .getByRole("button", { name: "Sperren", exact: true })
    .filter({ visible: true });
  await button.first().click();
};

const section = (page: Page) => page.getByRole("region", { name: NAME });

const turnOn = async (page: Page) => {
  await toSettings(page);
  await section(page).getByRole("switch").click();
  await section(page).getByLabel("Mit deiner Passphrase bestätigen").fill(PASSPHRASE);
  await section(page).getByRole("button", { name: "Einschalten" }).click();
  await expect(section(page).getByRole("status")).toContainText("entsperrt Kennwort jetzt");
};

test("@phone the finger unlocks the app; after a restart the passphrase, then the finger again", async ({
  page,
  open,
}) => {
  const { phone, run } = fakePhone();
  await inMobileApp(page, run);
  await open("/entries");
  await turnOn(page);
  // Locked by hand: Android's dialog comes at once and is cancelled, the button asks again
  phone.refuses = "cancelled";
  await lock(page);
  await expect(locked(page)).toBeVisible();
  await expect.poll(() => phone.prompts).toBe(2);
  await expect(page.getByLabel("Passphrase", { exact: true })).toBeVisible();
  phone.refuses = undefined;
  await page.getByRole("button", { name: "Mit Fingerabdruck oder Gesicht entsperren" }).click();
  await expect(locked(page)).toBeHidden();
  // The app started anew asks by itself
  await page.goto("/entries");
  await expect.poll(() => phone.prompts).toBe(4);
  await expect(page.getByRole("navigation").first()).toBeAttached();
  await expect(locked(page)).toBeHidden();
  // The phone restarted: only the passphrase, and the page says why
  phone.restart();
  await page.goto("/entries");
  await expect(page.getByText("Das Handy wurde neu gestartet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Mit Fingerabdruck" })).toHaveCount(0);
  expect(phone.prompts).toBe(4);
  await unlock(page);
  await expect.poll(() => phone.prompts).toBe(5);
  await page.goto("/entries");
  await expect.poll(() => phone.prompts).toBe(6);
  await expect(locked(page)).toBeHidden();
});

test("turning off deletes the key, and the app asks for the passphrase alone", async ({
  page,
  open,
}) => {
  const { phone, run } = fakePhone();
  await inMobileApp(page, run);
  await open("/entries");
  await turnOn(page);
  expect(phone.keys.size).toBe(1);
  await section(page).getByRole("switch").click();
  await expect.poll(() => phone.keys.size).toBe(0);
  await lock(page);
  await expect(locked(page)).toBeVisible();
  await expect(page.getByText("Fingerabdruck")).toHaveCount(0);
});

test("the web app shows nothing of it", async ({ page, open }) => {
  await open("/entries");
  await toSettings(page);
  await expect(page.getByRole("heading", { name: "Entsperren mit Passkey" })).toBeVisible();
  await expect(page.getByText("Fingerabdruck oder Gesicht")).toHaveCount(0);
});
