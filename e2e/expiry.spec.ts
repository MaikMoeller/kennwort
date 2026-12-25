import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { addEntry, goInApp } from "./entries.ts";

// #193: „Läuft ab am“ – set and cleared in the editor, and from 30 days before the day the entry
// is under „Zum Ändern“ and in the security overview. The browser's clock is set; the day itself
// never leaves the device in plain text.
test.use({ locale: "de-DE" });

const DAY = "2026-12-31";
const visible = (page: Page, role: "link" | "button", name: string | RegExp) =>
  page.getByRole(role, { name }).filter({ visible: true }).first();
/** The number of entries that expire soon, above the security overview's list */
const expiringSoon = (page: Page) => page.getByRole("button", { name: /^Läuft bald ab/ });
const setExpiry = async (page: Page, day: string) => {
  await visible(page, "button", "Bearbeiten").click();
  const form = page.getByRole("form").filter({ visible: true }).first();
  await form.getByLabel("Läuft ab am").fill(day);
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(form).toBeHidden();
};

test.describe("expiry date of an entry", { tag: "@phone" }, () => {
  test("is set, reminds from 30 days before by the device's clock, and is cleared again", async ({
    page,
  }) => {
    const sent: string[] = [];
    page.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));
    // 41 days before the entry expires
    await page.clock.install({ time: new Date("2026-11-20T10:00:00") });
    await setUpCompany(page);
    await visible(page, "link", "Einträge").click();
    await addEntry(page, {
      title: "Domain weber-haustechnik.de",
      username: "jonas.weber",
      password: "Kupfer-Rohr-17!-Ventil-Flansch",
      website: "https://domains.test",
    });
    await setExpiry(page, DAY);
    const fields = page.getByRole("region", { name: "Felder" });
    await expect(fields).toContainText("Läuft ab am");
    await expect(fields).toContainText("31.12.2026");
    await expect(page.getByRole("note", { name: "Zum Ändern" })).toHaveCount(0);

    // 30 days before: the clock moves on, the open app follows it within a minute
    await page.clock.setSystemTime(new Date("2026-12-01T10:00:00"));
    await page.clock.runFor(61_000);
    await expect(page.getByRole("note", { name: "Zum Ändern" })).toContainText(
      "Läuft in 30 Tagen ab, am 31.12.2026.",
    );
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations).toEqual([]);
    await goInApp(page, "/to-change");
    // The list itself says it here; the badge is in the other lists (#325)
    await expect(page.getByRole("listbox", { name: "Zum Ändern" }).getByRole("option")).toHaveText([
      /Domain weber-haustechnik\.de.*jonas\.weber$/,
    ]);
    await goInApp(page, "/entries");
    await expect(
      page.getByRole("listbox", { name: "Alle Einträge" }).getByRole("option"),
    ).toHaveText([/Domain weber-haustechnik\.de.*ändern$/]);
    await visible(page, "link", "Sicherheit").click();
    await expect(expiringSoon(page)).toHaveText("Läuft bald ab · 1");
    await expect(
      page.getByRole("list", { name: "Zu ändern", exact: true }).getByRole("listitem"),
    ).toHaveText([/Domain weber-haustechnik\.de.*Läuft in 30 Tagen ab, am 31\.12\.2026\./]);

    // Cleared: no reminder any more
    await page
      .getByRole("list", { name: "Zu ändern", exact: true })
      .getByRole("link", { name: /Domain/ })
      .click();
    await setExpiry(page, "");
    await expect(page.getByRole("note", { name: "Zum Ändern" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Felder" })).not.toContainText("Läuft ab am");
    await goInApp(page, "/entries");
    await visible(page, "link", "Sicherheit").click();
    await expect(expiringSoon(page)).toHaveText("Läuft bald ab · 0");

    // The server got the entry three times and never the day
    expect(sent.some((request) => request.includes("/api/"))).toBe(true);
    for (const request of sent) {
      expect(request).not.toContain(DAY);
      expect(request).not.toContain("expires");
    }
  });
});
