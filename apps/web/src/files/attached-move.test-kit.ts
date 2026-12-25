// Moving an entry with files in the web tests (#195): real files, and what is in the vaults after
import type { FileCarrier } from "@kennwort/client/entries/move-files.ts";
import {
  attachFile,
  downloadAttachment,
  type EntryContent,
  isAttachment,
  readAttachment,
  uploadAttachment,
} from "@kennwort/core";
import { openAttachment } from "@kennwort/crypto";
import { flush } from "solid-js";
import { expect } from "vitest";
import { carryFiles } from "./carry.ts";
import { work } from "./file-work.ts";
import { type Office, office } from "./files.test-kit.ts";
import type { FileWork } from "./in-worker.ts";

export const id = (text: string) => new Uint8Array(Buffer.from(text, "base64url"));
const connectionOf = (o: Office) => ({ fetch: o.fetch, baseUrl: "", token: "t" });
export const attach = async (o: Office, name: string, vault = o.buero, entry = o.entryId) => {
  const place = { vaultId: id(vault), entryId: id(entry) };
  const file = attachFile({ name, type: "text/plain", bytes: Buffer.from(`in ${name}`) }, place);
  if (!file.ok) throw new Error(file.error);
  await uploadAttachment(connectionOf(o), place, file.value);
  const saved = await o.store.addFile(vault, entry, file.value.field);
  if (!saved.ok) throw new Error(saved.error);
  return file.value.field;
};
export const carrier = (o: Office, more: Partial<FileCarrier> = {}): FileCarrier => ({
  ...carryFiles({ connection: () => connectionOf(o), work: work as FileWork }),
  signal: new AbortController().signal,
  ...more,
});
export const move = async (o: Office, files?: FileCarrier, ids = [o.entryId]) => {
  const moved = await o.store.moveEntries(o.buero, ids, o.books, files);
  if (!moved.ok) throw new Error(moved.error);
  flush();
  return moved.value;
};
export type Found = { vault: string; id: string; content: EntryContent };
/** What someone who opens the app anew finds, in the lists and in the trash */
export const found = async (o: Office) => {
  const store = await o.open();
  flush();
  const show = (all: { vaultIdText: string; idText: string; content: EntryContent }[]) =>
    all.map((e) => ({ vault: e.vaultIdText, id: e.idText, content: e.content }));
  return { entries: show(store.entries()), trashed: show(store.trashed()) };
};
/** Name and content of every file of an entry, opened as its reader would */
export const filesIn = async (
  o: Office,
  entry: { vault: string; id: string; content: EntryContent },
) => {
  const place = { vaultId: id(entry.vault), entryId: id(entry.id) };
  const texts = entry.content.fields.filter(isAttachment).map(async (field) => {
    const read = readAttachment(field);
    if (!read?.ok) return [field.name, "unreadable"];
    const chunks = await downloadAttachment(connectionOf(o), place, read.value);
    const opened = openAttachment(read.value, place, chunks ?? []);
    return [field.name, opened.ok ? new TextDecoder().decode(opened.value) : opened.error];
  });
  return Promise.all(texts);
};
export const manyFiles = async (count = 12) => {
  const o = await office();
  const names = Array.from({ length: count }, (_, n) => `Foto ${n + 1}.txt`);
  for (const name of names) await attach(o, name);
  return { o, names };
};
/** Every file opens with what was in it, and the password is there */
export const expectWhole = async (o: Office, entry: Found, names: string[], at = "") => {
  expect(await filesIn(o, entry), at).toEqual(names.map((n) => [n, `in ${n}`]));
  const password = entry.content.fields.find((field) => field.id === "password");
  expect(password?.value, at).toBe("Kupfer-17!");
};
/** The entry is where it was with its files, and nothing of it anywhere else */
export const expectStayed = async (o: Office, names: string[]) => {
  const { entries, trashed } = await found(o);
  expect(entries.map((e) => [e.vault, e.id])).toEqual([[o.buero, o.entryId]]);
  expect(trashed).toEqual([]);
  const [entry] = entries;
  if (entry) expect(await filesIn(o, entry)).toEqual(names.map((n) => [n, `in ${n}`]));
  expect([...o.state.open]).toEqual([]);
};
