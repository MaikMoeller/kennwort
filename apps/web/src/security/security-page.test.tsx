import { createHash } from "node:crypto";
import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { createLeakCheck, type FetchRange } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { markToChange } from "../entries/to-change.ts";
import { createNavigation } from "../navigation.ts";
import { createLeaks } from "./leaks.ts";
import { type SecurityDeps, SecurityPage } from "./security-page.tsx";

// K-603: „Sicherheit“ in the web app
let dispose = () => {};
afterEach(() => {
  dispose();
  document.body.innerHTML = "";
});

const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    flush();
  }
};

const sha1 = (text: string) => createHash("sha1").update(text).digest("hex").toUpperCase();
const LEAKED = "Kessel-Pumpe-Rohr-7!";
const SHARED = "Heizung-Wasser-Licht-42";

const login = (id: string, password: string, website: string): ShownEntry =>
  shown({
    idText: id,
    vaultIdText: "buero",
    role: "edit",
    version: 1,
    content: {
      type: "login",
      title: id,
      fields: [
        { id: "username", name: "", value: `${id.toLowerCase()}@weber.test`, kind: "text" },
        { id: "password", name: "", value: password, kind: "secret" },
        { id: "website", name: "", value: website, kind: "url" },
      ],
      tags: [],
      favorite: false,
      history: [],
    },
  });

const entries = markToChange([
  login("Sparkasse", LEAKED, "https://www.sparkasse.test/login"),
  login("Mail", "sommer2019", "javascript:alert(1)"),
  login("Router", SHARED, "http://192.168.178.1/"),
  login("NAS", SHARED, "nas.weber.test:5001"),
]);

type Options = {
  on?: boolean;
  report?: string;
  entries?: ShownEntry[];
  range?: FetchRange;
  /** Not loaded yet, or not at all with `notice` */
  unloaded?: boolean;
  notice?: string;
};
const setup = (options: Options = {}) => {
  const asked: string[] = [];
  const fetchRange: FetchRange = async (prefix) => {
    asked.push(prefix);
    if (options.range) return options.range(prefix);
    const line = sha1(LEAKED).startsWith(prefix) ? `${sha1(LEAKED).slice(5)}:42\r\n` : "";
    return { ok: true, value: `${line}${"0".repeat(35)}:0` };
  };
  const [on, setOn] = createSignal(options.on ?? false);
  const [report, setReport] = createSignal(options.report);
  const [shownEntries, setEntries] = createSignal<ShownEntry[] | undefined>(
    options.unloaded ? undefined : (options.entries ?? entries),
  );
  const choices: boolean[] = [];
  const deps: SecurityDeps = {
    nav: createNavigation(window),
    entries: shownEntries,
    loadNotice: () => options.notice,
    vaultName: () => "Büro",
    leakCheckOn: on,
    setLeakCheck: async (next) => {
      choices.push(next);
      setOn(next);
      return true;
    },
    leaks: createLeaks(createLeakCheck(fetchRange)),
    reportMonth: report,
    onReportSeen: async () => {
      setReport(undefined);
      return true;
    },
  };
  setLocale("de", { reload: false });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => <SecurityPage deps={deps} />, root);
  flush();
  const change = (next: ShownEntry[]) => {
    setEntries(next);
    flush();
  };
  return { root, asked, choices, change };
};

const rows = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLElement>('ul[aria-label="Zu ändern"] > li')].map((row) => ({
    row,
    link: row.querySelector<HTMLAnchorElement>('a[href^="/entries/"]') as HTMLAnchorElement,
    title: row.querySelector("a > span")?.textContent,
    reasons: [...row.querySelectorAll("a > span:last-child > span")].map((e) => e.textContent),
  }));
const titles = (root: HTMLElement) => rows(root).map((row) => row.title);
const chips = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLButtonElement>('[role="group"] button'),
];
const chip = (root: HTMLElement, name: string) => {
  const found = chips(root).find((button) => button.textContent?.startsWith(name));
  if (!found) throw new Error(`no number ${name}`);
  return found;
};
const press = (root: HTMLElement, name: string) => {
  chip(root, name).focus();
  chip(root, name).click();
  flush();
};
const pressed = (root: HTMLElement) =>
  chips(root)
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => button.textContent);
const result = (root: HTMLElement) =>
  root.querySelector('[aria-labelledby="security-to-change"] [role="status"]')?.textContent;
const changeLinks = (root: HTMLElement) =>
  [...root.querySelectorAll<HTMLAnchorElement>("a")].filter((a) =>
    a.textContent?.includes("Jetzt ändern"),
  );

describe("SecurityPage", () => {
  it("lists each entry once with all its reasons and asks nothing while the check is off", async () => {
    const { root, asked } = setup();
    await new Promise((resolve) => setTimeout(resolve, 20));
    flush();
    expect(rows(root).map(({ title, reasons }) => [title, reasons])).toEqual([
      ["NAS", ["Gleiches Passwort wie Router"]],
      ["Router", ["Gleiches Passwort wie NAS"]],
      ["Mail", ["Schwach"]],
    ]);
    expect(root.textContent).toContain("Aus. Ohne dein Einschalten geht keine Anfrage hinaus.");
    expect(asked).toEqual([]);
  });

  it("never shows a password", () => {
    const { root } = setup({ on: true });
    for (const password of [LEAKED, SHARED, "sommer2019"])
      expect(root.innerHTML).not.toContain(password);
  });

  it("opens the well-known address in a new tab without opener or referrer, the start page for an IP, none for another scheme", () => {
    const { root } = setup();
    const links = changeLinks(root);
    const byLabel = Object.fromEntries(links.map((a) => [a.getAttribute("aria-label"), a]));
    expect(byLabel["NAS: jetzt ändern"]?.href).toBe(
      "https://nas.weber.test:5001/.well-known/change-password",
    );
    expect(byLabel["Router: jetzt ändern"]?.href).toBe("http://192.168.178.1/");
    expect(byLabel["Mail: jetzt ändern"]).toBeUndefined();
    for (const a of links) {
      expect(a.target).toBe("_blank");
      expect(a.rel).toBe("noopener noreferrer");
    }
  });

  it("switches the check on only by the person's choice, then finds the leaked password", async () => {
    const { root, asked, choices } = setup();
    const box = root.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(box?.checked).toBe(false);
    box?.click();
    await until(() => titles(root).includes("Sparkasse"));
    expect(choices).toEqual([true]);
    expect(rows(root)[0]).toMatchObject({
      title: "Sparkasse",
      reasons: ["In Datenlecks gesehen: 42"],
    });
    expect(chip(root, "In Datenlecks").textContent).toBe("In Datenlecks · 1");
    for (const prefix of asked) expect(prefix).toMatch(/^[0-9A-F]{5}$/);
    expect(asked).toContain(sha1(LEAKED).slice(0, 5));
  });

  // #193: what expires soon
  it("counts and lists what expires soon, with when, and offers no new password for it", () => {
    const certificate = {
      ...login("Zertifikat", "Ventil-Flansch-Muffe-3", "https://ca.test/"),
      expires: "2026-12-31",
      expiresIn: 20,
    };
    const { root } = setup({ entries: [...entries, certificate] });
    expect(chip(root, "Läuft bald ab").textContent).toBe("Läuft bald ab · 1");
    press(root, "Läuft bald ab");
    expect(titles(root)).toEqual(["Zertifikat"]);
    expect(rows(root)[0]?.reasons).toEqual(["Läuft in 20 Tagen ab, am 31.12.2026."]);
    expect(changeLinks(root)).toEqual([]);
  });
});

describe("SecurityPage, monthly report", () => {
  it("shows the monthly report as counts per vault, without titles, until it is read", async () => {
    const { root } = setup({ report: "2026-11" });
    const card = root.querySelector<HTMLElement>('[aria-labelledby="security-report"]');
    expect(card?.textContent).toContain("Monatsbericht November 2026");
    expect(card?.textContent).toContain("Büro");
    expect(card?.textContent).not.toMatch(/Sparkasse|Router|Mail|NAS/);
    [...(card?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Gelesen")?.click();
    await until(() => root.querySelector('[aria-labelledby="security-report"]') === null);
    expect(root.querySelector('[aria-labelledby="security-report"]')).toBeNull();
  });

  it("names every count of the report beside its number for a phone, where the table's columns do not fit", () => {
    const { root } = setup({ report: "2026-11" });
    const card = root.querySelector<HTMLElement>('[aria-labelledby="security-report"]');
    const vault = card?.querySelector<HTMLElement>(
      'ul[aria-label="Monatsbericht November 2026"] li',
    );
    expect(vault?.querySelector("h3")?.textContent).toBe("Büro");
    // Four entries; the weak mailbox and the password shared by router and NAS, as the lists say
    expect(
      [...(vault?.querySelectorAll("dt") ?? [])].map((term) => [
        term.textContent,
        term.nextElementSibling?.textContent,
      ]),
    ).toEqual([
      ["Einträge", "4"],
      ["Schwach", "1"],
      ["Mehrfach verwendet", "2"],
      ["In Datenlecks", "nicht geprüft"],
      ["Nach Austritt zu ändern", "0"],
    ]);
  });

  it("shows no report when none is due", () => {
    const { root } = setup();
    expect(root.querySelector('[aria-labelledby="security-report"]')).toBeNull();
  });

  it("puts the monthly report below the list", () => {
    const { root } = setup({ report: "2026-11" });
    const list = root.querySelector('[aria-labelledby="security-to-change"]') as Element;
    const report = root.querySelector('[aria-labelledby="security-report"]') as Element;
    expect(list.compareDocumentPosition(report)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

// #273: the numbers above the list filter it
describe("SecurityPage, filtering", () => {
  it("filters by a number, announces the result and goes back to all", () => {
    const { root } = setup();
    expect(chips(root).map((button) => button.textContent)).toEqual([
      "Alle · 3",
      "In Datenlecks · nicht geprüft",
      "Nach Austritt zu ändern · 0",
      "Mehrfach verwendet · 2",
      "Schwach · 1",
      "Läuft bald ab · 0",
    ]);
    expect(pressed(root)).toEqual(["Alle · 3"]);
    expect(result(root)).toBe("3 Einträge");
    press(root, "Schwach");
    expect(titles(root)).toEqual(["Mail"]);
    expect(pressed(root)).toEqual(["Schwach · 1"]);
    expect(result(root)).toBe("Schwach: 1 Eintrag");
    // Back by „Alle“, or by the pressed number once more
    press(root, "Alle");
    expect(titles(root)).toEqual(["NAS", "Router", "Mail"]);
    press(root, "Mehrfach verwendet");
    expect(titles(root)).toEqual(["NAS", "Router"]);
    press(root, "Mehrfach verwendet");
    expect(pressed(root)).toEqual(["Alle · 3"]);
    expect(document.activeElement).toBe(chip(root, "Mehrfach verwendet"));
  });

  it("never lets an unchecked data breach look like no finding", async () => {
    const fine = markToChange([login("Tresor", "Ventil-Flansch-Muffe-3", "https://a.test/")]);
    const off = setup({ entries: fine }).root;
    expect(result(off)).toBe("Nichts zu tun, aber Datenlecks sind nicht geprüft.");
    press(off, "In Datenlecks");
    expect(result(off)).toBe(
      "Datenlecks sind nicht geprüft. Mehr dazu unten bei „Prüfung gegen Datenlecks“.",
    );
    dispose();
    const range: FetchRange = async () => ({ ok: false, error: "unavailable" });
    const failed = setup({ entries: fine, on: true, range }).root;
    await until(() => failed.querySelector('[role="alert"]') !== null);
    expect(chip(failed, "In Datenlecks").textContent).toBe("In Datenlecks · nicht geprüft");
    expect(result(failed)).toContain("nicht geprüft");
    dispose();
    const checked = setup({ entries: fine, on: true }).root;
    await until(() => chip(checked, "In Datenlecks").textContent === "In Datenlecks · 0");
    expect(result(checked)).toBe("Nichts zu tun.");
    press(checked, "In Datenlecks");
    expect(result(checked)).toBe("In Datenlecks: kein Eintrag");
  });

  it("names two of many entries with the same password and counts the rest", () => {
    const many = markToChange(
      ["Anlage", "Büro", "Chef", "Drucker", "Empfang"].map((id) =>
        login(id, SHARED, "https://a.test/"),
      ),
    );
    const { root } = setup({ entries: many });
    expect(rows(root)[0]?.reasons).toEqual(["Gleiches Passwort wie Büro, Chef und 2 weitere"]);
    expect(rows(root)[1]?.reasons).toEqual(["Gleiches Passwort wie Anlage, Chef und 2 weitere"]);
  });
});

// Review of #273: before the entries are there, and where they never came, nothing looks settled
describe("SecurityPage, loading", () => {
  const alone = markToChange([login("Tresor", "Ventil-Flansch-Muffe-3", "https://a.test/")]);

  it("says that it loads: no numbers, no check, no report, until the entries are there", async () => {
    const { root, asked, change } = setup({ unloaded: true, on: true, report: "2026-11" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    flush();
    expect(result(root)).toBe("Einträge werden geladen …");
    expect(chips(root)).toEqual([]);
    expect(root.textContent).not.toMatch(/Nichts zu tun|Geprüft\.|Monatsbericht/);
    expect(asked).toEqual([]);
    change(entries);
    await until(() => root.textContent?.includes("Geprüft.") === true);
    expect(titles(root)).toEqual(["Sparkasse", "NAS", "Router", "Mail"]);
    expect(root.textContent).toContain("Monatsbericht");
  });

  it("names no missing vault in the report when all answered", () => {
    const report = setup({ report: "2026-11" }).root.querySelector(
      '[aria-labelledby="security-report"]',
    );
    expect(report?.textContent).toContain("Monatsbericht");
    expect(report?.textContent).not.toContain("fehlen in diesem Bericht");
  });

  it("says why nothing loaded instead of nothing to do", () => {
    const { root } = setup({ unloaded: true, notice: "Nicht geladen." });
    expect(result(root)).toBe("Nicht geladen.");
    expect(chips(root)).toEqual([]);
  });

  it("says beside the result, and instead of nothing to do, that a vault is missing", async () => {
    const { root } = setup({ notice: "Ein Tresor fehlt.", report: "2026-11" });
    expect(result(root)).toBe("3 Einträge · Ein Tresor fehlt.");
    // The report is printed and passed on without the line above it
    const report = root.querySelector('[aria-labelledby="security-report"]');
    expect(report?.textContent).toContain("Es fehlt in den Zahlen dieses Berichts.");
    dispose();
    const empty = setup({ entries: alone, notice: "Ein Tresor fehlt.", on: true }).root;
    await until(() => empty.textContent?.includes("Geprüft.") === true);
    expect(result(empty)).toBe("Ein Tresor fehlt.");
    press(empty, "Schwach");
    expect(result(empty)).toBe("Schwach: kein Eintrag · Ein Tresor fehlt.");
  });
});

// Review of #273: an answer about a password counts for that password only
describe("SecurityPage, a password changed while the check runs", () => {
  it("drops the old password's finding, keeps the others' and says that it is checking", async () => {
    const held = { on: false };
    const range: FetchRange = async (prefix) =>
      held.on
        ? new Promise(() => {})
        : {
            ok: true,
            value: sha1(LEAKED).startsWith(prefix)
              ? `${sha1(LEAKED).slice(5)}:42`
              : `${"0".repeat(35)}:0`,
          };
    const bank = (password: string) => login("Bank", password, "https://a.test/");
    const shop = login("Shop", LEAKED, "https://b.test/");
    const { root, change } = setup({
      entries: markToChange([bank(LEAKED), shop]),
      on: true,
      range,
    });
    await until(() => rows(root).every((row) => row.reasons[0] === "In Datenlecks gesehen: 42"));
    held.on = true;
    change(markToChange([bank("Ventil-Flansch-Muffe-3-xyz"), shop]));
    await until(() => titles(root).length === 1);
    expect(rows(root).map((row) => [row.title, row.reasons])).toEqual([
      ["Shop", ["In Datenlecks gesehen: 42"]],
    ]);
    expect(chip(root, "In Datenlecks").textContent).toBe("In Datenlecks · Wird geprüft …");
    // Nothing left but the open question: still not „nothing to do“ or „not checked“
    change(markToChange([bank("Ventil-Flansch-Muffe-3-xyz")]));
    await until(() => titles(root).length === 0);
    expect(result(root)).toBe("Datenlecks werden noch geprüft …");
    press(root, "In Datenlecks");
    expect(result(root)).toBe("Datenlecks werden noch geprüft …");
  });
});

// #273: entries change while the page is open, here or on another device
describe("SecurityPage, live changes", () => {
  const weak = (count: number) =>
    Array.from({ length: count }, (_, i) =>
      login(`E${String(i).padStart(4, "0")}`, `sommer${i}`, "https://a.test/"),
    );
  const focusedTitle = () => document.activeElement?.querySelector("span")?.textContent;

  it("keeps the focus on a row that stays, wherever it moves", () => {
    const list = weak(3);
    const { root, change } = setup({ entries: markToChange(list) });
    rows(root)[2]?.link.focus();
    const expired = list.map((e, i) => (i === 2 ? { ...e, expires: "2026-01-01" } : e));
    change(markToChange(expired));
    expect(titles(root)).toEqual(["E0002", "E0000", "E0001"]);
    expect(focusedTitle()).toBe("E0002");
    // „Jetzt ändern“ too
    changeLinks(root)[0]?.focus();
    change(markToChange(list));
    expect(titles(root)).toEqual(["E0000", "E0001", "E0002"]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("E0002: jetzt ändern");
  });

  it("moves the focus from a settled row to the next, then the one before, then the list's title", () => {
    const list = weak(3);
    const { root, change } = setup({ entries: markToChange(list) });
    rows(root)[1]?.link.focus();
    change(markToChange(list.filter((_, i) => i !== 1)));
    expect(focusedTitle()).toBe("E0002");
    change(markToChange(list.slice(0, 1)));
    expect(focusedTitle()).toBe("E0000");
    change([]);
    expect(document.activeElement?.id).toBe("security-to-change");
  });

  it("leaves the focus alone when it is elsewhere", () => {
    const list = weak(2);
    const { root, change } = setup({ entries: markToChange(list) });
    change(markToChange(list.slice(0, 1)));
    expect(document.activeElement).toBe(document.body);
    chip(root, "Schwach").focus();
    change([]);
    expect(document.activeElement).toBe(chip(root, "Schwach"));
  });

  it("shows 50 rows of 2,000, and the next ones with the focus on the first of them", () => {
    const { root } = setup({ entries: markToChange(weak(2000)) });
    expect(rows(root)).toHaveLength(50);
    expect(result(root)).toBe("2000 Einträge");
    const more = () =>
      [...root.querySelectorAll("button")].find((b) => b.textContent === "Weitere anzeigen");
    more()?.click();
    flush();
    expect(rows(root)).toHaveLength(100);
    expect(focusedTitle()).toBe("E0050");
    // A filter starts at the top again
    press(root, "Schwach");
    expect(rows(root)).toHaveLength(50);
    press(root, "Läuft bald ab");
    expect(more()).toBeUndefined();
  });
});
