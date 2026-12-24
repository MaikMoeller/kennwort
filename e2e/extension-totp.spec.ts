import { createHmac } from "node:crypto";
import { type BrowserContext, expect, type Frame, type Page, test } from "@playwright/test";
import { newDevice, PASSPHRASE, setUpCompany } from "./account.ts";
import { readClipboard } from "./clipboard.ts";
import { addEntry } from "./entries.ts";
import { extensionWorker, launchExtension, openPopup } from "./extension.ts";

// #183: one-time codes in the extension, in a real Chromium with the extension loaded, against
// test pages under .test. Jonas keeps the portal's login with its key for one-time codes; the
// extension fills the two steps of the sign-in, each after his click in the inline menu. The code
// is treated like the password (P-17): nothing without an action of the person, nothing on a host
// that is not exactly the entry's, nothing into a frame of another origin.
const SERVER = "http://localhost:5176";
const PORTAL = "https://portal.weber-haustechnik.test";
const LOGIN = `${PORTAL}/login`;
const CODE = `${PORTAL}/code`;
/** The login again, on a page that denies itself and its frames the Clipboard API */
const STRICT = `${PORTAL}/login?strict`;
const AUTO = `${PORTAL}/auto`;
const HIDDEN = `${PORTAL}/hidden`;
const WITH_WIDGET = `${PORTAL}/start`;
const WIDGET = "https://sparkasse.test/code";
const FRAMING = "https://evil.test/portal";
/** Not the entry's host: a look-alike, a subdomain and the parent domain */
const OTHER_HOSTS = [
  "https://portal-weber-haustechnik.test/code",
  "https://www.portal.weber-haustechnik.test/code",
  "https://weber-haustechnik.test/code",
];
const USERNAME = "jonas.weber";
const PASSWORD = "Kupfer-Rohr-17!";
const TITLE = "Großhandel Portal";
const FILL = `${TITLE} ausfüllen`;
const FILL_CODE = `Einmalcode von ${TITLE} ausfüllen`;
const COPY_CODE = `Einmalcode von ${TITLE} kopieren`;
const MENU_HIDDEN = "Das Menü war verdeckt oder durchsichtig. Kennwort hat nichts ausgefüllt.";

// JBSWY3DPEHPK3PXP in Base32, the key of e2e/totp.spec.ts
const KEY_TEXT = "JBSWY3DPEHPK3PXP";
const KEY = Buffer.from([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]);
/** RFC 6238 with SHA-1 and six digits, on Node's own HMAC, to check the extension against */
const expectedCode = (ms: number) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30_000)));
  const mac = createHmac("sha1", KEY).update(counter).digest();
  const offset = (mac.at(-1) as number) & 0x0f;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
};
/** The codes of the steps a moment between then and now falls into */
const codesSince = (then: number) => [expectedCode(then), expectedCode(Date.now())];

const page = (title: string, body: string) =>
  `<!doctype html><html lang="de"><title>${title}</title><body style="margin:16px">
  <h1>${title}</h1>${body}</body>`;
const codeForm = `<form><label>Einmalcode
  <input name="otp" autocomplete="one-time-code" inputmode="numeric"></label>
  <button type="button">Anmelden</button></form>`;
const frame = (src: string) =>
  `<iframe src="${src}" title="Eingebettet" style="width:320px;height:200px"></iframe>`;

const loginPage = page(
  "Portal",
  `<form><label>Benutzername <input name="user" autocomplete="username"></label><br>
  <label>Passwort <input name="pass" type="password" autocomplete="current-password"></label>
  </form><a href="/code">Weiter</a>`,
);

const PAGES: Record<string, string> = {
  // Step one: user name and password, then on to the code
  [LOGIN]: loginPage,
  [STRICT]: loginPage,
  // Step two: only the code
  [CODE]: page("Portal: Einmalcode", codeForm),
  ...Object.fromEntries(OTHER_HOSTS.map((url) => [url, page("Portal: Einmalcode", codeForm)])),
  // A page of the exact host that wants the code without the person doing anything: it focuses
  // the field itself and makes up clicks and key presses
  [AUTO]: page(
    "Portal: Einmalcode",
    `<form><label>Einmalcode <input name="otp" autocomplete="one-time-code" autofocus></label>
    </form><script>
      const field = document.querySelector("input");
      const act = () => {
        field.focus();
        for (const type of ["pointerdown", "mousedown", "click"])
          field.dispatchEvent(new MouseEvent(type, { bubbles: true }));
        for (const key of ["ArrowDown", "Enter"]) {
          const press = { key, bubbles: true };
          field.dispatchEvent(new KeyboardEvent("keydown", press));
          document.querySelector("kennwort-menu")?.dispatchEvent(new KeyboardEvent("keydown", press));
        }
        document.querySelector("kennwort-menu")?.click();
      };
      act();
      setInterval(act, 200);
    </script>`,
  ),
  // The exact host again, with the code field where no one sees it
  [HIDDEN]: page(
    "Newsletter",
    `<form><label>E-Mail <input name="mail" type="email"></label>
    <input name="otp" aria-label="Einmalcode" autocomplete="one-time-code" style="opacity:0">
    </form><script>setInterval(() => document.querySelector("[name=otp]").focus(), 200);</script>`,
  ),
  // A matching page with its own code field and a code field of another origin in an iframe
  [WITH_WIDGET]: page("Portal", codeForm + frame(WIDGET)),
  [WIDGET]: page("Sparkasse", codeForm),
  // A foreign page that frames the portal's code step
  [FRAMING]: page("Gewinnspiel", frame(CODE)),
};

type Chrome = {
  runtime: { sendMessage(message: object): Promise<unknown> };
  commands: { getAll(): Promise<{ name?: string; shortcut?: string }[]> };
};

const isMenu = (frame: Frame) =>
  frame.url().startsWith("chrome-extension://") && frame.url().includes("/src/menu/menu.html");

/** The menu frame inside a page, once the content script opened it */
const menuIn = async (tab: Page, parent?: Frame) => {
  const find = () =>
    tab.frames().find((frame) => isMenu(frame) && (!parent || frame.parentFrame() === parent));
  await expect.poll(() => find() !== undefined, { timeout: 15_000 }).toBe(true);
  return find() as Frame;
};

const codeField = (where: Page | Frame) => where.getByLabel("Einmalcode");

/** Opens the menu on a field and waits until it takes clicks */
const openMenuOn = async (tab: Page, field: ReturnType<typeof codeField>) => {
  await field.click();
  const menu = await menuIn(tab);
  await expect(menu.locator("main")).toHaveAttribute("data-armed", "true", { timeout: 30_000 });
  return menu;
};

/** What the service worker answers a menu that asks to fill a code anyway (the gate behind it) */
const forceCode = (menu: Frame, addresses: string[]) =>
  menu.evaluate(
    (addresses) =>
      (globalThis as unknown as { chrome: Chrome }).chrome.runtime.sendMessage({
        type: "menu-fill-code",
        nonce: location.hash.slice(1),
        addresses,
        code: "287082",
      }),
    addresses,
  );

/** Puts a text of the test's own on the clipboard, to see whether the extension replaces it */
const writeClipboard = async (context: BrowserContext, text: string) => {
  const writer = await context.newPage();
  try {
    await writer.route("**/__e2e-clipboard-writer", (route) =>
      route.fulfill({ contentType: "text/html", body: "<!doctype html><title>writer</title>" }),
    );
    await writer.goto(`${PORTAL}/__e2e-clipboard-writer`);
    await writer.bringToFront();
    await writer.evaluate((value) => navigator.clipboard.writeText(value), text);
  } finally {
    await writer.close();
  }
};

/** Connects the extension to Jonas's account through the popup, as K-402 does */
const connect = async (context: BrowserContext, accountId: string, secretKey: string) => {
  const popup = await openPopup(context);
  await popup.getByLabel("Server", { exact: true }).fill(SERVER);
  await popup.getByLabel("Konto-ID", { exact: true }).fill(accountId);
  await popup.getByLabel("Geräteschlüssel (Secret Key)", { exact: true }).fill(secretKey);
  await popup.getByLabel("Passphrase", { exact: true }).fill(PASSPHRASE);
  await popup.getByRole("button", { name: "Verbinden und entsperren" }).click();
  await expect(popup.getByRole("searchbox")).toBeVisible({ timeout: 30_000 });
  await popup.close();
};

test.describe
  .serial("one-time codes in the extension", () => {
    let context: BrowserContext;
    let close = async () => {};
    let tab: Page;

    test.beforeAll(async ({ browser }) => {
      test.setTimeout(180_000);
      const web = await newDevice(browser);
      const owner = await setUpCompany(web);
      await addEntry(web, {
        title: TITLE,
        username: USERNAME,
        password: PASSWORD,
        website: LOGIN,
        totp: `otpauth://totp/Portal:jonas?secret=${KEY_TEXT}&issuer=Portal`,
      });
      await addEntry(web, {
        title: "Sparkasse",
        username: "weber",
        password: "Rohr-Ventil-2026!",
        website: "https://sparkasse.test",
        totp: KEY_TEXT,
      });
      await web.context().close();
      const { accountId } = JSON.parse(owner.device) as { accountId: string };

      ({ context, close } = await launchExtension("de-DE", "light", "e2e"));
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await context.route("https://*.test/**", (route) => {
        const body = PAGES[route.request().url()];
        if (!body) return route.fulfill({ status: 404, body: "" });
        const headers = { "Permissions-Policy": "clipboard-write=()" };
        return route.fulfill({
          contentType: "text/html",
          body,
          ...(route.request().url() === STRICT ? { headers } : {}),
        });
      });
      await connect(context, accountId, owner.secretKey);
      tab = context.pages()[0] ?? (await context.newPage());
    });

    test.afterAll(() => close());

    test("fills a sign-in in two steps: the login, then the one-time code", async () => {
      await tab.goto(LOGIN);
      const first = await openMenuOn(tab, tab.getByLabel("Benutzername"));
      const row = first.getByRole("listitem").filter({ hasText: TITLE });
      // The match shows its code with the seconds it holds, never the key
      await expect(row).toContainText(/\d{3} \d{3}/, { timeout: 30_000 });
      await expect(row).toContainText(/noch \d+ s/);
      await expect(first.locator("body")).not.toContainText(KEY_TEXT);
      await first.getByRole("button", { name: FILL, exact: true }).click();
      await expect(tab.getByLabel("Benutzername")).toHaveValue(USERNAME);
      await expect(tab.getByLabel("Passwort")).toHaveValue(PASSWORD);

      await tab.getByRole("link", { name: "Weiter" }).click();
      await expect(tab).toHaveURL(CODE);
      const second = await openMenuOn(tab, codeField(tab));
      const fillCode = second.getByRole("button", { name: FILL_CODE, exact: true });
      await expect(fillCode).toBeVisible({ timeout: 30_000 });
      // Under a code field the menu offers codes, not logins, and only this host's
      await expect(second.getByRole("button", { name: FILL, exact: true })).toHaveCount(0);
      await expect(second.getByRole("button", { name: /Sparkasse/ })).toHaveCount(0);
      const then = Date.now();
      await fillCode.click();
      await expect(codeField(tab)).toHaveValue(/^\d{6}$/);
      expect(codesSince(then)).toContain(await codeField(tab).inputValue());
      await expect.poll(() => tab.frames().filter(isMenu).length).toBe(0);

      // ↓ moves into the menu, Enter fills
      await tab.reload();
      const again = await openMenuOn(tab, codeField(tab));
      await expect(again.getByRole("button", { name: FILL_CODE, exact: true })).toBeVisible({
        timeout: 30_000,
      });
      await tab.keyboard.press("ArrowDown");
      await expect(again.getByRole("button", { name: FILL_CODE, exact: true })).toBeFocused();
      const before = Date.now();
      await tab.keyboard.press("Enter");
      await expect(codeField(tab)).toHaveValue(/^\d{6}$/);
      expect(codesSince(before)).toContain(await codeField(tab).inputValue());
    });

    test("fills no code without an action of the person", async () => {
      // The page focuses the field itself and makes up clicks and key presses, again and again
      await tab.goto(AUTO);
      await tab.waitForTimeout(3_000);
      await expect(codeField(tab)).toHaveValue("");
      // A code field the page hides gets no menu at all
      await tab.goto(HIDDEN);
      await tab.waitForTimeout(1_500);
      expect(tab.frames().filter(isMenu)).toEqual([]);
      await expect(codeField(tab)).toHaveValue("");
    });

    test("gives a look-alike, a subdomain and the parent domain no code", async () => {
      for (const url of OTHER_HOSTS) {
        await tab.goto(url);
        const menu = await openMenuOn(tab, codeField(tab));
        await expect(menu.locator("header"), url).toContainText(new URL(url).hostname);
        await expect(menu.getByText("Keine Einmalcodes für diese Seite."), url).toBeVisible({
          timeout: 30_000,
        });
        await expect(menu.locator("button[data-entry]"), url).toHaveCount(0);
        // Even a menu that asks for the portal's code gets nothing from the service worker
        expect(await forceCode(menu, [LOGIN]), url).toEqual({ ok: false, error: "no-match" });
        await expect(codeField(tab), url).toHaveValue("");
      }
    });

    test("fills no code into a frame of another origin", async () => {
      await tab.goto(WITH_WIDGET);
      const widget = tab.frame({ url: WIDGET }) as Frame;
      await expect(codeField(widget)).toBeVisible();
      // The content script in the foreign frame opens no menu, though Sparkasse has a code
      await codeField(widget).click();
      await tab.waitForTimeout(1_500);
      expect(tab.frames().filter(isMenu)).toEqual([]);

      // The page's own menu, asked for the foreign frame's code, is refused by the service worker
      const own = await openMenuOn(tab, codeField(tab));
      await expect(own.getByRole("button", { name: FILL_CODE, exact: true })).toBeVisible({
        timeout: 30_000,
      });
      expect(await forceCode(own, ["https://sparkasse.test"])).toEqual({
        ok: false,
        error: "no-match",
      });
      await expect(codeField(widget)).toHaveValue("");
      await expect(codeField(tab)).toHaveValue("");

      // The portal's own code step, framed by a foreign page, gets no menu and no code either
      await tab.goto(FRAMING);
      const framed = tab.frame({ url: CODE }) as Frame;
      await codeField(framed).click();
      await tab.waitForTimeout(1_500);
      expect(tab.frames().filter(isMenu)).toEqual([]);
      await expect(codeField(framed)).toHaveValue("");
    });

    test("fills no code while the page makes the menu transparent", async () => {
      await tab.goto(CODE);
      const menu = await openMenuOn(tab, codeField(tab));
      const entry = menu.getByRole("button", { name: FILL_CODE, exact: true });
      await expect(entry).toBeVisible({ timeout: 30_000 });
      const fade = (opacity: string) =>
        tab.evaluate((value) => {
          document
            .querySelector<HTMLElement>("kennwort-menu")
            ?.style.setProperty("opacity", value, "important");
        }, opacity);
      const clickOn = async () => {
        const box = await entry.boundingBox();
        if (!box) throw new Error("the menu entry has no box");
        await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      };
      await fade("0.01");
      await clickOn();
      await expect(menu.getByRole("alert")).toHaveText(MENU_HIDDEN);
      await tab.waitForTimeout(500);
      await expect(codeField(tab)).toHaveValue("");
      // Once the page stops, the same click fills: the check above refused, nothing else did
      await fade("1");
      await expect(menu.locator("main")).toHaveAttribute("data-armed", "true");
      await clickOn();
      await expect(codeField(tab)).toHaveValue(/^\d{6}$/);
    });

    test("copies a code only on a click, and after a fill only when that is turned on", async () => {
      // Off by default: a fill leaves the clipboard as it was
      await writeClipboard(context, "vorher");
      await tab.goto(LOGIN);
      await tab.bringToFront();
      const menu = await openMenuOn(tab, tab.getByLabel("Passwort"));
      await menu.getByRole("button", { name: FILL, exact: true }).click();
      await expect(tab.getByLabel("Passwort")).toHaveValue(PASSWORD);
      await tab.waitForTimeout(1_000);
      expect(await readClipboard(context, PORTAL)).toBe("vorher");

      // Kopieren in the menu takes the code of the moment
      await tab.reload();
      await tab.bringToFront();
      const copying = await openMenuOn(tab, tab.getByLabel("Passwort"));
      const then = Date.now();
      await copying.getByRole("button", { name: COPY_CODE, exact: true }).click();
      await expect(copying.getByRole("status")).toHaveText("Einmalcode kopiert");
      expect(codesSince(then)).toContain(await readClipboard(context, PORTAL));
      // Copying filled nothing
      await expect(tab.getByLabel("Passwort")).toHaveValue("");

      // A page that denies the Clipboard API to itself and its frames does not stop the menu
      await writeClipboard(context, "vorher");
      await tab.goto(STRICT);
      await tab.bringToFront();
      expect(
        await tab.evaluate(() => navigator.clipboard.writeText("x").catch(() => "denied")),
      ).toBe("denied");
      const strict = await openMenuOn(tab, tab.getByLabel("Passwort"));
      const strictThen = Date.now();
      await strict.getByRole("button", { name: COPY_CODE, exact: true }).click();
      await expect(strict.getByRole("status")).toHaveText("Einmalcode kopiert");
      expect(codesSince(strictThen)).toContain(await readClipboard(context, PORTAL));

      // The popup shows the match's code and copies it; there Jonas turns the setting on
      await tab.bringToFront();
      const popup = await openPopup(context);
      const matches = popup.getByRole("region", { name: "Für portal.weber-haustechnik.test" });
      await expect(matches).toContainText(/\d{3} \d{3}/, { timeout: 30_000 });
      await expect(matches).toContainText(/noch \d+ s/);
      await expect(popup.locator("body")).not.toContainText(KEY_TEXT);
      await writeClipboard(context, "vorher");
      await popup.bringToFront();
      const popupThen = Date.now();
      await matches.getByRole("button", { name: COPY_CODE, exact: true }).click();
      await expect(popup.getByText("Einmalcode kopiert")).toBeVisible();
      expect(codesSince(popupThen)).toContain(await readClipboard(context, PORTAL));
      await popup.bringToFront();
      await popup.getByRole("button", { name: "Einstellungen" }).click();
      const setting = popup.getByRole("switch", { name: "Einmalcode nach dem Ausfüllen kopieren" });
      await expect(setting).not.toBeChecked();
      await setting.check();
      await popup.close();

      // On: the code lies on the clipboard after the fill
      await writeClipboard(context, "vorher");
      await tab.reload();
      await tab.bringToFront();
      const filling = await openMenuOn(tab, tab.getByLabel("Passwort"));
      const fillThen = Date.now();
      await filling.getByRole("button", { name: FILL, exact: true }).click();
      await expect(tab.getByLabel("Passwort")).toHaveValue(PASSWORD);
      await expect.poll(() => tab.frames().filter(isMenu).length).toBe(0);
      expect(codesSince(fillThen)).toContain(await readClipboard(context, PORTAL));
    });

    test("registers one keyboard shortcut, which opens the popup", async () => {
      const worker = await extensionWorker(context);
      const commands = await worker.evaluate(() =>
        (globalThis as unknown as { chrome: Chrome }).chrome.commands.getAll(),
      );
      expect(commands.map((command) => command.name)).toEqual(["_execute_action"]);
      // Chromium took the suggested keys: Ctrl+Shift+U on Linux, Ctrl+Shift+Y elsewhere
      expect(commands[0]?.shortcut).toMatch(/^(Ctrl\+Shift\+[UY]|⇧⌘Y)$/);
    });
  });
