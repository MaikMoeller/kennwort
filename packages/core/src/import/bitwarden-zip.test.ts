import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseBitwardenJson } from "./bitwarden-json.ts";
import { parseBitwardenZip } from "./bitwarden-zip.ts";
import { compact, filesOf, fixture } from "./test/helpers.ts";
import { buildZip } from "./test/zip.ts";

// #195: folders and names as Bitwarden's getDecryptedExportZip writes them
type Item = { id?: string; name: string; type?: number };
const parse = (items: Item[], files: string[]) =>
  parseBitwardenZip(
    buildZip([
      { name: "data.json", data: JSON.stringify({ items: items.map((i) => ({ type: 1, ...i })) }) },
      { name: "attachments/", data: "", method: "stored" },
      ...files.map((name) => ({ name: `attachments/${name}`, data: name })),
    ]).bytes,
  );
/** Each entry's title with the files it got, then what no entry got */
const whose = async (items: Item[], files: string[]) => {
  const result = await parse(items, files);
  if (!result.ok) return result.error;
  const got: (string | undefined)[][] = [];
  for (const entry of result.value) {
    const own = await filesOf({ ...result, value: [entry] });
    got.push([entry.content.title, ...own.map(([, text]) => text)]);
  }
  return { got, unplaced: result.files?.unplaced.map(({ entry, name }) => `${entry}/${name}`) };
};

describe("Bitwarden ZIP with attachments (#195)", () => {
  it("reads data.json as the JSON export", async () => {
    const built = buildZip([{ name: "data.json", data: fixture("bitwarden.json") }]);
    expect(compact(await parseBitwardenZip(built.bytes))).toEqual(
      compact(parseBitwardenJson(fixture("bitwarden.json"))),
    );
  });

  it("gives an entry of any type the files of the folder with its name", async () => {
    const items = [{ name: "Bank: Büro/Lager" }, { name: "WLAN", type: 2 }, { name: "Leer" }];
    const files = ["Bank_ Büro_Lager/Vertrag.pdf", "Bank_ Büro_Lager/a.txt", "WLAN/b.txt"];
    expect(await whose(items, files)).toEqual({
      got: [
        ["Bank: Büro/Lager", "Bank_ Büro_Lager/Vertrag.pdf", "Bank_ Büro_Lager/a.txt"],
        ["WLAN", "WLAN/b.txt"],
        ["Leer"],
      ],
      unplaced: [],
    });
    const result = await parse(items, files);
    expect((await filesOf(result)).map(([name]) => name)).toEqual([
      "Vertrag.pdf",
      "a.txt",
      "b.txt",
    ]);
  });

  it("writes every sign Bitwarden replaces as one underscore", async () => {
    expect(await whose([{ name: 'a/\\><:"|?*b__c' }], ["a_b_c/x"])).toEqual({
      got: [['a/\\><:"|?*b__c', "a_b_c/x"]],
      unplaced: [],
    });
  });

  it("tells entries of one name apart only when each has a folder", async () => {
    const twice = [{ name: "Bank" }, { name: "Bank" }];
    expect(await whose(twice, ["Bank/1", "Bank_1/2"])).toEqual({
      got: [
        ["Bank", "Bank/1"],
        ["Bank", "Bank_1/2"],
      ],
      unplaced: [],
    });
    // Whose folder it is when only one of them has files, nobody can tell
    expect(await whose(twice, ["Bank/1"])).toEqual({
      got: [["Bank"], ["Bank"]],
      unplaced: ["Bank/1"],
    });
  });

  it("gives no files away when two names lead to one folder", async () => {
    const named = [{ name: "a/b" }, { name: "a:b" }];
    const third = [{ name: "Bank" }, { name: "Bank" }, { name: "Bank_1" }];
    expect(await whose(named, ["a_b/1"])).toEqual({ got: [["a/b"], ["a:b"]], unplaced: ["a_b/1"] });
    expect(await whose(third, ["Bank/1", "Bank_1/2"])).toEqual({
      got: [["Bank"], ["Bank"], ["Bank_1"]],
      unplaced: ["Bank/1", "Bank_1/2"],
    });
  });

  it("gives no files away when a folder shows an entry of the name the export left out", async () => {
    // A card a policy forbids is missing in data.json, its files are not
    expect(await whose([{ name: "Bank" }], ["Bank/card", "Bank_1/login"])).toEqual({
      got: [["Bank"]],
      unplaced: ["Bank/card", "Bank_1/login"],
    });
    const twice = [{ name: "Bank" }, { name: "Bank" }];
    expect(await whose(twice, ["Bank/1", "Bank_1/2", "Bank_2/3"])).toEqual({
      got: [["Bank"], ["Bank"]],
      unplaced: ["Bank/1", "Bank_1/2", "Bank_2/3"],
    });
    // Bank_1 has an entry of its own here
    expect(await whose([{ name: "Bank" }, { name: "Bank_1" }], ["Bank/1", "Bank_1/2"])).toEqual({
      got: [
        ["Bank", "Bank/1"],
        ["Bank_1", "Bank_1/2"],
      ],
      unplaced: [],
    });
  });

  // Folders as getDecryptedExportZip makes them: only an item with files takes one, and counts
  it("never puts a file into another entry, whichever entries have files", async () => {
    const name = fc.constantFrom("Bank", "Bank_1", "Bank_2", "a/b", "a:b", "a_b", "a_b_1", "", "0");
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.record({ name, attached: fc.boolean() }), { maxLength: 5 }),
        async (all) => {
          const items = all.map((item, i) => ({ ...item, id: `${i}` }));
          const taken = new Map<string, number>();
          const files = items.flatMap(({ id, name, attached }) => {
            if (!attached) return [];
            const n = taken.get(name) ?? 0;
            taken.set(name, n + 1);
            const folder = name.replace(/[/\\><:"|?*]/g, "_").replace(/__+/g, "_");
            return [`${folder}${n === 0 ? "" : `_${n}`}/of ${id}`];
          });
          const result = await whose(items, files);
          if (typeof result === "string") throw new Error(result);
          for (const [i, [, ...own]] of result.got.entries())
            for (const file of own) expect(file?.endsWith(`/of ${i}`)).toBe(true);
          const found = result.got.flatMap(([, ...own]) => own).length;
          expect(found + (result.unplaced ?? []).length).toBe(files.length);
        },
      ),
      { numRuns: 1_000 },
    );
  }, 30_000);

  it("takes a folder named by the entry's ID as well", async () => {
    const items = [
      { id: "id-1", name: "Bank" },
      { id: "id-2", name: "Bank" },
      { id: "id-3", name: "id-1" },
    ];
    expect(await whose(items, ["id-1/a", "id-2/b", "Bank/c", "Bank_1/d"])).toEqual({
      got: [["Bank", "Bank/c"], ["Bank", "id-2/b", "Bank_1/d"], ["id-1"]],
      // The first Bank's by its ID, or the third entry's by its name
      unplaced: ["id-1/a"],
    });
  });

  it("names files that lie in no folder, or in one no entry has", async () => {
    const items = [{ name: "" }, { name: "Bank" }];
    expect(await whose(items, ["lose.txt", "Weg/a/b.txt", "Bank/c/d.txt"])).toEqual({
      got: [[""], ["Bank", "Bank/c/d.txt"]],
      unplaced: ["undefined/lose.txt", "Weg/a/b.txt"],
    });
  });

  it("gives a file in no folder to nobody, not to an entry without a name", async () => {
    expect(await whose([{ id: "a", name: "" }], ["lose.txt"])).toEqual({
      got: [[""]],
      unplaced: ["undefined/lose.txt"],
    });
  });

  it("answers many entries of one name in time", async () => {
    const items = Array.from({ length: 9_000 }, (_, i) => ({ id: `${i ** 3}`, name: "Bank" }));
    const files = Array.from({ length: 9_000 }, (_, i) => (i === 0 ? "Bank/x" : `Bank_${i}/x`));
    const result = await parse(items, files);
    expect(result.ok && result.files?.unplaced).toEqual([]);
    const fewer = await parse(items, files.slice(1));
    expect(fewer.ok && fewer.files?.unplaced.length).toBe(8_999);
  }, 10_000);

  it("refuses what the JSON import refuses, and an archive without data.json", async () => {
    const zip = (name: string, data: string) => parseBitwardenZip(buildZip([{ name, data }]).bytes);
    expect(await zip("data.json", '{"encrypted":true}')).toEqual({
      ok: false,
      error: "account-encrypted",
    });
    expect(await zip("export.data", "{}")).toEqual({ ok: false, error: "wrong-format" });
  });
});
