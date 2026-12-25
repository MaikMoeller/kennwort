/**
 * The pictures for the Chrome Web Store and addons.mozilla.org (#278), written to
 * apps/extension/store/images: four screenshots of 1280 × 800 in German and in English, the small
 * promo tile of 440 × 280, from the real extension and the logo of the web app. Every name, password and address is made up.
 * Not a test: `bun run store-images`, by hand, whenever the look of the extension changes.
 * Sizes: apps/extension/store/README.md, "Sources".
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { newDevice, PASSPHRASE, setUpCompany, unlock } from "../account.ts";
import { addEntry } from "../entries.ts";
import { launchExtension, openPopup } from "../extension.ts";
import { addWifi, connectPopup, settle } from "./capture.ts";

const root = join(import.meta.dirname, "..", "..");
const images = join(root, "apps", "extension", "store", "images");
const logo = readFileSync(join(root, "apps/web/public/icons/icon.svg"), "utf8");
const dataUrl = (type: string, bytes: string | Buffer) =>
  `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;

const SITE = "portal.weber-haustechnik.test";
const LOOK_ALIKE = "portal-weber-haustechnik.test";
const NEW_SITE = "lager.weber-haustechnik.test";
const PASSWORD = "Kupfer-Rohr-17!";

const TEXTS = {
  de: {
    locale: "de-DE",
    portal: "Großhandel Portal",
    others: ["Hausbank", "Buchhaltung"],
    wifi: "Büro-WLAN",
    title: "Kundenportal",
    lead: "Bestellungen, Lieferscheine und Rechnungen",
    username: "Benutzername",
    password: "Passwort",
    signIn: "Anmelden",
    welcome: "Willkommen im Lager",
    fill: "Großhandel Portal ausfüllen",
    save: "Speichern",
    warning: `Ist das wirklich ${SITE}?`,
  },
  en: {
    locale: "en-US",
    portal: "Wholesale portal",
    others: ["Bank", "Accounting"],
    wifi: "Office Wi-Fi",
    title: "Customer portal",
    lead: "Orders, delivery notes and invoices",
    username: "Username",
    password: "Password",
    signIn: "Sign in",
    welcome: "Welcome to the warehouse",
    fill: "Fill in Wholesale portal",
    save: "Save",
    warning: `Is this really ${SITE}?`,
  },
} as const;
type Language = keyof typeof TEXTS;
type Texts = (typeof TEXTS)[Language];

const page = (language: Language, title: string, body: string) =>
  `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>${title}</title><style>
  body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #1e293b; background: #eef2f6 }
  header { padding: 18px 40px; background: #1f4e6b; color: #fff; font-weight: 600 }
  main { width: 380px; margin: 90px 0 0 200px; padding: 32px; background: #fff; border-radius: 12px }
  h1 { margin: 0; font-size: 26px } p { margin: 4px 0 24px; color: #475569 }
  label { display: block; margin-bottom: 16px; font-size: 14px }
  input { box-sizing: border-box; width: 100%; margin-top: 4px; padding: 10px; font: inherit;
    border: 1px solid #94a3b8; border-radius: 6px }
  button { padding: 10px 20px; font: inherit; color: #fff; background: #1f4e6b; border: 0;
    border-radius: 6px }</style><header>Weber Haustechnik</header><main>${body}</main></html>`;

const loginPage = (language: Language, t: Texts) =>
  page(
    language,
    t.title,
    `<h1>${t.title}</h1><p>${t.lead}</p><form method="post" action="/welcome">
    <label>${t.username}<input name="user" autocomplete="username"></label>
    <label>${t.password}<input name="pass" type="password" autocomplete="current-password"></label>
    <button>${t.signIn}</button></form>`,
  );

/** A company with a few logins, made in the web app; the entry forms are driven in German */
const setUp = async (browser: Browser, t: Texts) => {
  const first = await browser.newContext({ locale: t.locale, baseURL: "http://localhost:5176" });
  const start = await first.newPage();
  const vault = start.waitForResponse(
    (r) => r.request().method() === "POST" && /\/api\/vaults\/[^/]+\/log$/.test(r.url()),
  );
  const owner = await setUpCompany(start, PASSPHRASE, {
    company: "Weber Haustechnik",
    owner: "Jonas Weber",
  });
  await vault;
  await first.close();
  const web = await newDevice(browser);
  await web.addInitScript(
    (device) => localStorage.setItem("kennwort-device", device),
    owner.device,
  );
  await web.goto("/entries");
  await unlock(web);
  const website = `https://${SITE}/login`;
  await addEntry(web, { title: t.portal, username: "jonas.weber", password: PASSWORD, website });
  for (const [index, title] of t.others.entries())
    await addEntry(web, {
      title,
      username: "weber-haustechnik",
      password: `Rohr-Ventil-${index}!`,
    });
  await addWifi(web, { title: t.wifi, ssid: "Weber-Buero", password: "Heizung-Wasser-Licht-42" });
  await web.context().close();
  const { accountId } = JSON.parse(owner.device) as { accountId: string };
  return { accountId, secretKey: owner.secretKey };
};

const shoot = async (tab: Page, name: string) => {
  await settle(tab);
  await tab.screenshot({ path: join(images, name), animations: "disabled", caret: "hide" });
};

/** The menu's or the prompt's frame in the page, once it takes clicks (it is visible then) */
const extensionFrame = async (tab: Page, path: string) => {
  const find = () => tab.frames().find((frame) => frame.url().includes(path));
  await expect.poll(() => find() !== undefined, { timeout: 20_000 }).toBe(true);
  const frame = find();
  if (!frame) throw new Error(`no frame ${path}`);
  await expect(frame.locator("main")).toHaveAttribute("data-armed", "true", { timeout: 30_000 });
  return frame;
};

const signIn = async (tab: Page, t: Texts, host: string, username: string, password: string) => {
  await tab.goto(`https://${host}/login`);
  await tab.getByLabel(t.username).fill(username);
  await tab.getByLabel(t.password).fill(password);
};

/** The popup at the top right of the page, where the browser opens it */
const popupOverPage = async (context: BrowserContext, tab: Page, popup: Page) => {
  await settle(popup);
  const over = dataUrl("image/png", await popup.screenshot({ animations: "disabled" }));
  const under = dataUrl("image/png", await tab.screenshot({ animations: "disabled" }));
  const both = await context.newPage();
  await both.setViewportSize({ width: 1280, height: 800 });
  await both.setContent(`<style>body { margin: 0; background: url(${under}) }
    img { position: fixed; top: 8px; right: 24px; border-radius: 8px;
      box-shadow: 0 0 0 1px #0002, 0 12px 32px #0004 }</style><img src="${over}">`);
  return both;
};

const screenshots = async (browser: Browser, language: Language) => {
  const t = TEXTS[language];
  const account = await setUp(browser, t);
  const { context, close } = await launchExtension(t.locale, "light", "e2e");
  try {
    await context.route("https://*.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: route.request().url().endsWith("/welcome")
          ? page(language, t.welcome, `<h1>${t.welcome}</h1><p>${t.lead}</p>`)
          : loginPage(language, t),
      }),
    );
    const tab = context.pages()[0] ?? (await context.newPage());
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.goto(`https://${SITE}/login`);

    const popup = await openPopup(context);
    await connectPopup(popup, language, account);
    await expect(popup.getByRole("listitem").first()).toBeVisible({ timeout: 30_000 });
    await popup.setViewportSize({ width: 360, height: 600 });
    const both = await popupOverPage(context, tab, popup);
    await shoot(both, `${language}-1-popup.png`);
    await both.close();
    await popup.close();

    await tab.getByLabel(t.username).click();
    const menu = await extensionFrame(tab, "/src/menu/menu.html");
    await expect(menu.getByRole("button", { name: t.fill })).toBeVisible();
    await shoot(tab, `${language}-2-fill.png`);

    await signIn(tab, t, NEW_SITE, "jonas.weber", "Muffe-Bogen-23!");
    await tab.getByLabel(t.password).press("Enter");
    const save = await extensionFrame(tab, "/src/prompt/prompt.html");
    await expect(save.getByRole("button", { name: t.save, exact: true })).toBeVisible();
    await shoot(tab, `${language}-3-save.png`);

    await signIn(tab, t, LOOK_ALIKE, "jonas.weber", PASSWORD);
    await tab.keyboard.press("Tab");
    const warning = await extensionFrame(tab, "/src/prompt/prompt.html");
    await expect(warning.getByText(t.warning)).toBeVisible();
    await shoot(tab, `${language}-4-warning.png`);
  } finally {
    await close();
  }
};

/** The promo tile: the logo alone, without text, as it is the same in every language */
const promoTile = async (tab: Page) => {
  await tab.setViewportSize({ width: 440, height: 280 });
  await tab.setContent(`<style>body { margin: 0; height: 280px; display: grid; place-items: center;
    background: #1f4e6b } svg { width: 144px }</style>${logo}`);
  await tab.screenshot({ path: join(images, "promo-440x280.png") });
};

test("promo tile", async ({ page: tab }) => {
  mkdirSync(images, { recursive: true });
  await promoTile(tab);
});

for (const language of ["de", "en"] as const)
  test(`store screenshots (${language})`, async ({ browser }) => {
    test.setTimeout(300_000);
    mkdirSync(images, { recursive: true });
    await screenshots(browser, language);
  });
