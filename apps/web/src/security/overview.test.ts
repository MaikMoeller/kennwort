import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import { describe, expect, it } from "vitest";
import { markToChange } from "../entries/to-change.ts";
import {
  itemsToChange,
  leakedByEntry,
  needsNewPassword,
  passwordsToCheck,
  reportOf,
} from "./overview.ts";

// K-603: the security overview's list and the monthly report, from the marked entries
const login = (id: string, vault: string, password: string, extra: Partial<ShownEntry> = {}) => ({
  ...shown({
    idText: id,
    vaultIdText: vault,
    role: "edit",
    version: 1,
    content: {
      type: "login",
      title: id,
      fields: [{ id: "password", name: "", value: password, kind: "secret" }],
      tags: [],
      favorite: false,
      history: [],
    },
  }),
  ...extra,
});

const shared = "Heizung-Wasser-Licht-42";
const entries = markToChange([
  login("Sparkasse", "buero", "Kessel-Pumpe-Rohr-7!"),
  login("Router", "technik", shared),
  login("NAS", "technik", shared),
  login("Mail info@", "buero", "sommer2019"),
  login("DATEV", "buero", "Ventil-Flansch-Muffe-3", {
    marks: [{ account: "max", at: 1, fields: ["Passwort"] }],
  }),
  login("Geteilt", "fremd", "Hallo123", { sharedBy: "Anna" }),
]);
const NONE = new Map<string, number>();
const reasonsOf = (list: readonly ShownEntry[], leaked = NONE) =>
  itemsToChange(list, leaked).map((item) => [item.entry.id, item.reasons]);

// #273: one row per entry with all its reasons, the most urgent first
describe("itemsToChange", () => {
  const mark = { marks: [{ account: "max", at: 1, fields: ["Passwort"] }] };

  it("lists every entry once with all its reasons, without shared ones and those in order", () => {
    const both = markToChange([
      login("Mail", "buero", "sommer2019"),
      login("DATEV", "buero", "sommer2019"),
      login("Tresor", "buero", "Kessel-Pumpe-Rohr-7!"),
      login("Geteilt", "fremd", "sommer2019", { sharedBy: "Anna" }),
    ]);
    expect(reasonsOf(both, new Map([["Mail", 412]]))).toEqual([
      ["Mail", ["leaked", "reused", "weak"]],
      ["DATEV", ["reused", "weak"]],
    ]);
  });

  it("orders by leaked, someone left, expiring within 7 days, reused, weak, expiring later", () => {
    const list = markToChange(
      [
        login("A später", "v", "Kessel-Pumpe-Rohr-1!", { expires: "2026-12-19" }),
        login("B schwach", "v", "sommer2019"),
        login("C mehrfach", "v", shared),
        login("D mehrfach", "v", shared),
        login("E dringend", "v", "Kessel-Pumpe-Rohr-2!", { expires: "2026-12-18" }),
        login("F Austritt", "v", "Kessel-Pumpe-Rohr-3!", mark),
        login("G Datenleck", "v", "Kessel-Pumpe-Rohr-4!"),
        login("H nichts", "v", "Kessel-Pumpe-Rohr-5!"),
      ],
      "2026-12-11",
    );
    expect(reasonsOf(list, new Map([["G Datenleck", 1]]))).toEqual([
      ["G Datenleck", ["leaked"]],
      ["F Austritt", ["marked"]],
      ["E dringend", ["expiring"]],
      ["C mehrfach", ["reused"]],
      ["D mehrfach", ["reused"]],
      ["B schwach", ["weak"]],
      ["A später", ["expiring"]],
    ]);
  });

  it("puts the entry with a further reason first where the most urgent one is the same", () => {
    const list = markToChange([
      login("A", "v", "Kessel-Pumpe-Rohr-1!"),
      login("B", "v", "sommer2019"),
      login("C", "v", "Kessel-Pumpe-Rohr-3!", mark),
    ]);
    const leaked = new Map([
      ["A", 9000],
      ["B", 1],
      ["C", 1],
    ]);
    expect(reasonsOf(list, leaked)).toEqual([
      ["C", ["leaked", "marked"]],
      ["B", ["leaked", "weak"]],
      ["A", ["leaked"]],
    ]);
  });

  it("puts the nearest expiry first, then the title, and ignores a day still far away", () => {
    const list = markToChange(
      [
        login("Zertifikat", "v", "Kessel-Pumpe-Rohr-1!", { expires: "2027-01-10" }),
        login("Domain", "v", "Kessel-Pumpe-Rohr-2!", { expires: "2026-12-18" }),
        login("Alt", "v", "Kessel-Pumpe-Rohr-3!", { expires: "2026-12-01" }),
        login("Avira", "v", "Kessel-Pumpe-Rohr-4!", { expires: "2026-12-18" }),
        login("Lizenz", "v", "Kessel-Pumpe-Rohr-5!", { expires: "2027-01-11" }),
        login("Mail", "v", "sommer2019"),
        login("Bank", "v", "herbst2019", { expires: "2027-06-01" }),
      ],
      "2026-12-11",
    );
    expect(itemsToChange(list, NONE).map((item) => item.entry.id)).toEqual([
      "Alt",
      "Avira",
      "Domain",
      "Bank",
      "Mail",
      "Zertifikat",
    ]);
  });

  it("asks for a new password for every reason but an expiry, which a later date settles", () => {
    const list = markToChange(
      [
        login("Zertifikat", "v", "Kessel-Pumpe-Rohr-1!", { expires: "2026-12-12" }),
        login("Mail", "v", "sommer2019", { expires: "2026-12-12" }),
      ],
      "2026-12-11",
    );
    expect(itemsToChange(list, NONE).map((i) => [i.entry.id, needsNewPassword(i)])).toEqual([
      ["Mail", true],
      ["Zertifikat", false],
    ]);
  });
});

describe("leakedByEntry and passwordsToCheck", () => {
  it("checks the account's own entries only, never a shared one's", () => {
    expect(passwordsToCheck(entries).sort()).toEqual(
      ["Kessel-Pumpe-Rohr-7!", shared, shared, "sommer2019", "Ventil-Flansch-Muffe-3"].sort(),
    );
  });

  it("names each entry whose password leaked with its count, not a shared one", () => {
    const counts = new Map([
      ["sommer2019", 412],
      [shared, 2],
      ["Hallo123", 77],
    ]);
    expect([...leakedByEntry(entries, counts)].sort()).toEqual([
      ["Mail info@", 412],
      ["NAS", 2],
      ["Router", 2],
    ]);
  });

  it("takes the highest count when an entry has two checked passwords", () => {
    const wifi = {
      ...login("WLAN", "buero", "a"),
      fields: [
        { id: "password", label: "", value: "a", kind: "secret" as const },
        { id: "passphrase", label: "", value: "b", kind: "secret" as const },
      ],
    };
    const counts = new Map([
      ["a", 2],
      ["b", 9],
    ]);
    expect(leakedByEntry([wifi], counts).get("WLAN")).toBe(9);
  });
});

describe("reportOf", () => {
  const names: Record<string, string> = { buero: "Büro", technik: "Technik" };
  const name = (id: string) => names[id] ?? id;

  it("counts per vault, sorted by name, with no title in it", () => {
    const report = reportOf(entries, new Map([["Sparkasse", 3]]), name);
    expect(report).toEqual([
      { vault: "buero", name: "Büro", entries: 3, weak: 1, reused: 0, leaked: 1, marked: 1 },
      { vault: "technik", name: "Technik", entries: 2, weak: 0, reused: 2, leaked: 0, marked: 0 },
    ]);
    expect(JSON.stringify(report)).not.toMatch(/Sparkasse|Router|Mail|DATEV|sommer/);
  });

  it("leaves leaked open while the check is off", () => {
    expect(reportOf(entries, undefined, name).map((row) => row.leaked)).toEqual([
      undefined,
      undefined,
    ]);
  });
});
