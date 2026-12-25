import { describe, expect, it } from "vitest";
import { attachFile, attachmentIds, withoutAttachments } from "./attachment.ts";
import {
  REMOVED_ATTACHMENT_SECONDS,
  removeAttachment,
  removedAttachments,
} from "./attachment-history.ts";
import { type EntryContent, type Field, mergeContent } from "./content.ts";
import { bank, id, vaultId } from "./test/fixtures.ts";

// #195, P-29: a file taken out of its entry can be opened for as long as the server keeps it
const NOW = 1_800_000_000;
const attach = (name: string): Field => {
  const file = attachFile(
    { name, type: "text/plain", bytes: new Uint8Array(3) },
    { vaultId, entryId: id(0xe1) },
  );
  if (!file.ok) throw new Error(file.error);
  return file.value.field;
};
const [plan, contract] = [attach("Netzplan.pdf"), attach("Vertrag.pdf")];
const oldPassword = { fieldId: "password", value: "Alt-2025!", replacedAt: NOW - 9 };
const content: EntryContent = {
  ...bank,
  fields: [...bank.fields, plan, contract],
  history: [oldPassword],
};
const names = (of: EntryContent, now = NOW) =>
  removedAttachments(of, now).map(({ field, removedAt }) => [field.name, removedAt]);

describe("a file taken out of its entry", () => {
  it("is named no more, and can be opened from the history", () => {
    const without = removeAttachment(content, plan.id, NOW);
    expect(without.fields).toEqual([...bank.fields, contract]);
    expect(attachmentIds(without)).toEqual(attachmentIds({ fields: [contract] }));
    expect(without.history[0]).toEqual(oldPassword);
    expect(removedAttachments(without, NOW)).toEqual([{ field: plan, removedAt: NOW }]);
    // An older client keeps the item as the earlier value it is
    expect(without.history[1]).toEqual({
      fieldId: plan.id,
      value: JSON.stringify({ name: plan.name, reference: plan.value }),
      replacedAt: NOW,
    });
  });

  it("is listed until the server deletes it, the last one first", () => {
    const first = removeAttachment(content, plan.id, NOW);
    const both = removeAttachment(first, contract.id, NOW + 5);
    expect(names(both)).toEqual([
      ["Vertrag.pdf", NOW + 5],
      ["Netzplan.pdf", NOW],
    ]);
    const end = NOW + REMOVED_ATTACHMENT_SECONDS;
    expect(REMOVED_ATTACHMENT_SECONDS).toBe(2_592_000);
    expect(names(both, end - 1).length).toBe(2);
    expect(names(both, end)).toEqual([["Vertrag.pdf", NOW + 5]]);
    // The next removal clears out what is gone, and nothing else
    const later = removeAttachment(first, contract.id, end);
    expect(later.history.map((item) => item.fieldId)).toEqual(["password", contract.id]);
    expect(removeAttachment(first, contract.id, end - 1).history.length).toBe(3);
  });

  it("is only ever a file the entry has", () => {
    expect(removeAttachment(content, "password", NOW)).toBe(content);
    expect(removeAttachment(content, "attachment:other", NOW)).toBe(content);
  });

  it("is not listed while the entry names it again, and once if two devices took it out", () => {
    const mine = removeAttachment(content, plan.id, NOW);
    const theirs = removeAttachment(content, plan.id, NOW + 7);
    expect(names(mergeContent(content, mine, theirs, NOW + 9))).toEqual([["Netzplan.pdf", NOW]]);
    expect(names({ ...mine, fields: content.fields })).toEqual([]);
    // Also under the ID a merge gave a renamed one
    const renamed = { ...plan, id: `${plan.id}~${NOW}` };
    expect(names({ ...mine, fields: [renamed] })).toEqual([]);
  });

  it("leaves out what is no file or not readable as one", () => {
    const item = (fieldId: string, value: string) => ({ fieldId, value, replacedAt: NOW });
    const good = JSON.stringify({ name: "a.txt", reference: "{}" });
    const history = [
      item("attachment:a", "no json"),
      item("attachment:b", JSON.stringify({ name: 1, reference: "" })),
      item("note", good),
      item("attachment:c", good),
    ];
    expect(removedAttachments({ ...bank, history }, NOW)).toEqual([
      {
        field: { id: "attachment:c", name: "a.txt", value: "{}", kind: "secret" },
        removedAt: NOW,
      },
    ]);
  });

  it("does not go along to another entry", () => {
    const removed = removeAttachment(content, plan.id, NOW);
    expect(withoutAttachments(removed)).toEqual({ ...bank, history: [oldPassword] });
  });
});
