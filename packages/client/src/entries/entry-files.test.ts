import { attachFile, type EntryContent, encodeBytes, isAttachment } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { beforeEach, describe, expect, it } from "vitest";
import { matchesSearch } from "../search.ts";
import { type StoredEntry, shown } from "./entries.ts";
import { filesOf } from "./entry-files.ts";

// #195 (P-29): what list, detail and search get of an attached file; its field holds the file's key
beforeEach(() => setLocale("de", { reload: false }));

const place = { vaultId: new Uint8Array(16), entryId: new Uint8Array(16) };
const attached = (name: string, size = 3) => {
  const sealed = attachFile(
    { name, type: "application/pdf", bytes: new Uint8Array(size).fill(1) },
    place,
  );
  if (!sealed.ok) throw new Error(sealed.error);
  return sealed.value.field;
};
const router = (content: Partial<EntryContent>): StoredEntry => ({
  idText: "a",
  vaultIdText: "b",
  role: "edit",
  version: 1,
  content: {
    type: "login",
    title: "Router",
    fields: [],
    tags: [],
    favorite: false,
    history: [],
    ...content,
  },
});
const password = {
  id: "password",
  name: "Passwort",
  value: "Rohr-Ventil!",
  kind: "secret",
} as const;

describe("an attached file as the app shows it", () => {
  it("is a file with its cleaned name and size, and no field", () => {
    const field = attached("../Vertrag\u202efdp.exe", 1234);
    const entry = shown(router({ fields: [password, field] }));
    expect(entry.files).toEqual([
      { fieldId: field.id, name: "Vertragfdp.exe", type: "application/pdf", size: 1234 },
    ]);
    expect(entry.fields.map((f) => f.id)).toEqual(["password"]);
  });

  it("never carries the file's key to the interface, not in the history nor in the marks", () => {
    const field = attached("Vertrag.pdf");
    const key = (JSON.parse(field.value) as { key: string }).key;
    const entry = shown(
      router({
        fields: [password, field],
        // A client from before attachments let someone edit the field like a password
        history: [{ fieldId: field.id, value: field.value, replacedAt: 1_800_000_000 }],
        toChange: [
          { account: encodeBytes(new Uint8Array(16)), at: 1, fields: ["password", field.id] },
        ],
      }),
    );
    expect(JSON.stringify(entry)).not.toContain(key);
    expect(entry.history).toEqual([]);
    expect(entry.marks?.[0]?.fields).toEqual(["Passwort", "Vertrag.pdf"]);
  });

  it("says why a reference opens nothing", () => {
    const field = attached("Vertrag.pdf");
    const of = (value: string) => filesOf(router({ fields: [{ ...field, value }] }).content);
    const named = { fieldId: field.id, name: "Vertrag.pdf" };
    expect(of('{"version":2}')).toEqual([{ ...named, unreadable: "newer" }]);
    expect(of("kaputt")).toEqual([{ ...named, unreadable: "damaged" }]);
    expect(of('{"version":1}')).toEqual([{ ...named, unreadable: "damaged" }]);
    // The apps attach nothing larger: a size beyond is made up, and would load without end
    const huge = JSON.stringify({ ...JSON.parse(field.value), size: 2 ** 40 });
    expect(of(huge)).toEqual([{ ...named, unreadable: "damaged" }]);
    expect(isAttachment(field)).toBe(true);
  });

  it("is found by its name", () => {
    const field = attached("Wartungsvertrag 2026.pdf");
    const entry = shown(router({ fields: [field] }));
    expect(matchesSearch(entry, "wartung")).toBe(true);
    expect(matchesSearch(entry, (JSON.parse(field.value) as { key: string }).key)).toBe(false);
  });
});
