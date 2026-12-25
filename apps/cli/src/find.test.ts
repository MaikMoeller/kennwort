import type { ShownEntry, ShownField } from "@kennwort/client/entries/entries.ts";
import { describe, expect, it } from "vitest";
import { findEntry, findVault, pickField, pickOnly, readField, searchEntries } from "./find.ts";

const field = (id: string, kind: ShownField["kind"], value: string): ShownField => ({
  id,
  label: id,
  kind,
  value,
});

const entry = (id: string, title: string, fields: ShownField[]): ShownEntry => ({
  id,
  type: "login",
  title,
  subtitle: "",
  fields,
  username: fields.find((f) => f.id === "username")?.value ?? "",
  password: fields.find((f) => f.id === "password")?.value ?? "",
  website: fields.find((f) => f.id === "website")?.value ?? "",
  vault: "vault-1",
  favorite: false,
  tags: ["Heizung"],
  history: [],
  weak: false,
  reused: 0,
  changedAt: 0,
  changedBy: "",
  access: [],
});

const datev = entry("id-datev", "DATEV Unternehmen online", [
  field("username", "text", "anna@weber-haustechnik.de"),
  field("password", "secret", "Kupfer-Rohr-42"),
  field("website", "url", "https://www.datev.de"),
  field("totp", "totp", "otpauth://totp/DATEV?secret=JBSWY3DPEHPK3PXP"),
  field("notiz", "note", "Steuerbüro Kaiser"),
]);
const wlan = entry("id-wlan", "WLAN Büro", [
  field("ssid", "text", "Weber-Gast"),
  field("password", "secret", "Heizkessel-7"),
]);
const lexware = entry("id-lex", "Lexware", [field("username", "text", "jonas")]);
const entries = [datev, wlan, lexware];

describe("the search of the CLI", () => {
  it("finds by title, without regard to case or accents", () => {
    expect(searchEntries(entries, "buro").map((e) => e.id)).toEqual(["id-wlan"]);
    expect(searchEntries(entries, "DATEV").map((e) => e.id)).toEqual(["id-datev"]);
  });

  it("finds by username and by address", () => {
    expect(searchEntries(entries, "anna@").map((e) => e.id)).toEqual(["id-datev"]);
    expect(searchEntries(entries, "datev.de").map((e) => e.id)).toEqual(["id-datev"]);
  });

  it("never looks into secrets, one-time code keys, notes or tags", () => {
    for (const query of ["Kupfer", "Heizkessel", "JBSWY3DP", "Steuerbüro", "Heizung"])
      expect(searchEntries(entries, query)).toEqual([]);
  });

  it("lists every entry, sorted by title, for an empty query", () => {
    expect(searchEntries(entries, "  ").map((e) => e.title)).toEqual([
      "DATEV Unternehmen online",
      "Lexware",
      "WLAN Büro",
    ]);
  });
});

describe("which entry get means", () => {
  it("takes the ID", () => {
    expect(findEntry(entries, "id-wlan")).toEqual({ ok: true, value: wlan });
  });

  it("takes the whole title, without regard to case or accents", () => {
    expect(findEntry(entries, "wlan buro")).toEqual({ ok: true, value: wlan });
  });

  it("does not guess from a part of the title", () => {
    expect(findEntry(entries, "WLAN")).toEqual({ ok: false, error: "not-found" });
  });

  it("takes what is written like an ID only as one, never as a title", () => {
    const id = "Jd8vEjRWeJCrze8SNFZ4kA";
    const named = { ...wlan, id: "id-other", title: id };
    expect(findEntry([...entries, named], id)).toEqual({ ok: false, error: "no-such-entry-id" });
    expect(findEntry([named, { ...datev, id }], id)).toEqual({ ok: true, value: { ...datev, id } });
  });

  it("names the candidates when two entries share the title", () => {
    const twin = { ...wlan, id: "id-wlan-2" };
    expect(findEntry([...entries, twin], "WLAN Büro")).toEqual({
      ok: false,
      error: "ambiguous",
      candidates: [wlan, twin],
    });
  });
});

describe("which vault a reference means", () => {
  const vaults = new Map([
    ["v1", "Büro"],
    ["v2", "Baustelle"],
    ["v3", "baustelle"],
    ["v4", undefined],
    ["v5", "v1"],
  ]);

  it("is the one with this ID, else the one with this whole name", () => {
    expect(findVault(vaults, "v1")).toEqual({ ok: true, value: "v1" });
    expect(findVault(vaults, "buro")).toEqual({ ok: true, value: "v1" });
    expect(findVault(vaults, "v4")).toEqual({ ok: true, value: "v4" });
  });

  it("is none when the ID is gone, even if another vault is named like it", () => {
    const id = "q83vEjRWeJCrze8SNFZ4kA";
    expect(findVault(new Map([["v-mallory", id]]), id)).toEqual({
      ok: false,
      error: "no-such-vault-id",
    });
    expect(findVault(new Map([[id, "Büro"]]), id)).toEqual({ ok: true, value: id });
  });

  it("is none for a part of a name, and never picked between two", () => {
    expect(findVault(vaults, "Bü")).toEqual({ ok: false, error: "vault-not-found" });
    expect(findVault(vaults, "Baustelle")).toEqual({
      ok: false,
      error: "vault-ambiguous",
      candidates: ["v2", "v3"],
    });
  });
});

describe("which field get prints", () => {
  it("is the password without --field", () => {
    expect(pickField(datev, undefined)).toEqual({ ok: true, value: datev.fields[1] });
  });

  it("is the first secret field of an entry without a password", () => {
    const card = entry("id-card", "Firmenkarte", [
      field("holder", "text", "Jonas Weber"),
      field("number", "secret", "4111"),
    ]);
    expect(pickField(card, undefined)).toEqual({ ok: true, value: card.fields[1] });
  });

  it("is the field named by ID or label", () => {
    expect(pickField(datev, "username")).toEqual({ ok: true, value: datev.fields[0] });
    expect(
      pickField(
        { ...datev, fields: [{ ...field("x", "text", "1"), label: "Kundennummer" }] },
        "kundennummer",
      ),
    ).toEqual({ ok: true, value: { ...field("x", "text", "1"), label: "Kundennummer" } });
  });

  it("names the fields there are when it has none such, never their values", () => {
    const picked = pickField(lexware, "password");
    expect(picked).toEqual({ ok: false, error: "no-field", fields: ["username"] });
    expect(JSON.stringify(pickField(datev, "pin"))).not.toContain("Kupfer");
  });

  it("is the first of several addresses, as an imported login has them", () => {
    const pages = ["https://a.test", "https://b.test"].map((url, index) => ({
      ...field(`website-${index}`, "url", url),
      label: "Website",
    }));
    expect(pickField({ ...datev, fields: pages }, "Website")).toEqual({
      ok: true,
      value: pages[0],
    });
  });

  it("gives the current one-time code for a TOTP field, never its key", () => {
    const read = readField(field("totp", "totp", "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP"), 0);
    expect(read).toEqual({ ok: true, value: "282760" });
  });

  it("refuses an empty field and a TOTP key it cannot read", () => {
    expect(readField(field("password", "secret", ""), 0)).toEqual({
      ok: false,
      error: "empty-field",
    });
    expect(readField(field("totp", "totp", "otpauth://hotp/x"), 0)).toEqual({
      ok: false,
      error: "invalid-totp",
    });
  });
});

describe("which field a reference of run means", () => {
  const twins = [
    { ...field("a", "secret", "1"), label: "PIN" },
    { ...field("b", "secret", "2"), label: "pin" },
  ];

  it("is never picked between two of the same name; the ID decides", () => {
    const both = { ...datev, fields: twins };
    expect(pickOnly(both, "PIN")).toEqual({
      ok: false,
      error: "ambiguous-field",
      fields: ["a", "b"],
    });
    expect(pickOnly(both, "b")).toEqual({ ok: true, value: twins[1] });
    expect(pickOnly(both, "c")).toEqual({ ok: false, error: "no-field", fields: ["a", "b"] });
  });

  it("is not picked between two with the same ID either", () => {
    const same = { ...datev, fields: twins.map((twin) => ({ ...twin, id: "password" })) };
    expect(pickOnly(same, "password").ok).toBe(false);
  });
});

describe("an attached file (#195, P-29)", () => {
  const file = { ...field("attachment:Zm9v", "secret", '{"key":"geheim"}'), label: "Vertrag.pdf" };
  const contract = entry("id-vertrag", "Vertrag", [field("note", "note", "Wartung"), file]);

  it("is never what get prints, without a field, by its ID or by its name", () => {
    for (const ref of [file.id, "vertrag.pdf"])
      expect(pickOnly(contract, ref)).toEqual({ ok: false, error: "no-field", fields: ["note"] });
    for (const ref of [undefined, file.id, "vertrag.pdf"])
      expect(pickField(contract, ref)).toEqual({ ok: false, error: "no-field", fields: ["note"] });
  });

  it("does not stand in the way of another secret field", () => {
    const pin = field("pin", "secret", "4711");
    const both = entry("id-tresor", "Tresor", [file, pin]);
    expect(pickField(both, undefined)).toEqual({ ok: true, value: pin });
  });
});
