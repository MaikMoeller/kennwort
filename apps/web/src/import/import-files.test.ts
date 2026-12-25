import { attachmentField, isAttachment, readAttachment } from "@kennwort/core";
import { writeArchiveIndex } from "@kennwort/core/export-archive";
import { sealAttachment } from "@kennwort/crypto";
import { archiveKey, archivePlace } from "@kennwort/crypto/export-archive";
import { beforeAll, describe, expect, it } from "vitest";
import { exportOffice, importInto, inBooks, KEY } from "../export/export-files.test-kit.ts";
import { attach, expectWhole, filesIn, manyFiles } from "../files/attached-move.test-kit.ts";
import { type Office, office, router } from "../files/files.test-kit.ts";
import { endedInEntry } from "./import-files.ts";
import type { SaveBatch } from "./run.ts";

// #195 (F-18, P-29): files come back into a vault sealed anew, and an import that breaks off leaves
// neither an entry without files it should have nor uploads nobody names
const NAMES = ["Vertrag.txt", "Portliste.txt"];
const world = {} as { o: Office; file: Blob };
beforeAll(async () => {
  world.o = await office();
  for (const name of NAMES) await attach(world.o, name);
  world.file = (await exportOffice(world.o)).file as Blob;
}, 30_000);
/** A new installation, and the export of the old one */
const elsewhere = async () => ({ o: await office(), file: world.file });

/** A server that has no room for files, from this announcement on */
const full = (o: Office, limit: string, from = 0) => {
  const announced = { count: 0 };
  return (async (input: string, init: RequestInit = {}) => {
    if (init.method === "POST" && announced.count++ >= from)
      return Response.json({ error: "limit", limit }, { status: 409 });
    return o.fetch(input, init);
  }) as typeof fetch;
};

describe("bringing files back", () => {
  it("gives a new installation the entry with its files, under new IDs and keys", async () => {
    const { o, file } = await elsewhere();
    const seen: string[] = [];
    const outcome = await importInto(o, file, { onFile: (name) => seen.push(name) });
    expect(outcome).toEqual({ imported: 1, unsaved: 0, missing: [] });
    expect(seen).toEqual(NAMES);
    const [entry, ...more] = await inBooks(o);
    if (!entry) throw new Error("no entry");
    expect(more).toEqual([]);
    await expectWhole(o, entry, NAMES);
    expect([...o.state.open]).toEqual([]);
    // One version: at no time was the entry there without its files
    expect(await inBooks(o)).toHaveLength(1);
  }, 30_000);

  it("copies beside what is there in the same installation, and touches nothing of it", async () => {
    const { o, file } = world;
    await importInto(o, file);
    await importInto(o, file);
    const entries = await inBooks(o);
    expect(entries).toHaveLength(2);
    for (const entry of entries) await expectWhole(o, entry, NAMES);
    const ids = entries.flatMap(({ content }) =>
      content.fields.filter(isAttachment).map((field) => {
        const read = readAttachment(field);
        return read?.ok ? String([read.value.id, read.value.key]) : "";
      }),
    );
    expect(new Set(ids).size).toBe(4);
  }, 30_000);

  it("brings more files than may be on their way at once", async () => {
    const { o, names } = await manyFiles(12);
    const { file } = await exportOffice(o);
    expect(await importInto(o, file as Blob)).toEqual({ imported: 1, unsaved: 0, missing: [] });
    const [entry] = await inBooks(o);
    if (!entry) throw new Error("no entry");
    await expectWhole(o, entry, names);
  }, 60_000);
});

describe("files that cannot come along", () => {
  it("leaves out one that was changed on the disk, and says so; the entry arrives", async () => {
    const { o, file } = await elsewhere();
    const bytes = new Uint8Array(await file.arrayBuffer());
    bytes[bytes.length - 50] = (bytes.at(-50) as number) ^ 1;
    expect(await importInto(o, new Blob([bytes]))).toEqual({
      imported: 1,
      unsaved: 0,
      missing: [{ entry: "Router Lager", name: "Portliste.txt", why: "tampered" }],
    });
    const [entry] = await inBooks(o);
    if (!entry) throw new Error("no entry");
    await expectWhole(o, entry, ["Vertrag.txt"]);
  }, 30_000);

  it("imports the entry when the company's storage is full, and tries no more files", async () => {
    const { o, file } = await elsewhere();
    const fetch = full(o, "attachments", 1);
    const seen: string[] = [];
    const outcome = await importInto(o, file, { fetch, onFile: (name) => seen.push(name) });
    expect(outcome).toEqual({
      imported: 1,
      unsaved: 0,
      missing: [{ entry: "Router Lager", name: "Portliste.txt", why: "attachments" }],
    });
    const none = await importInto(o, file, { fetch: full(o, "attachments"), onFile: seen.push });
    expect(none.missing.map((one) => one.why)).toEqual(["attachments", "attachments"]);
    expect(await inBooks(o)).toHaveLength(2);
  }, 30_000);

  it("goes on after a file that is too large for this server alone", async () => {
    const { o, file } = await elsewhere();
    const refusing = { once: true };
    const fetch = (async (input: string, init: RequestInit = {}) => {
      if (init.method === "POST" && refusing.once) {
        refusing.once = false;
        return Response.json({ error: "limit", limit: "attachment-size" }, { status: 413 });
      }
      return o.fetch(input, init);
    }) as typeof globalThis.fetch;
    const { missing } = await importInto(o, file, { fetch });
    expect(missing).toEqual([
      { entry: "Router Lager", name: "Vertrag.txt", why: "attachment-size" },
    ]);
  }, 30_000);
});

describe("an import that breaks off", () => {
  it("leaves no entry and no upload when the person stops it, and works again after", async () => {
    const { o, file } = await elsewhere();
    const stop = new AbortController();
    const outcome = await importInto(o, file, {
      stop,
      onFile: (name) => name === "Portliste.txt" && stop.abort(),
    });
    expect(outcome).toEqual({ imported: 0, unsaved: 1, error: "stopped", missing: [] });
    expect(await inBooks(o)).toEqual([]);
    expect([...o.state.open]).toEqual([]);
    expect(await importInto(o, file)).toMatchObject({ imported: 1, missing: [] });
  }, 30_000);

  it("leaves no entry when the server goes away in the middle of the files", async () => {
    const { o, file } = await elsewhere();
    const outcome = await importInto(o, file, {
      onFile: (name) => {
        o.state.down = name === "Portliste.txt";
      },
    });
    o.state.down = false;
    expect(outcome).toEqual({ imported: 0, unsaved: 1, error: "unreachable", missing: [] });
    expect(await inBooks(o)).toEqual([]);
  }, 30_000);

  it("takes the uploads back when the entry is not written", async () => {
    const { o, file } = await elsewhere();
    const save: SaveBatch = async () => ({ ok: false, error: "rotation-due" });
    const outcome = await importInto(o, file, { save });
    expect(outcome).toEqual({ imported: 0, unsaved: 1, error: "rotation-due", missing: [] });
    expect([...o.state.open]).toEqual([]);
  }, 30_000);

  it("names the files an entry with many was still to get", async () => {
    const { o } = await manyFiles(12);
    const { file } = await exportOffice(o);
    const stop = new AbortController();
    const onFile = (name: string) => name === "Foto 12.txt" && stop.abort();
    const outcome = await importInto(o, file as Blob, { stop, onFile });
    expect(outcome).toEqual({
      imported: 1,
      unsaved: 0,
      error: "stopped",
      missing: [{ entry: "Router Lager", name: "Foto 12.txt", why: "stopped" }],
    });
    const [entry] = await inBooks(o);
    expect(entry && (await filesIn(o, entry))).toHaveLength(11);
    expect(endedInEntry(outcome)).toBe(true);
  }, 60_000);
});

// Whoever knows a passphrase can write an export: names and types in it are not to be trusted
describe("an export someone wrote who means harm", () => {
  it("gets no path, no hidden ending and no odd type into the vault", async () => {
    const key = await archiveKey(KEY);
    const bytes = new TextEncoder().encode("MZ");
    const { secret, chunks } = sealAttachment(bytes, archivePlace(key.salt));
    const name = "../../Autostart/Rechnung\u202Efdp.exe";
    const field = attachmentField({ name, type: "text/html\r\nx: <script>" }, secret);
    const entries = [{ ...router, fields: [...router.fields, field] }];
    const payload = { version: 1 as const, exportedAt: 0, vaults: [{ name: "", entries }] };
    const start = writeArchiveIndex(key, payload, [secret.id]);
    const o = await office();
    await importInto(o, new Blob([start, ...chunks] as BlobPart[]));
    const [entry] = await inBooks(o);
    const file = entry?.content.fields.find(isAttachment);
    expect(file?.name).toBe("Rechnungfdp.exe");
    const read = file && readAttachment(file);
    expect(read?.ok && read.value.type).toBe("");
  }, 30_000);
});
