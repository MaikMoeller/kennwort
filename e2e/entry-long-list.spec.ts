/**
 * A list longer than any screen (#292): the browser skips the rows far from the screen, and nobody
 * may notice. Keys, search, find in page, scroll position, copy buttons and choosing several entries
 * work on rows that were never drawn, and every row lies where it would if all were.
 */
import { expect } from "@playwright/test";
import { newDevice, test, unlock } from "./account.ts";
import {
  COUNT,
  copy,
  doubleText,
  expectInPlace,
  inView,
  listbox,
  longList,
  row,
  rows,
  scroller,
  scrollTo,
  scrollTop,
  titleOf,
} from "./long-list.ts";

test.use({ locale: "de-DE", ...(process.env.CHROMIUM_PATH ? {} : { channel: "chromium" }) });

test("keys, search and find in page reach rows that were never drawn", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await longList(page);
  const height = await scroller(page).evaluate((el) => el.scrollHeight);
  const opened = (n: number) => page.getByRole("heading", { level: 1, name: titleOf(n) });

  await test.step("find in page finds the last entry, and it stays marked when its row is drawn", async () => {
    const last = titleOf(COUNT);
    // As the browser's own search does: it marks the text and brings it into view
    expect(await page.evaluate((text) => (window as never as Finds).find(text), last)).toBe(true);
    await scrollTo(page, height);
    await inView(row(page, COUNT));
    await expectInPlace(page, false);
    expect(await page.evaluate(() => String(getSelection()))).toBe(last);
  });

  await test.step("End, Home and the arrows open the entry and bring its row into view", async () => {
    await scrollTo(page, 0);
    await listbox(page).focus();
    for (const [key, n] of [
      ["End", COUNT],
      ["ArrowUp", COUNT - 1],
      ["Home", 1],
    ] as const) {
      await page.keyboard.press(key);
      await expect(opened(n)).toBeVisible();
      await inView(row(page, n));
      await expect(row(page, n)).toHaveAttribute("aria-selected", "true");
    }
    for (const n of Array.from({ length: 40 }, (_, i) => i + 2)) {
      await page.keyboard.press("ArrowDown");
      await expect(opened(n)).toBeVisible();
    }
    await inView(row(page, 41));
    await expect(listbox(page)).toBeFocused();
    const active = await listbox(page).getAttribute("aria-activedescendant");
    expect(active).toBe(await row(page, 41).getAttribute("id"));
    await expect(listbox(page).locator('[aria-selected="true"]')).toHaveCount(1);
  });

  await test.step("a screen reader hears the number and the place of a row far down", async () => {
    // The browser hands on only the options near the screen, so each says itself where it stands
    await scrollTo(page, height / 2);
    await expectInPlace(page, false);
    const session = await page.context().newCDPSession(page);
    const heard = async () => {
      const { nodes } = await session.send("Accessibility.getFullAXTree");
      return nodes.filter((n) => n.role?.value === "option").map((n) => String(n.name?.value));
    };
    await expect.poll(heard).toContain(`${titleOf(100)} jonas100`);
    for (const n of [1, 100, COUNT]) {
      await expect(row(page, n)).toHaveAttribute("aria-posinset", String(n));
      await expect(row(page, n)).toHaveAttribute("aria-setsize", String(COUNT));
    }
    await session.detach();
  });

  await test.step("the mouse copies from a row far down", async () => {
    await scrollTo(page, height / 2);
    await expectInPlace(page, false);
    await row(page, 100).hover();
    const [button, at] = [await copy(page, 100).boundingBox(), await row(page, 100).boundingBox()];
    if (!button || !at) throw new Error("not shown");
    expect(button.y).toBeGreaterThan(at.y);
    expect(button.y + button.height).toBeLessThan(at.y + at.height);
  });

  await test.step("typing narrows to a row far down, and clearing gives all of them back", async () => {
    await page.keyboard.press("/");
    await page.keyboard.type("jonas187");
    await expect(rows(page)).toHaveCount(1);
    await inView(row(page, 187));
    await expect(row(page, 187)).toHaveAttribute("aria-setsize", "1");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Delete");
    await expect(rows(page)).toHaveCount(COUNT);
    expect(await scroller(page).evaluate((el) => el.scrollHeight)).toBe(height);
  });
});
type Finds = { find: (text: string) => boolean };

test("choosing several entries reaches from the first to the last", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await longList(page);
  await page.getByRole("button", { name: "Auswählen", exact: true }).click();
  const boxes = page.getByRole("checkbox");
  await expect(boxes).toHaveCount(COUNT);
  for (const n of [1, 100, COUNT]) await page.getByRole("checkbox", { name: titleOf(n) }).check();
  await expect(page.getByRole("status").filter({ hasText: "3 ausgewählt" })).toBeVisible();
  await page.getByRole("button", { name: "Löschen …" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
  await expect(rows(page)).toHaveCount(COUNT - 3);
  await expect(row(page, 100)).toHaveCount(0);
  await expect(row(page, 101)).toHaveAttribute("aria-posinset", "99");
});

// #325: a click with Shift on a title does not reach the checkbox by itself in every browser
test("choosing a run of rows, by mouse and keyboard, and all that a search finds", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await longList(page);
  await page.getByRole("button", { name: "Auswählen", exact: true }).click();
  const box = (n: number) => page.getByRole("checkbox", { name: titleOf(n) });
  const status = page.getByRole("status").filter({ hasText: "ausgewählt" });
  await page.getByText(titleOf(2), { exact: true }).click();
  await page.getByText(titleOf(6), { exact: true }).click({ modifiers: ["Shift"] });
  await expect(status).toHaveText("5 ausgewählt");
  expect(await page.evaluate(() => String(getSelection()))).toBe("");
  await box(8).click({ modifiers: ["Shift"] });
  await expect(status).toHaveText("7 ausgewählt");
  await box(10).focus();
  await page.keyboard.press("Shift+Space");
  await expect(status).toHaveText("9 ausgewählt");
  await expect(box(9)).toBeChecked();

  await page.getByRole("searchbox").fill("jonas18");
  await expect(box(187)).toBeVisible();
  await page.getByRole("button", { name: /^Alle \d+ auswählen$/ }).click();
  await expect(page.getByRole("button", { name: "Auswahl aufheben" })).toBeVisible();
  const boxes = page.getByRole("checkbox");
  await expect(status).toHaveText(`${await boxes.count()} ausgewählt`);
  expect(await boxes.count()).toBeGreaterThan(5);
});

// #325: the bar stays at the top of the list and must not lie over the row that has the focus
for (const width of [360, 1280])
  test(`Shift+Tab never puts the focus under the bar at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await longList(page);
    await page.getByRole("button", { name: "Auswählen", exact: true }).click();
    await page.getByRole("checkbox", { name: titleOf(60) }).focus();
    for (const n of Array.from({ length: 40 }, (_, i) => 59 - i)) {
      await page.keyboard.press("Shift+Tab");
      const box = page.getByRole("checkbox", { name: titleOf(n) });
      await expect(box).toBeFocused();
      const covered = await box.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const top = document.elementFromPoint(x + width / 2, y + height / 2);
        return !el.closest("li")?.contains(top);
      });
      expect(covered, titleOf(n)).toBe(false);
    }
  });

test("a new entry above moves nothing away, also after a key", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const owner = await longList(page);
  const other = await newDevice(browser);
  await other.addInitScript(
    (device) => localStorage.setItem("kennwort-device", device),
    owner.device,
  );
  await other.goto("/entries");
  await unlock(other);
  const placeOf = async (n: number) => (await row(page, n).boundingBox())?.y ?? Number.NaN;
  const moved = async (n: number, change: () => Promise<void>) => {
    const before = await placeOf(n);
    await change();
    return Math.abs((await placeOf(n)) - before);
  };
  const add = (count: number) => async () => {
    await other.getByRole("button", { name: "Neu", exact: true }).first().click();
    await other.getByRole("form").getByLabel("Titel").fill("Aral");
    await other.getByRole("form").getByRole("button", { name: "Speichern" }).click();
    await expect(rows(page)).toHaveCount(count);
  };

  await test.step("after End the last row stays in view", async () => {
    await listbox(page).focus();
    await page.keyboard.press("End");
    await expect(page.getByRole("heading", { level: 1, name: titleOf(COUNT) })).toBeVisible();
    await inView(row(page, COUNT));
    // The list holds its rows again a moment after the key
    await expect
      .poll(() => listbox(page).evaluate((el) => getComputedStyle(el).overflowAnchor))
      .toBe("auto");
    expect(await moved(COUNT, add(COUNT + 1))).toBeLessThan(2);
    await inView(row(page, COUNT));
  });

  await test.step("under a mouse that does not move", async () => {
    await scrollTo(page, 5000);
    await inView(row(page, 98));
    expect(await moved(98, add(COUNT + 2))).toBeLessThan(2);
  });
  await other.context().close();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 412, height: 839 }, hasTouch: true, isMobile: true });

  test("back, turning it, large text and changes from another device keep the place", async ({
    page,
    browser,
  }) => {
    const owner = await longList(page);
    await scrollTo(page, 6000);
    await expectInPlace(page, true);

    await test.step("back to the same place after opening an entry", async () => {
      const before = await scrollTop(page);
      await row(page, 110).tap();
      await expect(page.getByRole("heading", { level: 1, name: titleOf(110) })).toBeVisible();
      await expect(listbox(page)).toBeHidden();
      await page.goBack();
      await inView(row(page, 110));
      expect(await scrollTop(page)).toBe(before);
      await expectInPlace(page, true);
    });

    await test.step("another device renames and deletes entries above", async () => {
      const other = await newDevice(browser);
      await other.addInitScript(
        (device) => localStorage.setItem("kennwort-device", device),
        owner.device,
      );
      await other.goto("/entries");
      await unlock(other);
      await row(other, 2).click();
      await other.getByRole("button", { name: "Bearbeiten" }).click();
      await other.getByRole("form").getByLabel("Titel").fill("Aral");
      await other.getByRole("form").getByRole("button", { name: "Speichern" }).click();
      await expect(rows(page).first()).toContainText("Aral");
      await inView(row(page, 110));
      await other.getByRole("link", { name: "Zurück" }).click();
      await row(other, 3).click();
      await other.getByRole("button", { name: "Weitere Aktionen" }).click();
      await other.getByRole("menuitem", { name: "Löschen …" }).click();
      await other.getByRole("alertdialog").getByRole("button", { name: "Löschen" }).click();
      await expect(rows(page)).toHaveCount(COUNT - 1);
      await inView(row(page, 110));
      await expectInPlace(page, true);
      await other.context().close();
    });

    await test.step("the phone is turned and back", async () => {
      for (const viewport of [
        { width: 839, height: 412 },
        { width: 412, height: 839 },
      ]) {
        await page.setViewportSize(viewport);
        await expectInPlace(page, true);
      }
    });

    await test.step("text at 200 % makes every row higher, also those not drawn yet", async () => {
      const before = await scroller(page).evaluate((el) => el.scrollHeight);
      await doubleText(page);
      const grown = () => scroller(page).evaluate((el) => el.scrollHeight);
      await expect.poll(grown).toBeGreaterThan(before * 1.1);
      const all = await grown();
      for (const part of [0.9, 0.3, 0]) {
        await scrollTo(page, all * part);
        await expectInPlace(page, true);
      }
      expect(await grown()).toBe(all);
    });
  });
});
