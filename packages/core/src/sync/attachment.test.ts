import { type AttachmentSecret, openAttachment } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { flatEntry } from "../export/flat.ts";
import { encodeLinkContent, linkContentOfEntry } from "../links/content.ts";
import { idKey } from "../membership/verify-log.ts";
import { attachFile, isAttachment, MAX_ATTACHMENT_SIZE, readAttachment } from "./attachment.ts";
import { encodeBytes } from "./bytes.ts";
import { markForChange } from "./change-marks.ts";
import { EntryContent, type Field, mergeContent } from "./content.ts";
import { edit, emptyDevice, sync } from "./device.ts";
import { memoryServer } from "./memory-server.ts";
import { leaving, moveIn } from "./move.ts";
import { sealRecord } from "./record.ts";
import { anna, bank, contextFor, id, jonas, vaultId, vaultKey } from "./test/fixtures.ts";

const place = { vaultId, entryId: id(0xe1) };
const pdf = {
  name: "Recovery-Codes.pdf",
  type: "application/pdf",
  bytes: new TextEncoder().encode("%PDF 4711-0815"),
};
const attach = (file = pdf, at = place) => {
  const attached = attachFile(file, at);
  if (!attached.ok) throw new Error(attached.error);
  return attached.value;
};
const withFile = (content: EntryContent, field: Field): EntryContent => ({
  ...content,
  fields: [...content.fields, field],
});
const attachmentsOf = (content: EntryContent) =>
  content.fields.flatMap((field) => {
    const read = readAttachment(field);
    return read?.ok ? [read.value] : [];
  });
const NOW = 1_800_000_300;

describe("attachFile and readAttachment (F-16)", () => {
  it("puts everything about the file into a secret field, from which its chunks open", () => {
    const { field, id: attachmentId, chunks } = attach();
    expect(field).toMatchObject({
      id: `attachment:${encodeBytes(attachmentId)}`,
      name: "Recovery-Codes.pdf",
      kind: "secret",
    });
    const value = JSON.parse(field.value);
    expect(Object.keys(value)).toEqual(["version", "id", "key", "digest", "type", "size"]);
    expect(value).toMatchObject({ version: 1, type: "application/pdf", size: 14 });

    const read = readAttachment(field);
    expect(read).toEqual({
      ok: true,
      value: {
        id: attachmentId,
        key: expect.any(Uint8Array),
        digest: expect.any(Uint8Array),
        name: "Recovery-Codes.pdf",
        type: "application/pdf",
        size: 14,
      },
    });
    const secret = (read as { value: AttachmentSecret }).value;
    expect(openAttachment(secret, place, chunks)).toEqual({ ok: true, value: pdf.bytes });
  });

  it("takes a file up to the limit, 25 MiB unless told otherwise", () => {
    expect(MAX_ATTACHMENT_SIZE).toBe(26_214_400);
    const large = { ...pdf, bytes: new Uint8Array(MAX_ATTACHMENT_SIZE + 1) };
    expect(attachFile(large, place)).toEqual({ ok: false, error: "too-large" });
    expect(attachFile(pdf, place, 13)).toEqual({ ok: false, error: "too-large" });
    expect(attachFile(pdf, place, 14).ok).toBe(true);
  });

  it("is no attachment for any other field", () => {
    for (const field of bank.fields) expect(readAttachment(field)).toBeUndefined();
    const { field } = attach();
    expect(readAttachment({ ...field, id: `my-${field.id}` })).toBeUndefined();
  });

  it("refuses another format version, whatever else the value says", () => {
    const { field } = attach();
    const value = JSON.parse(field.value);
    for (const version of [0, 2])
      for (const changed of [{ ...value, version }, { version }])
        expect(readAttachment({ ...field, value: JSON.stringify(changed) })).toEqual({
          ok: false,
          error: "unknown-version",
        });
  });

  it("refuses a value that is damaged", () => {
    const { field } = attach();
    const value = JSON.parse(field.value);
    const { type: _, ...untyped } = value;
    for (const changed of [
      null,
      [],
      {},
      untyped,
      { ...value, version: "1" },
      { ...value, id: value.key },
      { ...value, key: value.id },
      { ...value, digest: value.id },
      { ...value, size: -1 },
      { ...value, size: 1.5 },
      { ...value, size: "14" },
      // Whole numbers only as far as a number holds them exactly
      { ...value, size: 2 ** 60 },
    ])
      expect(readAttachment({ ...field, value: JSON.stringify(changed) })).toEqual({
        ok: false,
        error: "malformed",
      });
    expect(readAttachment({ ...field, value: "{" })).toEqual({ ok: false, error: "not-json" });
  });

  it("reads a huge size without taking memory for it; the chunks then refuse it", () => {
    const { field, chunks } = attach();
    const size = 2 ** 50;
    const value = JSON.stringify({ ...JSON.parse(field.value), size });
    const read = readAttachment({ ...field, value });
    expect(read).toMatchObject({ ok: true, value: { size } });
    const secret = (read as { value: AttachmentSecret }).value;
    expect(openAttachment(secret, place, chunks)).toEqual({ ok: false, error: "wrong-size" });
  });
});

/**
 * EntryContent and everything that writes entries is as clients from before #195 have it: what
 * passes through it here passes through an old client.
 */
describe("a client from before attachments (P-29)", () => {
  it("would drop a key of the content it does not know, and refuse a kind of field it does not know", () => {
    const { field } = attach();
    const beside = EntryContent.parse({ ...bank, attachments: [field] });
    expect(beside).toEqual(bank);
    const kind = { ...field, kind: "attachment" };
    expect(EntryContent.safeParse({ ...bank, fields: [kind] }).success).toBe(false);
  });

  it("keeps the field through a change of its own, over the server and back", async () => {
    const { field, chunks } = attach();
    const server = memoryServer();
    await sync(
      edit(emptyDevice(), place.entryId, withFile(bank, field)),
      server,
      contextFor(jonas),
    );
    const old = (await sync(emptyDevice(), server, contextFor(anna))).device;
    const known = old.known.get(idKey(place.entryId))?.content as EntryContent;
    await sync(edit(old, place.entryId, { ...known, title: "Neu" }), server, contextFor(anna));

    const { device } = await sync(emptyDevice(), server, contextFor(jonas));
    const content = device.known.get(idKey(place.entryId))?.content as EntryContent;
    expect(content.title).toBe("Neu");
    const [attachment] = attachmentsOf(content);
    expect(openAttachment(attachment as AttachmentSecret, place, chunks)).toEqual({
      ok: true,
      value: pdf.bytes,
    });
  });

  it("moves the reference to another vault, but the file stays bound to where it was sealed", async () => {
    const { field, chunks } = attach();
    const server = memoryServer();
    const start = edit(emptyDevice(), place.entryId, withFile(bank, field));
    const { device } = await sync(start, server, contextFor(jonas));
    const content = leaving(device, place.entryId, []) as EntryContent;
    const target = { vaultId: id(0xb1), entryId: id(0xe9) };
    const arrived = moveIn(emptyDevice(), target.entryId, content).queue[0]?.content;
    const [attachment] = attachmentsOf(arrived as EntryContent);
    expect(openAttachment(attachment as AttachmentSecret, target, chunks)).toEqual({
      ok: false,
      error: "not-authentic",
    });
    expect(openAttachment(attachment as AttachmentSecret, place, chunks).ok).toBe(true);
  });
});

describe("where an entry's fields leave the vault (P-29)", () => {
  const link = (content: EntryContent) =>
    linkContentOfEntry({
      ...content,
      fields: content.fields.map((f) => ({ ...f, label: f.name })),
    });

  it("tells an attachment by its field's ID, also a broken one", () => {
    const { field } = attach();
    expect(isAttachment(field)).toBe(true);
    expect(isAttachment({ id: "attachment:x" })).toBe(true);
    for (const { id } of [...bank.fields, { id: `my-${field.id}` }])
      expect(isAttachment({ id })).toBe(false);
  });

  it("carries none of it in a one-time link, nor stumbles over a long file name", () => {
    const { field } = attach({ ...pdf, name: `${"a".repeat(230)}.pdf` });
    expect(link(withFile(bank, field))).toEqual(link(bank));
    expect(() => encodeLinkContent(link(withFile(bank, field)))).not.toThrow();
  });

  it("carries none of it into the columns and extra fields of CSV and KDBX", () => {
    const { field } = attach();
    expect(flatEntry(withFile(bank, field))).toEqual(flatEntry(bank));
  });
});

describe("attachments in an entry's life", () => {
  it("keeps both files when two devices attach one each (P-21)", () => {
    const first = attach().field;
    const second = attach({ ...pdf, name: "Lizenz.p12" }).field;
    const merged = mergeContent(bank, withFile(bank, first), withFile(bank, second), NOW);
    expect(attachmentsOf(merged).map((a) => a.name)).toEqual(["Lizenz.p12", "Recovery-Codes.pdf"]);
  });

  it("drops a file one device removed while the other changed something else", () => {
    const first = attach().field;
    const base = withFile(bank, first);
    const merged = mergeContent(base, { ...base, title: "Neu" }, bank, NOW);
    expect(attachmentsOf(merged)).toEqual([]);
    expect(merged.title).toBe("Neu");
  });

  it("names the same file twice after two renames, by the ID in the value", () => {
    const first = attach().field;
    const base = withFile(bank, first);
    const mine = withFile(bank, { ...first, name: "Codes-A.pdf" });
    const theirs = withFile(bank, { ...first, name: "Codes-B.pdf" });
    const both = attachmentsOf(mergeContent(base, mine, theirs, NOW));
    expect(both.map((a) => a.name)).toEqual(["Codes-B.pdf", "Codes-A.pdf"]);
    expect(both[0]?.id).toEqual(both[1]?.id);
  });

  it("marks the file to change when someone leaves who could read it (P-11)", () => {
    const first = attach().field;
    const marked = markForChange(withFile(bank, first), "max", NOW);
    expect(marked.toChange).toEqual([{ account: "max", at: NOW, fields: ["password", first.id] }]);
  });

  it("shows the server neither name, type, key nor content", () => {
    const { field, chunks } = attach();
    const author = { id: jonas.id, edSecretKey: jonas.ed.secretKey };
    const ring = { vaultId, epoch: 0, vaultKey };
    const record = sealRecord(author, ring, place.entryId, 1, withFile(bank, field), id(0));
    const seen = Buffer.concat([record.content, record.entryKey, ...chunks]);
    const read = readAttachment(field) as { value: AttachmentSecret };
    for (const secret of [
      pdf.name,
      pdf.type,
      pdf.bytes,
      read.value.key,
      encodeBytes(read.value.key),
    ])
      expect(seen.includes(secret)).toBe(false);
  });
});
