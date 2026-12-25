import { attachFile, isAttachment, uploadAttachment } from "@kennwort/core";
import { flush } from "solid-js";
import { expect, it } from "vitest";
import { office, router } from "./files.test-kit.ts";

// #195: a move ends the entry in its old vault, and with it its files (P-29)
it("leaves an entry with files where it is, files and all, and moves the others", async () => {
  const o = await office();
  const place = {
    vaultId: new Uint8Array(Buffer.from(o.buero, "base64url")),
    entryId: new Uint8Array(Buffer.from(o.entryId, "base64url")),
  };
  const file = attachFile({ name: "Vertrag.pdf", type: "", bytes: new Uint8Array(9) }, place);
  if (!file.ok) throw new Error(file.error);
  await uploadAttachment({ fetch: o.fetch, baseUrl: "", token: "t" }, place, file.value);
  await o.store.addFile(o.buero, o.entryId, file.value.field);
  const other = await o.store.save(o.buero, { ...router, title: "Telekom" });
  if (!other.ok) throw new Error(other.error);
  const moved = await o.store.moveEntries(o.buero, [o.entryId, other.value], o.books);
  if (!moved.ok) throw new Error(moved.error);
  expect(moved.value.notMoved).toEqual([o.entryId]);
  expect(moved.value.moved.map((m) => m.from)).toEqual([other.value]);
  flush();
  const kept = (await o.open()).entries().find((entry) => entry.idText === o.entryId);
  expect(kept?.vaultIdText).toBe(o.buero);
  expect(kept?.content.fields.some(isAttachment)).toBe(true);
});
