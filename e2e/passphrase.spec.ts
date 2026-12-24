import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { newDevice, PASSPHRASE, setUpCompany } from "./account.ts";

// Issue #185: Jonas changes his passphrase under Einstellungen → Konto. Afterwards only the new one
// unlocks, on the device that changed it and on his other one; the rule refuses „a b c d“ and a
// common password; the change stands in the audit log.
test.use({ locale: "de-DE" });

const NEW = "Zange Kupfer Flansch Muffe";

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};

/** DESIGN.md, Handy: a touch target is at least 44 px high; the desktop keeps its own height */
const tallOnPhone = async (page: Page, name: string) => {
  if ((page.viewportSize()?.width ?? 1280) >= 768) return;
  const box = await page.getByRole("button", { name }).boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
};

const openChange = async (page: Page) => {
  await page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true }).first().click();
  await page.getByRole("tab", { name: "Konto" }).click();
  await page.getByRole("button", { name: "Passphrase ändern" }).click();
  await expect(page.getByRole("heading", { name: "Passphrase ändern" })).toBeVisible();
};

const fill = async (page: Page, current: string, next: string, repeated = next) => {
  await page.getByLabel("Aktuelle Passphrase").fill(current);
  await page.getByLabel("Neue Passphrase", { exact: true }).fill(next);
  await page.getByLabel("Neue Passphrase wiederholen").fill(repeated);
  await page.getByRole("button", { name: "Passphrase ändern" }).click();
};

/** The lock screen of a device that knows the account: this passphrase, then whether it opened */
const tryUnlock = async (page: Page, passphrase: string) => {
  await page.locator("input[type=password]").fill(passphrase);
  await page.locator("input[type=password]").press("Enter");
};

/** Behind the passphrase alone, keys renewed elsewhere can also be the reason (#192) */
const UNLOCK_FAILED =
  "Die Passphrase stimmt nicht, oder deine Schlüssel wurden auf einem anderen Gerät erneuert.";

/** Jonas's other device: it knows the account and the Secret Key, as after pairing */
const otherDevice = async (browser: Browser, device: string) => {
  const page = await newDevice(browser);
  await page.addInitScript((value) => localStorage.setItem("kennwort-device", value), device);
  await page.goto("/");
  return page;
};

test("changes the passphrase in the settings; only the new one unlocks, on every device @phone", async ({
  browser,
}) => {
  const page = await newDevice(browser);
  const owner = await setUpCompany(page);
  await openChange(page);
  await axe(page);
  await tallOnPhone(page, "Passphrase ändern");

  // The rule of every new passphrase (also at setup and after recovery)
  await fill(page, PASSPHRASE, "a b c d");
  await expect(page.getByRole("alert")).toContainText("zu kurz");
  await fill(page, PASSPHRASE, "passwort passwort passwort passwort");
  await expect(page.getByRole("alert")).toContainText("zu leicht zu erraten");
  await fill(page, "Falsche Kessel Rohr Ventil", NEW);
  await expect(page.getByRole("alert")).toContainText("Die Passphrase stimmt nicht.");

  await fill(page, PASSPHRASE, NEW);
  // Argon2id runs for the current and the new passphrase (F-05)
  await expect(page.getByText("Ab jetzt entsperrt nur noch die neue.")).toBeVisible({
    timeout: 20_000,
  });
  await axe(page);
  await tallOnPhone(page, "Zurück zu den Einstellungen");

  // In the audit log, by the same session that changed it
  const audit = (await (
    await page.request.get("/api/audit", { headers: { authorization: `Bearer ${owner.token}` } })
  ).json()) as { events: { action: string }[] };
  expect(audit.events.filter((event) => event.action === "passphrase-changed")).toHaveLength(1);

  // This device, locked by loading the app anew: the old passphrase is refused, the new one opens
  await page.goto("/");
  await tryUnlock(page, PASSPHRASE);
  await expect(page.getByRole("alert")).toContainText(UNLOCK_FAILED);
  await tryUnlock(page, NEW);
  await expect(page.locator("input[type=password]")).toHaveCount(0, { timeout: 20_000 });
  await expect(page.getByRole("navigation").first()).toBeAttached();

  // The other device asks for the new passphrase too
  const other = await otherDevice(browser, owner.device);
  await tryUnlock(other, PASSPHRASE);
  await expect(other.getByRole("alert")).toContainText(UNLOCK_FAILED);
  await tryUnlock(other, NEW);
  await expect(other.locator("input[type=password]")).toHaveCount(0, { timeout: 20_000 });
  await expect(other.getByRole("navigation").first()).toBeAttached();
});

test("setup refuses „a b c d“ and a common password", async ({ browser }) => {
  const page = await newDevice(browser);
  await page.goto("/setup");
  // The setup names a missing code or name first (issue 199), so the passphrase is judged with them
  await page.getByLabel("Einrichtungs-Code").fill("weber-setup");
  await page.getByLabel("Firmenname").fill("Fliesen Krüger");
  await page.getByLabel("Dein Name").fill("Jonas Krüger");
  for (const [weak, says] of [
    ["a b c d", "zu kurz"],
    ["correct horse battery staple", "zu leicht zu erraten"],
  ] as const) {
    for (const field of await page.locator("input[type=password]").all()) await field.fill(weak);
    await page.locator("button[type=submit]").click();
    await expect(page.getByRole("alert")).toContainText(says);
  }
});
