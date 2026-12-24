// #184: the page „Protokoll“ from the first page of events to the exported file
import { type AuditEvent, AuditExport, verifyAudit } from "@kennwort/core";
import { jonas, sandra } from "@kennwort/core/testing";
import { describe, expect, it } from "vitest";
import {
  BUERO,
  dayOf,
  depsOf,
  headAt,
  idOf,
  ids,
  type Step,
  serverOf,
  TECHNIK,
} from "./audit.test-kit.ts";
import {
  alertText,
  choose,
  click,
  leave,
  many,
  rows,
  rowText,
  show,
  status,
  until,
} from "./audit-page.test-kit.tsx";
import type { AuditPageDeps } from "./audit-page.tsx";

const steps: Step[] = [
  { action: "vault-created", subject: BUERO, time: dayOf(1) },
  { action: "vault-created", subject: TECHNIK, time: dayOf(2) },
  { action: "role-changed", subject: ids.anna, time: dayOf(3) },
  { action: "signed-in", actor: ids.max, time: dayOf(4) },
  { action: "signed-in", actor: idOf(0xee), time: dayOf(5) },
  {
    action: "export",
    subject: `csv/vault:${BUERO}/${idOf(1)}`,
    signedBy: jonas.ed.secretKey,
    time: dayOf(6),
  },
];

describe("who sees the log", () => {
  it("tells anyone but owners and admins so, and asks the server for nothing", async () => {
    const server = serverOf(steps);
    const root = await show(depsOf(server, { allowed: () => false }).deps);
    expect(root.textContent).toContain("nur Inhaber und Admins");
    expect(rows(root)).toEqual([]);
    expect(server.state.requests).toBe(0);
  });
});

describe("the log on the page", () => {
  it("lists time, person, action and target, newest first", async () => {
    const root = await show(depsOf(serverOf(steps)).deps);
    expect(rows(root)).toEqual([5, 4, 3, 2, 1, 0]);
    expect(rowText(root, 0)).toContain("Jonas Weber");
    expect(rowText(root, 0)).toContain("Tresor angelegt");
    expect(rowText(root, 0)).toContain("Büro");
    expect(rowText(root, 0)).toContain("01.12.2026");
    expect(rowText(root, 2)).toContain("Anna Bauer");
    expect(rowText(root, 5)).toContain("CSV");
  });

  it("marks a name nobody signed, an unknown account and a vault out of reach (#190)", async () => {
    const root = await show(depsOf(serverOf(steps)).deps);
    expect(rowText(root, 3)).toContain("Max (Name unbestätigt)");
    expect(rowText(root, 4)).toContain("Unbekanntes Konto");
    expect(rowText(root, 1)).toContain("Tresor ohne Zugriff");
    expect(rowText(root, 1)).not.toContain("Büro");
  });

  it("tells you, someone without a name and an unknown account apart", async () => {
    const [owner, ...others] = depsOf(serverOf([])).deps.people();
    const server = serverOf([...steps, { actor: ids.sandra }]);
    const people = () => [{ ...owner, name: null } as typeof owner & object, ...others];
    const { deps, saved } = depsOf(server, { people });
    const root = await show(deps);
    expect(rowText(root, 0)).toContain("Du");
    expect(rowText(root, 6)).toContain(`Ohne Namen ${ids.sandra.slice(0, 8)}…`);
    // A file is read by others, for whom „Du“ is someone else
    await click(root, "CSV");
    await until(() => saved.length === 1);
    expect(new TextDecoder().decode(saved[0]?.bytes)).toContain(
      `,Ohne Namen ${ids.jonas.slice(0, 8)}…,`,
    );
  });

  it("says that it checked everything, once the first event is there", async () => {
    const root = await show(depsOf(serverOf(steps)).deps);
    expect(status(root)).toContain("Alle 6 Ereignisse geprüft");
    expect(alertText(root)).toBe("");
  });

  it("names what it cannot check: an export of someone whose keys nobody confirmed", async () => {
    const server = serverOf([
      ...steps,
      { action: "recovery", actor: ids.sandra, subject: "r-1", signedBy: sandra.ed.secretKey },
    ]);
    const root = await show(depsOf(server).deps);
    expect(rowText(root, 6)).toContain("Unterschrift nicht prüfbar");
    expect(status(root)).toContain("1 Unterschrift");
    expect(alertText(root)).toBe("");
  });

  it("says so when the server does not answer, and tries again", async () => {
    const server = serverOf(steps);
    let down = true;
    const page: AuditPageDeps["page"] = (place) =>
      down ? Promise.resolve(undefined) : server.page(place);
    const root = await show(depsOf(server, { page }).deps);
    expect(alertText(root)).toContain("ließ sich nicht laden");
    down = false;
    await click(root, "Noch einmal versuchen");
    expect(rows(root)).toHaveLength(6);
    expect(alertText(root)).toBe("");
  });

  it("shows an empty log as empty", async () => {
    const root = await show(depsOf(serverOf([])).deps);
    expect(root.textContent).toContain("Noch keine Ereignisse");
  });

  it("attack: a time no calendar has does not stop the page", async () => {
    const root = await show(depsOf(serverOf([{ time: Number.MAX_SAFE_INTEGER }])).deps);
    expect(rowText(root, 0)).toContain(String(Number.MAX_SAFE_INTEGER));
  });
});

describe("pages and filter", () => {
  it("loads the newest page only, shows 50 rows and says how far it checked", async () => {
    const server = serverOf(many(1200));
    const root = await show(depsOf(server).deps);
    expect(server.state.requests).toBe(1);
    expect(rows(root)).toHaveLength(50);
    expect(rows(root)[0]).toBe(1199);
    expect(status(root)).toContain("Nr. 700 bis 1.199");
    expect(status(root)).not.toContain("Alle");
    await click(root, "Weitere anzeigen");
    expect(rows(root)).toHaveLength(100);
    expect(server.state.requests).toBe(1);
    await click(root, "Ganzes Protokoll prüfen");
    expect(server.state.requests).toBe(3);
    expect(status(root)).toContain("Alle 1.200 Ereignisse geprüft");
  });

  it("loads older pages until a filter has enough rows, and no more", async () => {
    const server = serverOf(many(10_000));
    const root = await show(depsOf(server).deps);
    await choose(root, "action", "vault-created");
    // Five of them on each page of 500, so ten pages for 50 rows
    expect(server.state.requests).toBe(10);
    expect(rows(root)).toHaveLength(50);
    expect(rows(root)[0]).toBe(9900);
  });

  it("filters by period, person, action and vault, and back", async () => {
    const root = await show(depsOf(serverOf(steps)).deps);
    await choose(root, "from", "2026-12-04");
    expect(rows(root)).toEqual([5, 4, 3]);
    await choose(root, "to", "2026-12-05");
    expect(rows(root)).toEqual([4, 3]);
    await choose(root, "person", ids.max);
    expect(rows(root)).toEqual([3]);
    await click(root, "Filter zurücksetzen");
    expect(rows(root)).toHaveLength(6);
    await choose(root, "vault", BUERO);
    expect(rows(root)).toEqual([5, 0]);
    await choose(root, "action", "role-changed");
    expect(root.textContent).toContain("Kein Ereignis passt");
  });

  it("stays quick with 10 000 events: all loaded, checked and filtered", async () => {
    const server = serverOf(many(10_000));
    const started = performance.now();
    const root = await show(depsOf(server).deps);
    await click(root, "Ganzes Protokoll prüfen");
    const loaded = performance.now() - started;
    expect(status(root)).toContain("Alle 10.000 Ereignisse geprüft");
    const before = performance.now();
    await choose(root, "action", "vault-created");
    const filtered = performance.now() - before;
    console.info(
      `10 000 events: loaded ${Math.round(loaded)} ms, filtered ${Math.round(filtered)} ms`,
    );
    // Never more rows in the document than asked for, however long the log is
    expect(rows(root)).toHaveLength(50);
    expect(loaded).toBeLessThan(20_000);
    expect(filtered).toBeLessThan(2_000);
  }, 60_000);
});

describe("attacks by the server", () => {
  const lying = (lie: (page: AuditEvent[]) => AuditEvent[], n = 1200) => serverOf(many(n), { lie });

  it("a line left out inside a page", async () => {
    const root = await show(depsOf(lying((page) => page.filter((e) => e.seq !== 900))).deps);
    expect(alertText(root)).toContain("Das Protokoll stimmt nicht");
    expect(alertText(root)).toContain("Nr. 900");
    expect(root.textContent).not.toContain("Ereignisse geprüft");
    // The lines stay readable: an owner has to see what is left
    expect(rows(root)).toHaveLength(50);
  });

  it("a line left out exactly between two pages", async () => {
    const root = await show(depsOf(lying((page) => page.filter((e) => e.seq !== 699))).deps);
    expect(alertText(root)).toBe("");
    await click(root, "Ganzes Protokoll prüfen");
    expect(alertText(root)).toContain("Nr. 699");
    expect(alertText(root)).toContain("fehlt");
  });

  it("the beginning withheld", async () => {
    const root = await show(depsOf(lying((page) => page.filter((e) => e.seq >= 700))).deps);
    await click(root, "Ganzes Protokoll prüfen");
    expect(alertText(root)).toContain("Nr. 699");
  });

  it("a changed line", async () => {
    const root = await show(
      depsOf(lying((page) => page.map((e) => (e.seq === 1190 ? { ...e, actor: ids.anna } : e))))
        .deps,
    );
    expect(alertText(root)).toContain("Nr. 1.190");
    expect(rowText(root, 1190)).toContain("Hier stimmt das Protokoll nicht");
  });

  it("the end cut off, against what this account saw before", async () => {
    const server = serverOf(many(1200));
    const seen = { ...headAt(server.state.events), accepted: 0 };
    server.state.events = server.state.events.slice(0, 1190);
    const { deps, remembered } = depsOf(server, { seen: () => seen });
    const root = await show(deps);
    expect(alertText(root)).toContain("schon mehr Ereignisse gesehen");
    expect(remembered).toEqual([]);
  });

  it("a whole chain computed anew, found as deep as the head this account saw", async () => {
    const seen = { ...headAt(serverOf(many(1200)).state.events, 650), accepted: 0 };
    const server = serverOf([{ actor: ids.anna }, ...many(1199)]);
    const { deps, remembered } = depsOf(server, { seen: () => seen });
    const root = await show(deps);
    // Without a click: down to the place it knows, and then all of it, since something is wrong
    expect(server.state.requests).toBe(3);
    expect(alertText(root)).toContain("neu geschrieben");
    expect(remembered).toEqual([]);
  });

  it("a signature that is not the actor's", async () => {
    const server = serverOf([
      { action: "export", subject: `csv/all/${idOf(1)}`, signedBy: sandra.ed.secretKey },
    ]);
    const root = await show(depsOf(server).deps);
    expect(alertText(root)).toContain("Unterschrift");
  });

  it("remembers an honest log's end and joins it next time", async () => {
    const server = serverOf(many(20));
    const first = depsOf(server);
    const root = await show(first.deps);
    expect(first.remembered).toEqual([{ ...headAt(server.state.events), accepted: 0 }]);
    expect(status(root)).toContain("zum ersten Mal");
    leave();
    const again = await show(depsOf(server, { seen: () => first.remembered[0] }).deps);
    expect(status(again)).toContain("schließt an den Stand an");
  });
});

describe("the export", () => {
  it("writes exactly the rows of the filtered view, down to the first event, and is in the log", async () => {
    const server = serverOf(many(1200));
    const { deps, saved, remembered } = depsOf(server);
    const root = await show(deps);
    await choose(root, "action", "vault-created");
    await click(root, "CSV");
    await until(() => saved.length === 1);
    expect(saved[0]?.name).toBe("kennwort-protokoll-2026-12-24.csv");
    const lines = new TextDecoder().decode(saved[0]?.bytes).trimEnd().split("\r\n").slice(1);
    expect(lines.map((line) => Number(line.split(",")[0]))).toEqual(
      Array.from({ length: 12 }, (_, i) => i * 100),
    );
    expect(rows(root).toSorted((a, b) => a - b)).toEqual(
      Array.from({ length: 12 }, (_, i) => i * 100),
    );
    expect(server.state.events.at(-1)).toMatchObject({
      action: "audit-export",
      actor: ids.jonas,
      subject: `csv/12/${idOf(7)}`,
    });
    expect(root.textContent).toContain("12 Ereignisse stehen in kennwort-protokoll-2026-12-24.csv");
    // The new event is on the page as well, checked and remembered
    await click(root, "Filter zurücksetzen");
    expect(rowText(root, 1200)).toContain("Protokoll exportiert");
    expect(remembered.at(-1)?.length).toBe(1201);
  });

  it("writes a JSON that checks on its own when nothing is filtered", async () => {
    const { deps, saved } = depsOf(serverOf(steps));
    const root = await show(deps);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    const written = JSON.parse(new TextDecoder().decode(saved[0]?.bytes));
    expect(written.chain).toEqual({ whole: true, checked: { from: 0, to: 5 }, unchecked: [] });
    expect(written.filter).toEqual({});
    expect(written.events[3]).toMatchObject({
      person: "Max (Name unbestätigt)",
      personConfirmed: false,
    });
    const { events } = AuditExport.parse(written);
    const check = { companyId: "weber", publicKeysOf: () => [jonas.ed.publicKey] };
    expect(verifyAudit(events, check).ok).toBe(true);
  });

  it("writes the broken chain into the file instead of hiding it", async () => {
    const server = serverOf(steps, { lie: (page) => page.filter((e) => e.seq !== 1) });
    const { deps, saved } = depsOf(server);
    const root = await show(deps);
    await click(root, "JSON");
    await until(() => saved.length === 1);
    const written = JSON.parse(new TextDecoder().decode(saved[0]?.bytes));
    expect(written.chain).toMatchObject({ whole: false, problem: { problem: "gap", seq: 1 } });
  });

  it("gives no file when the server refuses the entry in the log", async () => {
    const { deps, saved } = depsOf(serverOf(steps), { sign: async () => false });
    const root = await show(deps);
    await click(root, "CSV");
    await until(() => alertText(root) !== "");
    expect(alertText(root)).toContain("nicht ins Protokoll eingetragen");
    expect(saved).toEqual([]);
  });

  it("attack: gives no file when the server says yes but the log does not hold it", async () => {
    const { deps, saved } = depsOf(serverOf(steps), { sign: async () => true });
    const root = await show(deps);
    await click(root, "CSV");
    await until(() => alertText(root) !== "");
    expect(alertText(root)).toContain("steht nicht im Protokoll");
    expect(saved).toEqual([]);
  });

  it("attack: no cell of the CSV is a formula, whatever a member calls itself", async () => {
    const [owner, ...others] = depsOf(serverOf(steps)).deps.people();
    const { deps, saved } = depsOf(serverOf(steps), {
      people: () => [{ ...owner, name: "=cmd|' /C calc'!A0" } as typeof owner & object, ...others],
    });
    const root = await show(deps);
    await click(root, "CSV");
    await until(() => saved.length === 1);
    expect(new TextDecoder().decode(saved[0]?.bytes)).toContain(",'=cmd|' /C calc'!A0,");
  });
});
