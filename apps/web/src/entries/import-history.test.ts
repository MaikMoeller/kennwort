import { IMPORT_FORMATS } from "@kennwort/core";
import { expect, it } from "vitest";
import { contentsToImport, previewRows } from "../import/preview.ts";
import { contentOf, inputOf } from "./entry-input.ts";

// Issue #323: KeePass keeps ten earlier passwords, as many as an entry here keeps of a field
const old = (month: number) =>
  `<Entry><Times><LastModificationTime>${new Date(Date.UTC(2020, month, 1)).toISOString()}</LastModificationTime></Times><String><Key>Password</Key><Value>alt-${month}</Value></String></Entry>`;
const keepass = `<KeePassFile><Root><Group><Name>R</Name><Entry><String><Key>Title</Key><Value>Router</Value></String><String><Key>Password</Key><Value>jetzt</Value></String><History>${Array.from({ length: 10 }, (_, i) => old(i)).join("")}</History></Entry></Group></Root></KeePassFile>`;

it("keeps the passwords replaced since the import over the ones that came with it", async () => {
  const format = IMPORT_FORMATS.find(({ id }) => id === "keepass-xml");
  const file = await format?.parse(new TextEncoder().encode(keepass));
  if (!file?.ok) throw new Error("not read");
  const choices = { take: new Set<number>(), foldersAsTags: false, targets: new Map() };
  const [write] = contentsToImport(file.value, previewRows(file.value, []), choices);
  if (write?.kind !== "new") throw new Error("nothing to write");
  const start = 1_790_000_000;
  const changed = ["neu-1", "neu-2", "neu-3"].reduce((content, value, day) => {
    const input = inputOf(content);
    const fields = input.fields.map((f) => (f.id === "password" ? { ...f, value } : f));
    return contentOf({ ...input, fields }, content, start + day * 86_400);
  }, write.content);
  expect(changed.history.map((h) => h.value)).toEqual([
    ...["alt-3", "alt-4", "alt-5", "alt-6", "alt-7", "alt-8", "alt-9"],
    ...["jetzt", "neu-1", "neu-2"],
  ]);
  expect(changed.history[0]?.replacedAt).toBe(Date.UTC(2020, 3, 1) / 1000);
});
