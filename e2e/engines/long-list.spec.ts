import { expect } from "@playwright/test";
import { test } from "../account.ts";
import {
  COUNT,
  doubleText,
  expectInPlace,
  inView,
  listbox,
  longList,
  row,
  scroller,
  scrollTo,
  scrollTop,
  titleOf,
} from "../long-list.ts";

// #292: the list leaves it to the browser to skip the rows far from the screen, and each engine does
// that in its own way: where rows lie, what the keys bring into view and where „back“ ends
test("a long list keeps every row and the scroll position in its place", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 839 });
  await longList(page);
  const height = () => scroller(page).evaluate((el) => el.scrollHeight);
  await scrollTo(page, (await height()) / 2);
  await expectInPlace(page, false);

  await test.step("back to the same place after opening an entry", async () => {
    // In full view already, so the click itself scrolls nothing
    await inView(row(page, 105));
    const before = await scrollTop(page);
    await row(page, 105).click();
    await expect(page.getByRole("heading", { level: 1, name: titleOf(105) })).toBeVisible();
    await page.goBack();
    await inView(row(page, 105));
    expect(await scrollTop(page)).toBe(before);
  });

  await test.step("a wider window, where rows are lower, and back", async () => {
    for (const width of [900, 412]) {
      await page.setViewportSize({ width, height: 839 });
      await expectInPlace(page, false);
    }
  });

  await test.step("End and Home bring the opened entry into view", async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await listbox(page).focus();
    for (const [key, n] of [
      ["End", COUNT],
      ["Home", 1],
    ] as const) {
      await page.keyboard.press(key);
      await expect(page.getByRole("heading", { level: 1, name: titleOf(n) })).toBeVisible();
      await inView(row(page, n));
    }
  });

  await test.step("text at 200 %", async () => {
    await doubleText(page);
    for (const part of [0.9, 0.4]) {
      await scrollTo(page, (await height()) * part);
      await expectInPlace(page, false);
    }
  });
});
