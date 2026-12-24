import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type Route } from "@playwright/test";
import { AUDIT_GENESIS, type AuditEvent, chainAudit } from "../packages/core/src/audit/chain.ts";
import { toWire } from "../packages/core/src/sync/wire.ts";
import { setUpCompany, test, unlock } from "./account.ts";
import { annaJoins, createVault, heading } from "./company.ts";
import { goInApp } from "./entries.ts";

// #184: Jonas, the owner, reads the company's audit log, filters and exports it; Anna, a member,
// gets it neither from the app nor from the server; a server that leaves out lines is caught
test.use({ locale: "de-DE" });

const axe = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
  ).toEqual([]);
};
const openLog = async (page: Page) => {
  await page.getByRole("link", { name: "Einstellungen" }).filter({ visible: true }).first().click();
  await page.getByRole("tab", { name: "Firma" }).click();
  await page.getByRole("button", { name: "Protokoll" }).click();
  await expect(heading(page, "Protokoll")).toBeVisible();
};
const heading2 = (page: Page, name: string) => page.getByRole("heading", { level: 2, name });
const rows = (page: Page) => page.getByRole("list", { name: "Ereignisse" }).getByRole("listitem");

type Wire = { companyId: string; events: { seq: number }[] };
/** Between the server and the app: what an attacker on the server would send instead */
const lie = (page: Page, change: (answer: Wire, url: URL) => unknown) =>
  page.route("**/api/audit?*", async (route: Route) => {
    const answer = await route.fetch();
    await route.fulfill({
      response: answer,
      json: change((await answer.json()) as Wire, new URL(route.request().url())),
    });
  });

test.describe("audit log", { tag: "@phone" }, () => {
  test("Jonas reads, filters and exports the log, and the export is in it", async ({
    page,
  }, testInfo) => {
    await setUpCompany(page);
    await goInApp(page, "/vaults");
    await createVault(page, "Baustelle Nord");
    await openLog(page);
    await expect(page.getByText(/Alle \d+ Ereignisse geprüft/)).toBeVisible();
    await expect(rows(page).filter({ hasText: "Baustelle Nord" })).toHaveCount(1);
    await axe(page);

    await page.getByLabel("Aktion").selectOption({ label: "Tresor angelegt" });
    await page.getByLabel("Tresor", { exact: true }).selectOption({ label: "Baustelle Nord" });
    await expect(rows(page)).toHaveCount(1);
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Als CSV" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^kennwort-protokoll-\d{4}-\d{2}-\d{2}\.csv$/);
    const file = testInfo.outputPath("protokoll.csv");
    await download.saveAs(file);
    const lines = (await readFile(file, "utf8")).trimEnd().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("vault-created");
    expect(lines[1]).toContain("Baustelle Nord");
    await expect(page.getByText(/1 Ereignis steht in kennwort-protokoll-/)).toBeVisible();
    await axe(page);

    await page.getByRole("button", { name: "Filter zurücksetzen" }).click();
    await expect(rows(page).first()).toContainText("Protokoll exportiert");
    await expect(rows(page).first()).toContainText("1 Ereignis · CSV");
  });

  test("Anna, a member, gets the log neither in the app nor from the server", async ({
    page,
    browser,
  }) => {
    await setUpCompany(page);
    const anna = await annaJoins(page, browser);
    const asked: string[] = [];
    const tokens = new Set<string>();
    anna.on("request", (request) => {
      asked.push(request.url());
      const { authorization } = request.headers();
      if (authorization) tokens.add(authorization);
    });
    await anna
      .getByRole("link", { name: "Einstellungen" })
      .filter({ visible: true })
      .first()
      .click();
    await anna.getByRole("tab", { name: "Firma" }).click();
    await expect(anna.getByRole("button", { name: "Protokoll" })).toHaveCount(0);
    await goInApp(anna, "/audit");
    await expect(
      anna.getByText("Das Protokoll sehen nur Inhaber und Admins der Firma."),
    ).toBeVisible();
    expect(asked.filter((url) => url.includes("/api/audit"))).toEqual([]);

    await goInApp(anna, "/vaults");
    await expect.poll(() => tokens.size).toBeGreaterThan(0);
    const [authorization = ""] = tokens;
    const answer = await anna.request.get("/api/audit?before=end", { headers: { authorization } });
    expect(answer.status()).toBe(403);
  });

  test("attack: a line the server leaves out is reported, and the end it cuts off next time", async ({
    page,
  }) => {
    await setUpCompany(page);
    await openLog(page);
    await expect(page.getByText(/Alle \d+ Ereignisse geprüft/)).toBeVisible();
    await goInApp(page, "/vaults");
    await createVault(page, "Werkstatt");
    await createVault(page, "Lager");
    // The head this account saw travels in its sealed state, so it outlives the reload
    const saved = page.waitForResponse(
      (r) => r.url().includes("/api/account/state") && r.request().method() === "PUT",
    );
    await openLog(page);
    await expect(rows(page).filter({ hasText: "Lager" })).toHaveCount(1);
    expect((await saved).ok()).toBe(true);

    await page.goto("/audit");
    await lie(page, (answer) => ({ ...answer, events: answer.events.slice(0, 1) }));
    await unlock(page);
    await expect(page.getByRole("alert")).toContainText("schon mehr Ereignisse gesehen");
    await axe(page);

    // Both at once: the cut end hides no line left out before it
    await page.unroute("**/api/audit?*");
    await lie(page, (answer) => ({
      ...answer,
      events: answer.events.filter((e) => e.seq === 0 || e.seq === 2),
    }));
    await page.reload();
    await unlock(page);
    await expect(page.getByRole("alert")).toContainText("Nr. 1 fehlt");
    await expect(page.getByRole("alert")).toContainText("schon mehr Ereignisse gesehen");
    await expect(page.getByRole("button", { name: "Neuen Stand annehmen" })).toHaveCount(0);

    await page.unroute("**/api/audit?*");
    await lie(page, (answer) => ({ ...answer, events: answer.events.filter((e) => e.seq !== 1) }));
    await page.reload();
    await unlock(page);
    await expect(page.getByRole("alert")).toContainText("Das Protokoll stimmt nicht.");
    await expect(page.getByRole("alert")).toContainText("Nr. 1 fehlt");
    await expect(page.getByText(/Ereignisse geprüft/)).toHaveCount(0);
  });

  test("after a restored backup Jonas asks first, then accepts the new state for his account", async ({
    page,
  }) => {
    await setUpCompany(page);
    await goInApp(page, "/vaults");
    await createVault(page, "Lager");
    const saved = () =>
      page.waitForResponse(
        (r) => r.url().includes("/api/account/state") && r.request().method() === "PUT",
      );
    const first = saved();
    await openLog(page);
    expect((await first).ok()).toBe(true);

    await page.goto("/audit");
    await lie(page, (answer) => ({ ...answer, events: answer.events.slice(0, 1) }));
    await unlock(page);
    await expect(page.getByRole("alert")).toContainText("aus einem Backup wiederhergestellt");
    const accept = page.getByRole("button", { name: "Neuen Stand annehmen" });
    await accept.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("der Server zeigt noch 1");
    await expect(dialog.getByRole("button", { name: "Abbrechen" })).toBeFocused();
    await axe(page);
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("alert")).toContainText("schon mehr Ereignisse gesehen");

    await accept.click();
    const second = saved();
    await dialog.getByRole("button", { name: "Neuen Stand annehmen" }).click();
    expect((await second).ok()).toBe(true);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    await expect(heading2(page, "Prüfung")).toBeFocused();

    await page.reload();
    await unlock(page);
    await expect(page.getByText(/schließt an den Stand an/)).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});

const TEN_THOUSAND = 10_000;
/** A chain of 10 000 events of this company; every hundredth is about a vault */
const longLog = (
  companyId: string,
  length = TEN_THOUSAND,
  actorOf = (_: number) => "AAAAAAAAAAAAAAAAAAAAAA",
) => {
  const events: AuditEvent[] = [];
  for (const seq of Array.from({ length }, (_, i) => i))
    events.push(
      chainAudit(events.at(-1)?.hash ?? AUDIT_GENESIS, {
        companyId,
        seq,
        time: 1_790_000_000_000 + seq * 60_000,
        actor: actorOf(seq),
        action: seq % 100 === 0 ? "vault-created" : "signed-in",
        subject: seq % 100 === 0 ? "BBBBBBBBBBBBBBBBBBBBBB" : "session",
        signature: new Uint8Array(),
      }),
    );
  return events.map((event) => toWire(event) as { seq: number });
};

/** The server answers with these events instead of its own */
const serve = (page: Page, companyId: string, events: { seq: number }[]) =>
  lie(page, (_, url) => {
    const before = url.searchParams.get("before");
    const end = before === "end" ? events.length : Number(before);
    return { companyId, events: events.slice(Math.max(0, end - 500), end) };
  });

test("the filter keeps showing its choice while older pages bring unknown accounts", async ({
  page,
}) => {
  const { token } = await setUpCompany(page);
  const real = await page.request.get("/api/audit", {
    headers: { authorization: `Bearer ${token}` },
  });
  const { companyId } = (await real.json()) as Wire;
  // The newest page knows one account; each older page brings others, which sort before it
  const accounts = ["A", "Q", "g", "w"].map((last) => `${"A".repeat(21)}${last}`);
  await serve(
    page,
    companyId,
    longLog(companyId, 1_600, (seq) => accounts[Math.floor((seq + 400) / 500)] ?? ""),
  );
  await openLog(page);
  const person = page.getByLabel("Person");
  const newest = accounts[3] ?? "";
  await expect(person.locator("option")).toHaveCount(3);
  await person.selectOption(newest);
  await expect(page.getByText(/^Bisher 500 |500 Ereignisse/)).toBeVisible();
  await expect(person).toHaveValue(newest);
  await page.getByLabel("Aktion").selectOption({ label: "Tresor angelegt" });
  await expect(page.getByText("5 Ereignisse passen zum Filter.")).toBeVisible();
  await expect(person).toHaveValue(newest);
  await expect(page.getByLabel("Aktion")).toHaveValue("vault-created");
});

test("10 000 events stay quick: paged, checked, filtered in the browser", async ({ page }) => {
  const { token } = await setUpCompany(page);
  const real = await page.request.get("/api/audit", {
    headers: { authorization: `Bearer ${token}` },
  });
  const { companyId } = (await real.json()) as Wire;
  const events = longLog(companyId);
  await serve(page, companyId, events);

  const timed = async (what: string, act: () => Promise<void>, limit: number) => {
    const started = Date.now();
    await act();
    const took = Date.now() - started;
    test.info().annotations.push({ type: what, description: `${took} ms` });
    console.info(`${what}: ${took} ms`);
    expect(took).toBeLessThan(limit);
  };
  await timed(
    "first page",
    async () => {
      await openLog(page);
      await expect(rows(page)).toHaveCount(50);
    },
    5_000,
  );
  await timed(
    "whole log",
    async () => {
      await page.getByRole("button", { name: "Ganzes Protokoll prüfen" }).click();
      await expect(page.getByText("Alle 10.000 Ereignisse geprüft")).toBeVisible({
        timeout: 30_000,
      });
    },
    30_000,
  );
  await timed(
    "filter",
    async () => {
      await page.getByLabel("Aktion").selectOption({ label: "Tresor angelegt" });
      await expect(page.getByText("100 Ereignisse passen zum Filter.")).toBeVisible();
    },
    2_000,
  );
  await expect(rows(page)).toHaveCount(50);
});
