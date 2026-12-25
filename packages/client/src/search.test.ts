import { setLocale } from "@kennwort/ui";
import { beforeEach, describe, expect, it } from "vitest";
import { shown } from "./entries/entries.ts";
import { folded, matchesSearch, titleFirst } from "./search.ts";

// K-306 part 5: the search over everything but the secrets
beforeEach(() => setLocale("de", { reload: false }));

const entry = shown({
  idText: "e1",
  vaultIdText: "v",
  role: "edit",
  version: 1,
  content: {
    type: "wifi",
    title: "WLAN Büro",
    fields: [
      { id: "ssid", name: "", value: "Weber-Buero", kind: "text" },
      { id: "password", name: "", value: "Heizung-Wasser-42", kind: "secret" },
      { id: "c-mail", name: "", value: "it@weber-haustechnik.test", kind: "email" },
      { id: "c-url", name: "", value: "https://router.lan", kind: "url" },
      { id: "c-note", name: "", value: "Schlüssel beim Nachbarn", kind: "note" },
      { id: "c-totp", name: "", value: "JBSWY3DPEHPK3PXP", kind: "totp" },
      { id: "c-other", name: "", value: "geheimnis", kind: "custom" as never },
      { id: "c-straße", name: "", value: "Hauptstraße 1", kind: "text" },
    ],
    tags: ["Werkstatt"],
    favorite: false,
    history: [{ fieldId: "password", value: "alt-Passwort", replacedAt: 1 }],
  },
});

describe("search over everything", () => {
  it("folds case, accents and ß", () => {
    expect(folded("Büro STRAẞE Crème")).toBe("buro strasse creme");
  });

  it("finds an entry by title, type, tag and every field that is not secret", () => {
    for (const text of [
      "buro",
      "BÜRO",
      " wlan ",
      "werkstatt",
      "weber-buero",
      "haustechnik.test",
      "router.lan",
      "nachbarn",
      "Hauptstrasse",
      "",
    ])
      expect(matchesSearch(entry, text), text).toBe(true);
  });

  // #325: "telekom büro" and "büro telekom" are the same search
  it("finds an entry by several words in any order and from different fields, each a part of one", () => {
    for (const text of ["büro wlan", "wlan  BÜRO", "nachbar router wlan", "werkst\thaupt"])
      expect(matchesSearch(entry, text), text).toBe(true);
  });

  it("does not find an entry that has only some of the words, nor a word across two fields", () => {
    for (const text of ["wlan keller", "büro Heizung", "büroweber"])
      expect(matchesSearch(entry, text), text).toBe(false);
  });

  it("searches the kind of an entry in the language of now", () => {
    expect(matchesSearch({ ...entry, title: "x", type: "note" }, "notiz")).toBe(true);
    const note = { ...entry, title: "x", type: "note" as const };
    expect(matchesSearch(note, "notiz")).toBe(true);
    setLocale("en", { reload: false });
    expect(matchesSearch(note, "notiz")).toBe(false);
    expect(matchesSearch(note, "note")).toBe(true);
  });

  it("never finds an entry by an attached file's key, whatever kind the field claims (P-29)", () => {
    const { fields } = entry;
    const key = {
      id: "attachment:x",
      label: "Vertrag.pdf",
      name: "Vertrag.pdf",
      value: "Dateikey",
      kind: "text" as const,
    };
    expect(matchesSearch({ ...entry, fields: [...fields, key] }, "Dateikey")).toBe(false);
  });

  it("never finds an entry by a secret, a TOTP key, an earlier password or an unknown kind", () => {
    for (const text of ["Heizung", "JBSWY3DP", "alt-Passwort", "geheimnis", "Kunden"])
      expect(matchesSearch(entry, text), text).toBe(false);
  });
});

// #325: Enter opens the first one, so a title typed as it stands is not below a match of words
describe("order of what the search finds", () => {
  const titled = (...titles: string[]) => titles.map((title) => ({ ...entry, title }));
  const order = (titles: string[], search: string) =>
    titleFirst(titled(...titles), search).map((e) => e.title);

  it("has the titles with the whole search first, otherwise as it was", () => {
    const titles = ["Großhandel Portal", "Portal Weber", "Weber Portal", "Mein Weber Portal"];
    expect(order(titles, " weber PORTAL ")).toEqual([
      "Weber Portal",
      "Mein Weber Portal",
      "Großhandel Portal",
      "Portal Weber",
    ]);
  });

  it("counts only the title, not another field with the same text", () => {
    expect(order(["Anna", "Router.lan"], "router.lan")).toEqual(["Router.lan", "Anna"]);
  });

  it("stays the same without a search", () => {
    expect(order(["B", "A"], " ")).toEqual(["B", "A"]);
  });
});
