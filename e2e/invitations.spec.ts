/**
 * Open invitations (#186, P-08): an invitation stays on the members page after leaving it and
 * after a reload; its link can be copied again only where the device still has it; taking it back
 * makes the link worthless at the server; and „Inhaber“ is given only after a question.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { newDevice, setUpCompany, test, unlock } from "./account.ts";
import { createVault, openTeam, openVaults, personJoins } from "./company.ts";

test.use({ locale: "de-DE" });

const openMembers = async (page: Page) => {
  await page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true }).first().click();
  await openTeam(page, "Mitglieder");
};
const invitations = (page: Page) => page.getByRole("list", { name: "Offene Einladungen" });

test.describe("open invitations", { tag: "@phone" }, () => {
  test("Jonas finds Max's invitation again, takes it back, and the link no longer works", async ({
    page,
    browser,
  }) => {
    await setUpCompany(page);
    await openMembers(page);
    await expect(invitations(page)).toHaveCount(0);
    // Every request from here on, also while the device has the link
    const sent: string[] = [];
    page.on("request", (request) => sent.push(`${request.url()} ${request.postData() ?? ""}`));
    await page.getByLabel("Name", { exact: true }).fill("Max");
    await page.getByRole("button", { name: "Einladen" }).click();
    const link = await page.getByLabel("Einladungslink").inputValue();
    const row = invitations(page).getByRole("listitem").filter({ hasText: "Max" });
    await expect(row).toContainText(
      /Eingeladen am \d{2}\.\d{2}\.\d{4} · gültig bis \d{2}\.\d{2}\.\d{4}/,
    );

    // Away and back: the form is empty again, the invitation and its link are still there
    await openMembers(page);
    await expect(page.getByLabel("Einladungslink")).toHaveCount(0);
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: "Link kopieren für Max" })).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);

    // After a reload the device has forgotten the link; the invitation itself comes from the server
    await page.reload();
    await unlock(page);
    await openMembers(page);
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: "Link kopieren für Max" })).toHaveCount(0);

    await row.getByRole("button", { name: "Einladung für Max zurücknehmen" }).click();
    await expect(invitations(page)).toHaveCount(0);
    // Neither the token nor the secret of the link went to the server on the way
    const fragment = new URLSearchParams(link.split("#")[1]);
    const secrets = [fragment.get("s"), fragment.get("token")];
    expect(secrets.every((secret) => (secret ?? "").length >= 43)).toBe(true);
    expect(sent.some((request) => request.includes("/api/invitations"))).toBe(true);
    for (const request of sent)
      for (const secret of secrets) expect(request).not.toContain(secret ?? "");

    // Max opens the link he got before: the server knows no such invitation any more
    const max = await newDevice(browser);
    const sentByMax: string[] = [];
    max.on("request", (request) =>
      sentByMax.push(
        `${request.url()} ${JSON.stringify(request.headers())} ${request.postData() ?? ""}`,
      ),
    );
    await max.goto(link);
    // #326: who invites and to which company, from the part of the link no server sees
    const names = max.getByTestId("invite-names");
    await expect(names).toContainText(/Eingeladen von.+Firma/);
    await expect(names).toContainText("geprüft ist es nicht");
    await max.getByLabel("Passphrase", { exact: true }).fill("Max Werkstatt Rohr Zange");
    await max.getByLabel("Passphrase wiederholen").fill("Max Werkstatt Rohr Zange");
    const answer = max.waitForResponse((response) => response.url().endsWith("/accept"));
    await max.getByRole("button", { name: "Konto anlegen" }).click();
    expect((await answer).status()).toBe(410);
    await expect(max.getByRole("alert")).toHaveText("Diese Einladung gilt nicht mehr.");
    for (const name of [fragment.get("by"), fragment.get("company")])
      for (const request of sentByMax) {
        expect(name).toBeTruthy();
        expect(request).not.toContain(name ?? "");
        expect(request).not.toContain(encodeURIComponent(name ?? ""));
      }
    await openMembers(page);
    await expect(page.getByRole("list", { name: "Mitglieder" }).getByRole("listitem")).toHaveCount(
      1,
    );
  });

  test("locking forgets the link, also without loading the page anew", async ({ page }) => {
    await setUpCompany(page);
    await openMembers(page);
    await page.getByLabel("Name", { exact: true }).fill("Max");
    await page.getByRole("button", { name: "Einladen" }).click();
    const row = invitations(page).getByRole("listitem").filter({ hasText: "Max" });
    const copy = row.getByRole("button", { name: "Link kopieren für Max" });
    await expect(copy).toBeVisible();

    // The rail on the desktop, the header on a phone
    await page
      .getByRole("button", { name: "Sperren", exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await unlock(page);
    await openMembers(page);
    // The same page, never reloaded: the link lived in the unlocked frame only (P-08)
    await expect(row).toBeVisible();
    await expect(copy).toHaveCount(0);
    await expect(page.getByLabel("Einladungslink")).toHaveCount(0);
  });

  test("an accepted invitation is no open one any more, and confirming asks for no code", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    await personJoins(page, browser, "Anna", "Anna Heizung Bad Fliese", { confirm: false });
    await openMembers(page);
    await expect(invitations(page)).toHaveCount(0);
    const anna = page
      .getByRole("list", { name: "Mitglieder" })
      .getByRole("listitem")
      .filter({ hasText: "Anna" });
    // P-08: the device checks Anna's keys against the invitation itself; one click, no code
    await anna.getByRole("button", { name: "Bestätigen" }).click();
    await expect(anna).toContainText("Bestätigt");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("link", { name: /Mitteilungen/ })
      .filter({ visible: true })
      .first()
      .click();
    const note = page.getByText("Anna hat deine Einladung angenommen.");
    await expect(note).toBeVisible();
    await expect(note).not.toContainText("Code");
  });

  test("Jonas makes Anna an owner only after he said yes to the question", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    await personJoins(page, browser, "Anna", "Anna Heizung Bad Fliese");
    const role = page.getByLabel("Rolle von Anna");
    await role.selectOption("owner");
    const question = page.getByRole("dialog", { name: "Anna zum Inhaber machen?" });
    await expect(question).toBeVisible();
    await question.getByRole("button", { name: "Abbrechen" }).click();
    await expect(question).toBeHidden();
    await expect(role).toHaveValue("member");
    await openMembers(page);
    await expect(role).toHaveValue("member");

    await role.selectOption("owner");
    await question.getByRole("button", { name: "Zum Inhaber machen" }).click();
    await expect(question).toBeHidden();
    await expect(role).toHaveValue("owner");
    await openMembers(page);
    await expect(role).toHaveValue("owner");
  });

  test("confirming Anna, Jonas gives her a vault at once, and she sees it", async ({
    page,
    browser,
  }) => {
    test.slow();
    await setUpCompany(page);
    await openVaults(page);
    await createVault(page, "Büro");
    const anna = await personJoins(page, browser, "Anna", "Anna Heizung Bad Fliese", {
      confirm: false,
    });
    await openMembers(page);
    const row = page
      .getByRole("list", { name: "Mitglieder" })
      .getByRole("listitem")
      .filter({ hasText: "Anna" });
    await row.getByRole("button", { name: "Bestätigen" }).click();
    const offer = page.getByRole("dialog", { name: "Tresore für Anna" });
    await expect(offer).toBeVisible();
    await expect(offer.getByRole("combobox")).toHaveCount(1);
    await expect(offer.getByRole("button", { name: "Freigeben" })).toBeDisabled();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(violations.map((v) => v.id)).toEqual([]);
    await offer.getByLabel("Büro").selectOption({ label: "Lesen" });
    await offer.getByRole("button", { name: "Freigeben" }).click();
    await expect(offer).toBeHidden();
    await expect(row).toContainText("Bestätigt");
    // Her device finds out by itself that she is confirmed, and has the vault then
    await openVaults(anna);
    await expect(anna.getByRole("button", { name: /Büro/ }).first()).toBeVisible({
      timeout: 30_000,
    });
  });
});
