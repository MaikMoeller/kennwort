import { fileField, removedFilesOf } from "@kennwort/client/entries/entry-files.ts";
import {
  attachFile,
  type Connection,
  downloadAttachment,
  isAttachment,
  readAttachment,
  uploadAttachment,
} from "@kennwort/core";
import { openAttachment } from "@kennwort/crypto";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { contentOf, inputOf } from "../entries/entry-input.ts";
import { handoverWrites } from "../handover/handover.ts";
import { type Office, office } from "./files.test-kit.ts";

// #195 (P-29): the entry store names an uploaded file in its entry and drops it, and no other way of
// writing an entry loses one
const fromB64 = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));
const upload = async (o: Office, name: string) => {
  const place = { vaultId: fromB64(o.buero), entryId: fromB64(o.entryId) };
  const bytes = new TextEncoder().encode(name);
  const file = attachFile({ name, type: "text/plain", bytes }, place);
  if (!file.ok) throw new Error(file.error);
  const connection: Connection = { fetch: o.fetch, baseUrl: "", token: "t" };
  await uploadAttachment(connection, place, file.value);
  return file.value.field;
};
const now = (store: Office["store"], id: string) => {
  flush();
  return store.entries().find((entry) => entry.idText === id);
};
const filesNow = (store: Office["store"], id: string) =>
  now(store, id)
    ?.content.fields.filter(isAttachment)
    .map((f) => f.name);

describe("files in an entry", () => {
  it("adds an uploaded file and takes it out again, for every device", async () => {
    const o = await office();
    const contract = await upload(o, "Vertrag.pdf");
    const plan = await upload(o, "Netzplan.png");
    expect(await o.store.addFile(o.buero, o.entryId, contract)).toEqual({
      ok: true,
      value: o.entryId,
    });
    expect((await o.store.addFile(o.buero, o.entryId, plan)).ok).toBe(true);
    // Tried again after an answer that got lost
    expect((await o.store.addFile(o.buero, o.entryId, plan)).ok).toBe(true);
    expect(filesNow(await o.open(), o.entryId)).toEqual(["Vertrag.pdf", "Netzplan.png"]);
    expect((await o.store.removeFile(o.buero, o.entryId, contract.id)).ok).toBe(true);
    expect(filesNow(await o.open(), o.entryId)).toEqual(["Netzplan.png"]);
  });

  it("still opens a file taken out of the entry, for as long as the server has it", async () => {
    const o = await office();
    const contract = await upload(o, "Vertrag.pdf");
    await o.store.addFile(o.buero, o.entryId, contract);
    await o.store.removeFile(o.buero, o.entryId, contract.id);
    // Changing the entry in the editor afterwards does not lose it either
    const base = now(o.store, o.entryId)?.content;
    if (!base) throw new Error("no entry");
    await o.store.saveNow(o.buero, contentOf(inputOf(base), base), o.entryId);
    const content = now(await o.open(), o.entryId)?.content;
    if (!content) throw new Error("no entry");
    expect(removedFilesOf(content).map((f) => f.name)).toEqual(["Vertrag.pdf"]);
    const field = fileField(content, contract.id);
    const read = field && readAttachment(field);
    if (!read?.ok) throw new Error("not readable");
    const place = { vaultId: fromB64(o.buero), entryId: fromB64(o.entryId) };
    const connection: Connection = { fetch: o.fetch, baseUrl: "", token: "t" };
    const chunks = await downloadAttachment(connection, place, read.value);
    const opened = openAttachment(read.value, place, chunks ?? []);
    expect(opened.ok && new TextDecoder().decode(opened.value)).toBe("Vertrag.pdf");
    expect(fileField(content, "password")).toBeUndefined();
  });

  it("does not save an entry that would name a file the server lacks, now or later", async () => {
    const o = await office();
    const place = { vaultId: fromB64(o.buero), entryId: fromB64(o.entryId) };
    const lost = attachFile({ name: "x", type: "", bytes: new Uint8Array(1) }, place);
    if (!lost.ok) throw new Error(lost.error);
    const added = await o.store.addFile(o.buero, o.entryId, lost.value.field);
    expect(added).toEqual({ ok: false, error: "missing-file" });
    await o.store.trashEntry(o.buero, o.entryId);
    await o.store.restoreEntry(o.buero, o.entryId);
    expect(filesNow(await o.open(), o.entryId)).toEqual([]);
  });

  it("says so when the server is gone or the entry was deleted, and leaves nothing waiting", async () => {
    const o = await office();
    const field = await upload(o, "Vertrag.pdf");
    o.state.down = true;
    expect(await o.store.addFile(o.buero, o.entryId, field)).toEqual({
      ok: false,
      error: "unreachable",
    });
    o.state.down = false;
    expect(filesNow(o.store, o.entryId)).toEqual([]);
    await o.store.trashEntry(o.buero, o.entryId);
    await o.store.purgeEntry(o.buero, o.entryId);
    expect((await o.store.addFile(o.buero, o.entryId, field)).ok).toBe(false);
    expect((await o.store.addFile(o.buero, "no id", field)).ok).toBe(false);
  });

  it("only ever removes files, whatever ID it is given", async () => {
    const o = await office();
    await o.store.removeFile(o.buero, o.entryId, "password");
    expect(now(o.store, o.entryId)?.content.fields.map((f) => f.id)).toContain("password");
  });

  it("keeps a file someone attached while the editor was open", async () => {
    const o = await office();
    const opened = now(o.store, o.entryId)?.content;
    if (!opened) throw new Error("no entry");
    const typed = { ...inputOf(opened), title: "Router Lager neu" };
    await o.store.addFile(o.buero, o.entryId, await upload(o, "Vertrag.pdf"));
    const saved = contentOf(typed, now(o.store, o.entryId)?.content);
    expect((await o.store.saveNow(o.buero, saved, o.entryId)).ok).toBe(true);
    expect(filesNow(o.store, o.entryId)).toEqual(["Vertrag.pdf"]);
    expect(inputOf(saved).fields.some(isAttachment)).toBe(false);
  });

  it("hands an entry over without its files, which nobody there could open", async () => {
    const o = await office();
    await o.store.addFile(o.buero, o.entryId, await upload(o, "Vertrag.pdf"));
    flush();
    const writes = handoverWrites(o.store.entries(), o.buero);
    const done = await o.store.saveImport(o.books, writes);
    if (!done.ok) throw new Error(done.error);
    expect(done.value.unsaved).toBe(0);
    expect(filesNow(o.store, done.value.saved[0] ?? "")).toEqual([]);
    expect(filesNow(o.store, o.entryId)).toEqual(["Vertrag.pdf"]);
  });
});
