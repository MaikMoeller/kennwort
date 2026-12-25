import { describe, expect, it } from "vitest";
import { parseProtonPassJson } from "./protonpass-json.ts";
import { parseProtonPassZip } from "./protonpass-zip.ts";
import { compact, filesOf, fixture } from "./test/helpers.ts";
import { buildZip } from "./test/zip.ts";

// K-502 Teil 2: Proton Pass's export as downloaded, `Proton Pass/data.json` in a ZIP
describe("Proton Pass ZIP (K-502)", () => {
  it("reads data.json from the archive", async () => {
    const expected = compact(parseProtonPassJson(fixture("protonpass.json")));
    expect(expected.length).toBeGreaterThan(5);
    expect(compact(await parseProtonPassZip(fixture("protonpass.zip")))).toEqual(expected);
  });

  it("refuses an archive without it, and what is not a ZIP", async () => {
    const loose = buildZip([{ name: "data.json", data: fixture("protonpass.json") }]);
    expect(await parseProtonPassZip(loose.bytes)).toEqual({ ok: false, error: "wrong-format" });
    expect(await parseProtonPassZip(fixture("protonpass.json"))).toEqual({
      ok: false,
      error: "bad-zip",
    });
  });

  // #195: names as Proton's getExportFileName and sanitizeFileName write them
  it("brings the attached files, by the names their items give", async () => {
    const item = (title: string, files: unknown, more = {}) => ({
      data: { type: "login", metadata: { name: title, note: "" }, content: { password: "x" } },
      files,
      ...more,
    });
    const items = [
      item("Router", ["Port/Liste.1f3a9c.pdf", " LIESMICH.1f3a9d"]),
      item("Heizung", ["Vertrag v1.2.77ab.docx", "fehlt.abc1.txt", "dead.12ab.beef"], {
        data: { type: "note", metadata: { name: "Heizung", note: "" }, content: {} },
      }),
      item("Karte", ["Karte.55.png"], {
        data: { type: "creditCard", metadata: { name: "Karte", note: "" }, content: { pin: "1" } },
      }),
      item("Papierkorb", ["weg/1.99.txt"], { state: 2 }),
      item("Alt", undefined),
    ];
    const inFiles = (name: string) => ({ name: `Proton Pass/files/${name}`, data: name });
    const built = buildZip([
      {
        name: "Proton Pass/data.json",
        data: JSON.stringify({ vaults: { a: { name: "Büro", items } } }),
      },
      ...[
        "Port_Liste.1f3a9c.pdf",
        "LIESMICH.1f3a9d",
        "Vertrag v1.2.77ab.docx",
        "dead.12ab.beef",
        "Karte.55.png",
        "weg_1.99.txt",
        "übrig.77.pdf",
      ].map(inFiles),
    ]);
    const result = await parseProtonPassZip(built.bytes);
    expect(await filesOf(result)).toEqual([
      ["Port/Liste.pdf", "Port_Liste.1f3a9c.pdf"],
      [" LIESMICH", "LIESMICH.1f3a9d"],
      ["Vertrag v1.2.docx", "Vertrag v1.2.77ab.docx"],
      ["fehlt.txt", "(not-in-export)"],
      ["dead.beef", "dead.12ab.beef"],
      ["Karte.png", "Karte.55.png"],
    ]);
    expect(result.ok && result.files?.unplaced).toEqual([{ name: "übrig.pdf", entry: undefined }]);
    expect(result.ok && result.value.map(({ content }) => content.title)).toEqual([
      "Router",
      "Heizung",
      "Karte",
      "Alt",
    ]);
  });

  it("knows the files only by name without the ZIP", async () => {
    const data = { type: "note", metadata: { name: "x", note: "" } };
    const items = [{ data, files: ["ohne", "a.12.b\nc", "a.1f.txt.zip", "a.1fz"] }];
    const json = JSON.stringify({ vaults: { a: { name: "", items } } });
    expect(await filesOf(parseProtonPassJson(json))).toEqual([
      ["ohne", "(not-in-export)"],
      ["a.b\nc", "(not-in-export)"],
      ["a.1f.txt.zip", "(not-in-export)"],
      ["a.1fz", "(not-in-export)"],
    ]);
  });
});
