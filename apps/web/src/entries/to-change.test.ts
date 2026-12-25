import { type ShownEntry, shown } from "@kennwort/client/entries/entries.ts";
import type { EntryContent } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import {
  checkedPasswords,
  expiresSoon,
  expiresUrgently,
  markToChange,
  passwordSharers,
  sharingPassword,
  toChange,
} from "./to-change.ts";

// K-306 part 5: weak and reused passwords, found in memory on the device
const entry = (id: string, type: EntryContent["type"], fields: EntryContent["fields"]) =>
  shown({
    idText: id,
    vaultIdText: "v",
    role: "edit",
    version: 1,
    content: { type, title: id, fields, tags: [], favorite: false, history: [] },
  });
const secret = (id: string, value: string) => ({ id, name: id, value, kind: "secret" as const });
const marks = (entries: ShownEntry[]) =>
  Object.fromEntries(markToChange(entries).map((e) => [e.id, [e.weak, e.reused]]));

describe("Zum Ändern", () => {
  it("checks the types' passwords and an SSH passphrase, not PINs, keys or own secrets", () => {
    const card = entry("card", "card", [secret("pin", "1234"), secret("cvc", "123")]);
    const ssh = entry("ssh", "ssh-key", [secret("private-key", "k"), secret("passphrase", "pp")]);
    const own = entry("own", "login", [secret("c-x", "x"), secret("password", "")]);
    const totp = entry("totp", "login", [{ id: "password", name: "", value: "t", kind: "totp" }]);
    expect(checkedPasswords(card)).toEqual([]);
    expect(checkedPasswords(ssh)).toEqual(["pp"]);
    expect(checkedPasswords(own)).toEqual([]);
    expect(checkedPasswords(totp)).toEqual([]);
  });

  it("marks a weak password, and one used in more than one entry with the count", () => {
    const strong = "Heizung-Wasser-Licht-42";
    expect(
      marks([
        entry("bank", "login", [secret("password", strong)]),
        entry("wifi", "wifi", [secret("password", strong)]),
        entry("ssh", "ssh-key", [secret("passphrase", strong)]),
        entry("mail", "login", [secret("password", "sommer2019")]),
        entry("datev", "login", [secret("password", "Kessel-Rohr-Ventil-7")]),
        entry("empty", "login", [secret("password", "")]),
      ]),
    ).toEqual({
      bank: [false, 3],
      wifi: [false, 3],
      ssh: [false, 3],
      mail: [true, 0],
      datev: [false, 0],
      empty: [false, 0],
    });
  });

  it("counts an entry once, even with the same password in two of its fields", () => {
    const strong = "Heizung-Wasser-Licht-42";
    const both = entry("both", "login", [secret("password", strong), secret("passphrase", strong)]);
    expect(marks([both])).toEqual({ both: [false, 0] });
  });

  it("puts an entry under Zum Ändern when weak or reused", () => {
    const base = entry("x", "login", []);
    expect(toChange(base)).toBe(false);
    expect(toChange({ ...base, weak: true })).toBe(true);
    expect(toChange({ ...base, reused: 2 })).toBe(true);
  });

  it("puts an entry there when someone who left could read it (K-307)", () => {
    const base = entry("x", "login", []);
    expect(toChange({ ...base, marks: [] })).toBe(false);
    const mark = { account: "bWF4", at: 1_800_000_000, fields: ["Passwort"] };
    expect(toChange({ ...base, marks: [mark] })).toBe(true);
  });

  // Issue 199: the note names the other entries, so someone can go and change them
  it("finds the other entries a password stands in, by title, never the entry itself", () => {
    const strong = "Heizung-Wasser-Licht-42";
    const bank = entry("bank", "login", [secret("password", strong)]);
    const all = [
      entry("wifi", "wifi", [secret("password", strong)]),
      bank,
      entry("ssh", "ssh-key", [secret("passphrase", strong)]),
      entry("own", "login", [secret("c-x", strong)]),
      entry("mail", "login", [secret("password", "sommer2019")]),
    ];
    expect(sharingPassword(bank, all).map((e) => e.id)).toEqual(["ssh", "wifi"]);
    expect(sharingPassword(all[4] as ShownEntry, all)).toEqual([]);
    // For many entries at once, as the security overview asks (#273)
    const sharers = passwordSharers(all);
    expect(all.map((e) => sharers(e))).toEqual(all.map((e) => sharingPassword(e, all)));
  });
});

// Review of #273: whoever has an entry shared and later joins its vault sees it twice
describe("Zum Ändern: an entry both in a vault and shared", () => {
  const login = (id: string) => entry(id, "login", [secret("password", "Ventil-Flansch-Muffe-3")]);
  const shared = (id: string) => ({ ...login(id), sharedBy: "Anna" });

  it("is not its own duplicate", () => {
    const marked = markToChange([login("bank"), shared("bank")]);
    expect(marked.map((e) => [e.reused, toChange(e)])).toEqual([
      [0, false],
      [0, false],
    ]);
  });

  it("counts and names once among the others", () => {
    const all = markToChange([login("router"), shared("bank"), login("bank")]);
    expect(all.map((e) => e.reused)).toEqual([2, 2, 2]);
    expect(sharingPassword(all[0] as ShownEntry, all).map((e) => e.id)).toEqual(["bank"]);
    expect(sharingPassword(all[2] as ShownEntry, all).map((e) => e.id)).toEqual(["router"]);
  });
});

// #193: an entry with „Läuft ab am“ comes under „Zum Ändern“ 30 days before; the device counts
// from the day it is given (the clock is set, not read)
describe("Zum Ändern: expiring entries", () => {
  const expiring = (id: string, day: string) =>
    entry(id, "note", [{ id: "expires", name: "Läuft ab am", value: day, kind: "text" }]);
  const entries = [
    expiring("zertifikat", "2027-01-10"),
    expiring("lizenz", "2027-01-11"),
    expiring("domain", "2026-12-18"),
    expiring("heute", "2026-12-11"),
    expiring("vorbei", "2026-12-01"),
    expiring("unlesbar", "Ende Januar"),
    entry("ohne", "login", []),
  ];
  const daysOn = (today: string) =>
    Object.fromEntries(markToChange(entries, today).map((e) => [e.id, [e.expiresIn, toChange(e)]]));

  it("counts the days to the expiry and lists the entry from 30 days before, also once expired", () => {
    expect(daysOn("2026-12-11")).toEqual({
      zertifikat: [30, true],
      lizenz: [31, false],
      domain: [7, true],
      heute: [0, true],
      vorbei: [-10, true],
      unlesbar: [undefined, false],
      ohne: [undefined, false],
    });
  });

  it("lists an entry the day the clock reaches 30 days before, not the day before", () => {
    expect(daysOn("2026-12-11").lizenz).toEqual([31, false]);
    expect(daysOn("2026-12-12").lizenz).toEqual([30, true]);
    expect(daysOn("2026-11-01").domain).toEqual([47, false]);
  });

  it("tells soon from urgent: 30 days before, and 7 days before", () => {
    const [soon, week, eight] = markToChange(
      [expiring("a", "2027-01-10"), expiring("b", "2026-12-18"), expiring("c", "2026-12-19")],
      "2026-12-11",
    );
    expect([soon, week, eight].map((e) => e && expiresSoon(e))).toEqual([true, true, true]);
    expect([soon, week, eight].map((e) => e && expiresUrgently(e))).toEqual([false, true, false]);
    expect(expiresSoon(entry("x", "login", []))).toBe(false);
    expect(expiresUrgently(entry("x", "login", []))).toBe(false);
  });

  it("keeps the expiry day on the entry and out of the list's subtitle", () => {
    const [shownEntry] = markToChange([expiring("zertifikat", "2027-01-10")], "2026-12-11");
    expect(shownEntry?.expires).toBe("2027-01-10");
    expect(shownEntry?.subtitle).toBe("");
  });
});

describe("an attached file (#195, P-29)", () => {
  // Someone changed the field's kind in a client from before attachments
  const file = (kind: "secret" | "text") => ({
    id: "attachment:Zm9v",
    name: "Vertrag.pdf",
    value: '{"version":1,"key":"geheim"}',
    kind,
  });
  const entryWith = (kind: "secret" | "text") =>
    shown({
      idText: "a",
      vaultIdText: "b",
      role: "edit",
      version: 1,
      content: {
        type: "note",
        title: "Vertrag",
        fields: [file(kind)],
        tags: [],
        favorite: false,
        history: [],
      },
    });

  it("is no password to check, and never the line under the title", () => {
    expect(checkedPasswords(entryWith("secret"))).toEqual([]);
    for (const kind of ["secret", "text"] as const) {
      const entry = entryWith(kind);
      expect([entry.subtitle, entry.username, entry.password, entry.website]).toEqual([
        "",
        "",
        "",
        "",
      ]);
    }
  });
});
