import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { messageTexts, readTerms, retiredTerms } from "./terms.ts";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");
const terms = readTerms(read("DESIGN.md"));

describe("one word for each thing (#192)", () => {
  it("DESIGN.md lists the terms with what they replaced", () => {
    const byTerm = new Map(terms.map((term) => [term.term, term]));
    expect(byTerm.get("Notfall-Blatt")).toMatchObject({ english: "Recovery Kit" });
    expect(byTerm.get("Geräteschlüssel")?.retired).toContain("Secret Key");
    expect(byTerm.get("Wiederherstellungsschlüssel")?.retired).toContain("Recovery Key");
    expect(byTerm.get("Wiederherstellung durch die Firma")?.retired).toContain("Firmen-Recovery");
    const retired = terms.flatMap((term) => term.retired);
    for (const name of ["Recovery-Kit", "Account Key", "Chiffretext", "Geheimtext", "SHA-1"])
      expect(retired).toContain(name);
  });

  it.each(["messages/de.json", "apps/extension/public/_locales/de/messages.json"])(
    "%s uses no retired term",
    (path) => {
      expect(retiredTerms(JSON.parse(read(path)), terms)).toEqual([]);
    },
  );

  it("finds a retired term in any spelling, compound or variant", () => {
    const messages = {
      a: "Dein Recovery-Kit",
      b: "das SECRET-KEY-Feld",
      c: [{ match: { "n=one": "ein Geheimtext", "n=*": "{n} Einträge" } }],
      d: "Die Recovery der Firma",
    };
    expect(retiredTerms(messages, terms)).toEqual([
      "a: Recovery-Kit",
      "a: Kit",
      "a: Recovery",
      "b: Secret Key",
      "c: Geheimtext",
      "d: Recovery",
    ]);
  });

  it("allows the English name only in brackets right behind its term", () => {
    expect(retiredTerms({ a: "Geräteschlüssel (Secret Key)" }, terms)).toEqual([]);
    expect(retiredTerms({ a: "Schlüssel (Secret Key)" }, terms)).toEqual(["a: Secret Key"]);
    expect(retiredTerms({ a: "Notfall-Blatt (Secret Key)" }, terms)).toEqual(["a: Secret Key"]);
    expect(retiredTerms({ a: "Geräteschlüssel, Secret Key" }, terms)).toEqual(["a: Secret Key"]);
  });

  it("reads the texts of variants under the key of their message", () => {
    expect(messageTexts({ a: "x", b: [{ match: { one: "y", other: "z" } }] })).toEqual([
      { key: "a", text: "x" },
      { key: "b", text: "y" },
      { key: "b", text: "z" },
    ]);
  });
});
