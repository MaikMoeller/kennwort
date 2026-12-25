import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_ATTACHMENT_SIZE } from "../sync/attachment.ts";
import { openBitwardenZip } from "./bitwarden-zip.ts";
import { openOnePassword1pux } from "./onepassword-1pux.ts";
import { openProtonPassZip } from "./protonpass-zip.ts";
import { sourceOf } from "./source.ts";
import { filesOf } from "./test/helpers.ts";
import { buildZip } from "./test/zip.ts";

// #195: whatever names, references and bytes a ZIP with attached files holds, the import answers
const json = (data: unknown) => JSON.stringify(data);
const text = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 12 }),
  fc.constantFrom("a", "a_1", "a/b", "..", "__proto__", "\u0000", "a__b.pdf", "a.1f.pdf"),
);
const name = text.filter((one) => !/[\\/\0]|\.\./.test(one));
const FORMATS = [
  {
    open: openBitwardenZip,
    index: (titles: string[]) => ({
      name: "data.json",
      data: json({ items: titles.map((title) => ({ type: 1, name: title, id: title })) }),
    }),
    path: (a: string, b: string) => `attachments/${a}/${b}`,
  },
  {
    open: openOnePassword1pux,
    index: (titles: string[]) => ({
      name: "export.data",
      data: json({
        accounts: [
          {
            vaults: [
              {
                attrs: { name: "Büro" },
                items: titles.map((title) => ({
                  overview: { title },
                  details: { documentAttributes: { fileName: title, documentId: title } },
                })),
              },
            ],
          },
        ],
      }),
    }),
    path: (a: string, b: string) => `files/${a}__${b}`,
  },
  {
    open: openProtonPassZip,
    index: (titles: string[]) => ({
      name: "Proton Pass/data.json",
      data: json({
        vaults: {
          v: {
            items: titles.map((title) => ({
              data: { type: "note", metadata: { name: title } },
              files: [title],
            })),
          },
        },
      }),
    }),
    path: (a: string) => `Proton Pass/files/${a}`,
  },
];

describe("ZIPs with attached files from outside", () => {
  it("are answered, whatever they name and wherever a byte changed", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...FORMATS),
        fc.array(text, { maxLength: 4 }),
        fc.uniqueArray(fc.tuple(name, name), {
          maxLength: 4,
          selector: ([a]) => a,
        }),
        fc.option(fc.tuple(fc.nat(), fc.integer({ min: 1, max: 255 }))),
        async ({ open, index, path }, titles, files, change) => {
          const { bytes } = buildZip([
            index(titles),
            ...files.map(([a, b]) => ({ name: path(a, b), data: `${a}/${b}` })),
          ]);
          if (change) {
            const at = change[0] % bytes.length;
            bytes[at] = (bytes[at] as number) ^ change[1];
          }
          const result = await open(sourceOf(bytes));
          if (!change) expect(result.ok).toBe(true);
          if (!result.ok) return;
          for (const [, content] of await filesOf(result))
            expect((content ?? "").length).toBeLessThanOrEqual(MAX_ATTACHMENT_SIZE);
        },
      ),
      { numRuns: 300 },
    );
  });
});
