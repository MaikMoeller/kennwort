/**
 * #270: user name and password are copied from the list, without opening the entry: with the mouse
 * on hover, with the keyboard behind one tab stop, and on a touch screen, which has no hover, with
 * the password's button on every row. The clipboard is cleared as after a copy in the open entry.
 */
import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { readClipboard } from "./clipboard.ts";
import { addEntry } from "./entries.ts";

// The full Chromium, as in clipboard.spec.ts: the headless shell refuses to write in a gesture
test.use({ locale: "de-DE", ...(process.env.CHROMIUM_PATH ? {} : { channel: "chromium" }) });

const PASSWORD = "sommer2019";
const button = (page: Page, field: string, title = "Sparkasse") =>
  page.getByRole("button", { name: `${field} von ${title} kopieren` });
const option = (page: Page, title: string) => page.getByRole("option", { name: title });
const badge = (page: Page) => option(page, "Sparkasse").getByText("ändern", { exact: true });
const opacity = (page: Page, title: string) =>
  button(page, "Passwort", title).evaluate(
    (el) => getComputedStyle(el.parentElement as Element).opacity,
  );

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};

/** The list with a login that is „Zum Ändern“, one that is not, and a login without either value */
const list = async (page: Page) => {
  await setUpCompany(page);
  const back = () =>
    page.getByRole("link", { name: "Einträge" }).filter({ visible: true }).first().click();
  await addEntry(page, { title: "Sparkasse", username: "weber", password: PASSWORD });
  await back();
  await addEntry(page, { title: "DATEV", username: "jonas", password: "Kessel-Pumpe-2027!" });
  await back();
  await addEntry(page, { title: "Leer", website: "https://leer.test" });
  await back();
  await expect(page).toHaveURL(/\/entries$/);
  await expect(option(page, "Leer")).toBeVisible();
};

/** What is on the clipboard, read by a page beside the app (clipboard.ts) */
const copied = async (page: Page, context: BrowserContext) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const text = await readClipboard(context, page.url());
  await page.bringToFront();
  return text;
};

/**
 * Only the text grows, as with Firefox's „Zoom text only“ or Android's font size: the rows grow with
 * it, and each button stays in its row
 */
const growText = async (page: Page, mouse: boolean) => {
  for (const scale of [1.5, 2]) {
    // A sheet made by script: the app's CSP lets no style element in
    await page.evaluate((by) => {
      const sheet = new CSSStyleSheet();
      const size = (name: string, px: number) =>
        `[role=option] .${CSS.escape(name)}, [aria-hidden] > .${CSS.escape(name)} { font-size: ${px * by}px }`;
      sheet.replaceSync(size("text-[13px]", 13) + size("text-xs", 12));
      document.adoptedStyleSheets = [sheet];
    }, scale);
    for (const title of ["DATEV", "Sparkasse"]) {
      if (mouse) await option(page, title).hover();
      const misplaced = () =>
        button(page, "Passwort", title).evaluate((el, name) => {
          const options = [...document.querySelectorAll('[role="option"]')];
          const row = options.find((o) => o.querySelector(".truncate")?.textContent === name);
          const at = (e?: Element | null) => e?.getBoundingClientRect() ?? new DOMRect();
          const inRow = (e?: Element | null) =>
            at(e).height > 0 && at(e).top >= at(row).top && at(e).bottom <= at(row).bottom;
          const lines = [...(row?.querySelectorAll(".truncate") ?? [])];
          const overlaps = options.some((o, i) => i > 0 && at(o).top < at(options[i - 1]).bottom);
          return [el, ...lines].filter((e) => !inRow(e)).length + (overlaps ? 1 : 0);
        }, title);
      await expect.poll(misplaced, `${title} at ${scale}`).toBe(0);
    }
  }
  await page.evaluate(() => {
    document.adoptedStyleSheets = [];
  });
};

test("Jonas copies both with the mouse and with the keyboard, and nothing opens or moves", async ({
  page,
  context,
}) => {
  await list(page);
  await page.getByRole("heading", { level: 1 }).hover();
  await expect(button(page, "Passwort")).toHaveCount(0);
  expect(await opacity(page, "DATEV")).toBe("0");
  const before = [await option(page, "Sparkasse").boundingBox(), await badge(page).boundingBox()];

  await option(page, "Sparkasse").hover();
  expect(await opacity(page, "Sparkasse")).toBe("1");
  expect(await opacity(page, "DATEV")).toBe("0");
  await axe(page);
  await expect(badge(page)).toBeVisible();
  expect([await option(page, "Sparkasse").boundingBox(), await badge(page).boundingBox()]).toEqual(
    before,
  );
  // Beside the badge, on the same row
  const place = await button(page, "Benutzername").boundingBox();
  const [row, mark] = before;
  if (!place || !row || !mark) throw new Error("not shown");
  expect(place.x).toBeGreaterThanOrEqual(mark.x + mark.width);
  expect(place.y).toBeGreaterThan(row.y);
  expect(place.y + place.height).toBeLessThan(row.y + row.height);

  // On the button the row stays lit, though its option is not hovered any more
  await button(page, "Benutzername").hover();
  expect(await opacity(page, "Sparkasse")).toBe("1");
  await button(page, "Benutzername").click();
  await expect(page.getByText(/^Benutzername kopiert\./)).toBeVisible();
  expect(await copied(page, context)).toBe("weber");
  await option(page, "Sparkasse").hover();
  await button(page, "Passwort").click();
  await expect(page.getByText(/^Passwort kopiert\./)).toBeVisible();
  expect(await copied(page, context)).toBe(PASSWORD);

  await test.step("one tab stop after the list, then the arrows", async () => {
    await page.getByRole("heading", { level: 1 }).hover();
    await page.getByRole("listbox").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Home");
    await expect(button(page, "Passwort", "DATEV")).toBeFocused();
    expect(await opacity(page, "DATEV")).toBe("1");
    await page.keyboard.press("Enter");
    await expect.poll(() => copied(page, context)).toBe("Kessel-Pumpe-2027!");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("toolbar").locator(":focus")).toHaveCount(0);
  });
  await expect(page).toHaveURL(/\/entries$/);
  expect(await page.content()).not.toContain(PASSWORD);
  await growText(page, true);

  await test.step("locked, neither a button nor the password is left", async () => {
    await page.getByRole("button", { name: "Sperren", exact: true }).first().click();
    await expect(page.locator("input[type=password]")).toBeVisible();
    await expect(page.getByRole("toolbar")).toHaveCount(0);
    expect(await page.content()).not.toContain(PASSWORD);
  });
});

// #272: under xl the list is narrower, so the title gets the room of the second button
test("on a narrow window the mouse copies the password, and the entry has the user name", async ({
  page,
  context,
}) => {
  await list(page);
  for (const width of [768, 1024]) {
    await page.setViewportSize({ width, height: 768 });
    await option(page, "Sparkasse").hover();
    expect(await opacity(page, "Sparkasse")).toBe("1");
    await expect(button(page, "Benutzername")).toHaveCount(0);
    const mark = await badge(page).boundingBox();
    const copy = await button(page, "Passwort").boundingBox();
    if (!mark || !copy) throw new Error("not shown");
    expect(copy.x).toBeGreaterThanOrEqual(mark.x + mark.width);
    // No room kept for a second button
    expect(copy.x - (mark.x + mark.width)).toBeLessThan(copy.width);
  }
  await button(page, "Passwort").click();
  await expect(page.getByText(/^Passwort kopiert\./)).toBeVisible();
  expect(await copied(page, context)).toBe(PASSWORD);
  await option(page, "Sparkasse").click();
  await page.getByRole("button", { name: "Benutzername kopieren", exact: true }).click();
  await expect.poll(() => copied(page, context)).toBe("weber");
});

test("the clipboard is cleared as after a copy in the open entry", async ({ page, browser }) => {
  await list(page);
  await page.clock.install();
  await option(page, "Sparkasse").hover();
  await button(page, "Passwort").click();
  await expect(page.getByText(/^Passwort kopiert\./)).toBeVisible();
  await page.clock.runFor(30_000);
  const other = await browser.newContext();
  await expect.poll(() => copied(page, other)).toBe("");
  await other.close();
});

const touch = [
  { name: "a phone", viewport: { width: 412, height: 839 } },
  { name: "a tablet", viewport: { width: 1180, height: 820 } },
];
for (const { name, viewport } of touch)
  test.describe(name, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    test("shows the password's button on every row, big enough for a finger", async ({
      page,
      context,
    }) => {
      await list(page);
      await expect(button(page, "Benutzername")).toBeHidden();
      await expect(button(page, "Passwort", "Leer")).toHaveCount(0);
      expect(await opacity(page, "Sparkasse")).toBe("1");
      const box = await button(page, "Passwort").boundingBox();
      expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
      await expect(badge(page)).toBeVisible();
      await axe(page);
      await growText(page, false);
      await button(page, "Passwort").tap();
      await expect(page.getByText(/^Passwort kopiert\./)).toBeVisible();
      expect(await copied(page, context)).toBe(PASSWORD);
      await expect(page).toHaveURL(/\/entries$/);
      await option(page, "DATEV").tap();
      await expect(page.getByRole("heading", { level: 1, name: "DATEV" })).toBeVisible();
    });
  });
