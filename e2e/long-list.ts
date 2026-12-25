/**
 * A list longer than any screen (#292), for entry-long-list.spec.ts and, in Firefox and WebKit,
 * engines/long-list.spec.ts: a company with many logins, and whether every row lies where it would
 * if the browser drew all of them.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";

export const COUNT = 200;
export const titleOf = (n: number) => `Eintrag ${String(n).padStart(3, "0")}`;
const passwordOf = (n: number) => `Rohr-Ventil-${n}!`;

/** A company whose owner has `COUNT` logins, brought in as a file from Chrome */
export const longList = async (page: Page) => {
  test.slow();
  const owner = await setUpCompany(page);
  const csv = Array.from({ length: COUNT }, (_, i) => i + 1).map(
    (n) => `${titleOf(n)},https://nr${n}.example,jonas${n},${passwordOf(n)}`,
  );
  const link = page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true });
  await link.first().click();
  await page.getByRole("tab", { name: "Daten" }).click();
  await page.getByRole("button", { name: "Importieren" }).click();
  await page.getByRole("button", { name: /^Chrome/ }).click();
  await page.getByLabel("Exportdatei wählen").setInputFiles({
    name: "chrome.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(["name,url,username,password", ...csv].join("\n")),
  });
  await page.getByRole("button", { name: `${COUNT} Einträge importieren` }).click();
  await expect(page.getByText(`${COUNT} Einträge importiert.`)).toBeVisible({ timeout: 60_000 });
  await page
    .getByRole("link", { name: "Einträge", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await expect(rows(page)).toHaveCount(COUNT);
  return owner;
};

export const listbox = (page: Page) => page.getByRole("listbox", { name: "Alle Einträge" });
export const rows = (page: Page) => listbox(page).getByRole("option");
export const row = (page: Page, n: number) => rows(page).filter({ hasText: titleOf(n) });
export const copy = (page: Page, n: number) =>
  page.getByRole("button", { name: `Passwort von ${titleOf(n)} kopieren` });
export const scroller = (page: Page) => listbox(page).locator("xpath=ancestor::div[2]");
export const scrollTop = (page: Page) => scroller(page).evaluate((el) => el.scrollTop);
export const scrollTo = (page: Page, top: number) =>
  scroller(page).evaluate((el, to) => {
    el.scrollTop = to;
  }, top);

/** The rows on the screen are the ones a list of equal rows has there, each with its button in it */
export const expectInPlace = async (page: Page, buttons: boolean) => {
  const misplaced = () =>
    scroller(page).evaluate((el, withButtons) => {
      const view = el.getBoundingClientRect();
      const all = [...el.querySelectorAll('[role="option"]')];
      // The list's own padding, then rows of one height with 2 px between them
      const list = el.querySelector('[role="listbox"]') as Element;
      const top = list.getBoundingClientRect().top + 4;
      const seen = all.flatMap((option, i) => {
        const at = option.getBoundingClientRect();
        return at.top >= view.top && at.bottom <= view.bottom ? [{ option, at, i }] : [];
      });
      const wrong = seen.filter(({ option, at, i }) => {
        const title = option.querySelector(".truncate")?.textContent;
        const button = el.querySelector(`[role=toolbar] [aria-label*="Passwort von ${title}"]`);
        const box = button?.getBoundingClientRect();
        const apart = !box || box.top < at.top || box.bottom > at.bottom;
        const tooWide = at.right > list.getBoundingClientRect().right;
        return (
          tooWide || Math.abs(at.top - top - i * (at.height + 2)) > 1 || (withButtons && apart)
        );
      });
      return seen.length > 0 ? wrong.map(({ i }) => i) : ["no row"];
    }, buttons);
  await expect.poll(misplaced).toEqual([]);
};
export const inView = (locator: Locator) => expect(locator).toBeInViewport({ ratio: 0.9 });

/** Only the text grows to twice its size, as with Android's font size; the rows grow with it */
export const doubleText = (page: Page) =>
  page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    const size = (name: string, px: number) =>
      `[role=option] .${CSS.escape(name)}, [aria-hidden] > .${CSS.escape(name)} { font-size: ${px * 2}px }`;
    sheet.replaceSync(size("text-[13px]", 13) + size("text-xs", 12));
    document.adoptedStyleSheets = [sheet];
  });
