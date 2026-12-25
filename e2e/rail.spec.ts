/**
 * The rail on the desktop and the tablet (#272): every item shows its whole name, German and
 * English, also in a low window and with large text; list and entry keep their room; the count of
 * the notifications covers neither the bell nor its name.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { setUpCompany, test } from "./account.ts";
import { annaJoins, createVault, openVaults } from "./company.ts";
import { addEntry, unique } from "./entries.ts";

test.use({ locale: "de-DE" });

const railOf = (page: Page) =>
  page.getByRole("navigation", { name: /^(Hauptnavigation|Main navigation)$/ }).first();
const itemsOf = (page: Page) => railOf(page).locator('a, button, [role="img"]');
const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error("not visible");
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
};

/** Every item inside the window and the rail, its name inside the item */
const expectWhole = async (page: Page, names: string[]) => {
  await page.evaluate(() => document.fonts.ready);
  await expect(itemsOf(page)).toHaveCount(names.length);
  const rail = await boxOf(railOf(page));
  const height = page.viewportSize()?.height ?? 0;
  for (const [i, text] of names.entries()) {
    const item = itemsOf(page).nth(i);
    const box = await boxOf(item);
    const name = await boxOf(item.getByText(text, { exact: true }).first());
    expect(box.top, text).toBeGreaterThanOrEqual(0);
    expect(box.bottom, text).toBeLessThanOrEqual(height);
    expect(box.right, text).toBeLessThanOrEqual(rail.right);
    expect(name.left, text).toBeGreaterThanOrEqual(box.left);
    expect(name.right, text).toBeLessThanOrEqual(box.right);
    expect(name.bottom, text).toBeLessThanOrEqual(box.bottom);
    await expect(item).toBeInViewport({ ratio: 1 });
  }
};

const german = [
  "Einträge",
  "Generator",
  "Links",
  "Team",
  "Einstellungen",
  "Mitteilungen",
  "Sperren",
  "Konto",
];
const english = [
  "Entries",
  "Generator",
  "Links",
  "Team",
  "Settings",
  "Notifications",
  "Lock",
  "Account",
];

test("every item shows its whole name beside list and entry", async ({ page, open }) => {
  await open("/entries");
  await addEntry(page, { title: unique("Sparkasse") });
  for (const width of [768, 1024, 1280]) {
    await page.setViewportSize({ width, height: 600 });
    await expectWhole(page, german);
    const rail = await boxOf(railOf(page));
    expect(rail.right, `${width}px`).toBeLessThanOrEqual(88);
    // Under the icons alone the entry had 372 px on a tablet; the names take nothing from it
    const list = await boxOf(page.getByRole("region", { name: "Alle Einträge" }));
    expect(width - list.right, `${width}px`).toBeGreaterThanOrEqual(370);
  }
  // A larger font size of the browser: the names grow with it, and so does the rail
  await page.setViewportSize({ width: 1280, height: 800 });
  const before = await boxOf(railOf(page));
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "20px";
  });
  await expectWhole(page, german);
  expect((await boxOf(railOf(page))).right).toBeGreaterThan(before.right);
});

test("the narrower list on a tablet keeps the selected count free of the buttons", async ({
  page,
  open,
}) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  // „Verschieben …“ needs a second vault to move to
  await open("/entries");
  await openVaults(page);
  await createVault(page, unique("Lager"));
  await railOf(page).getByRole("link", { name: "Einträge" }).click();
  await addEntry(page, { title: unique("Router") });
  await page.getByRole("button", { name: "Auswählen" }).click();
  await page.getByRole("checkbox").first().check();
  const status = page.getByRole("status").filter({ hasText: "ausgewählt" });
  const count = await boxOf(status);
  const move = await boxOf(page.getByRole("button", { name: "Verschieben …" }));
  expect(count.bottom <= move.top || count.right <= move.left).toBe(true);
  expect(await status.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("shows the English names whole", async ({ page, open }) => {
  await open("/settings");
  await page.setViewportSize({ width: 768, height: 600 });
  await page.getByRole("radio", { name: "English" }).check();
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expectWhole(page, english);
});

// A phone held sideways: the items move closer together, so none hides behind the edge
test("a low window shows every item, and the unread count", async ({ page, browser }) => {
  await setUpCompany(page);
  await page.setViewportSize({ width: 844, height: 390 });
  await expectWhole(page, german);
  await annaJoins(page, browser);
  const bell = railOf(page).getByRole("link", { name: "Mitteilungen, 1 ungelesen" });
  await expect(bell).toBeInViewport({ ratio: 1 });
});

test("the edge of the rail shows that there is more to scroll to", async ({ page, open }) => {
  await open("/entries");
  const scroller = railOf(page).locator("> div").first();
  /** The padding beside the items, just above or below the edge: plain, or with the hint */
  const edge = async (side: "top" | "bottom") => {
    const box = await boxOf(scroller);
    const y = side === "top" ? box.top : box.bottom - 8;
    const image = await page.screenshot({ clip: { x: 1, y, width: 2, height: 8 } });
    return image.toString("base64");
  };
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1280, height: 800 });
    const plain = await edge("bottom");
    expect(await edge("top")).toBe(plain);
    await page.setViewportSize({ width: 844, height: 280 });
    expect(await edge("top")).toBe(plain);
    expect(await edge("bottom")).not.toBe(plain);
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect.poll(() => edge("bottom")).toBe(plain);
    expect(await edge("top")).not.toBe(plain);
    await scroller.evaluate((el) => el.scrollTo(0, 0));
  }
});

test("a window too low for all items scrolls them and keeps the lock", async ({ page, open }) => {
  await open("/entries");
  await page.setViewportSize({ width: 844, height: 280 });
  await expect(railOf(page).getByRole("button", { name: "Sperren" })).toBeInViewport({ ratio: 1 });
  const bell = railOf(page).getByRole("link", { name: "Mitteilungen" });
  await bell.focus();
  await expect(bell).toBeInViewport({ ratio: 1 });
});

test("the unread count covers neither the bell nor its name", async ({ page, browser }) => {
  await setUpCompany(page);
  await annaJoins(page, browser);
  const bell = railOf(page).getByRole("link", { name: "Mitteilungen, 1 ungelesen" });
  await expect(bell).toBeVisible();
  const count = await boxOf(bell.getByText("1", { exact: true }));
  const icon = await boxOf(bell.locator("svg"));
  const name = await boxOf(bell.getByText("Mitteilungen", { exact: true }));
  expect(count.left).toBeGreaterThanOrEqual(icon.right - 2);
  expect(count.bottom).toBeLessThanOrEqual(name.top);
  expect(count.right).toBeLessThanOrEqual((await boxOf(bell)).right);
});

test("text at 200 % does not push the list out of the window", async ({ page, open }) => {
  await open("/entries");
  const title = unique("Sparkasse");
  await addEntry(page, { title });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "32px";
  });
  const list = page.getByRole("region", { name: "Alle Einträge" });
  for (const width of [768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(await over(), `${width}px`).toBe(0);
    expect((await boxOf(list)).right, `${width}px`).toBeLessThanOrEqual(width);
    // It narrows to the room there is: nothing in it reaches over its edge, and the title stays
    expect(await list.evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px`).toBe(0);
    const name = await boxOf(page.getByRole("option", { name: title }).getByText(title).first());
    expect(name.right - name.left, `${width}px`).toBeGreaterThan(100);
  }
});
