import { randomBytes as nodeBytes } from "node:crypto";
import type { ImportedFiles, ImportResult } from "@kennwort/core";
import { describe, expect, it, vi } from "vitest";
import { parseBitwardenZip } from "../../../../packages/core/src/import/bitwarden-zip.ts";
import { buildZip, type ZipSpec } from "../../../../packages/core/src/import/test/zip.ts";
import { importFrom, inBooks, inThread } from "../export/export-files.test-kit.ts";
import { filesIn } from "../files/attached-move.test-kit.ts";
import type { SealJob } from "../files/file-work.ts";
import { office } from "../files/files.test-kit.ts";
import type { FileWork } from "../files/in-worker.ts";
import { fromPlain } from "./file-source.ts";
import { filesToImport } from "./import-files.ts";
import { onDisk } from "./open-export.ts";

// #195: files of another manager's export, in plain text there and sealed before they leave the device
const zipOf = (items: string[], files: ZipSpec[]) =>
  buildZip([
    {
      name: "data.json",
      data: JSON.stringify({ items: items.map((name) => ({ type: 1, name })) }),
    },
    ...files.map((file) => ({ ...file, name: `attachments/${file.name}` })),
  ]);
const opened = (result: ImportResult) => {
  if (!result.ok || !result.files) throw new Error("no files");
  return { entries: result.value, files: result.files };
};
const read = async (items: string[], files: ZipSpec[]) =>
  opened(await parseBitwardenZip(zipOf(items, files).bytes));
/** What came of each entry: its title and its files with their text */
const arrived = async (o: Awaited<ReturnType<typeof office>>) =>
  Promise.all((await inBooks(o)).map(async (e) => [e.content.title, await filesIn(o, e)]));

describe("files of another manager's export", () => {
  it("arrive with their entry, sealed for it; nothing of them reaches the server in plain", async () => {
    const o = await office();
    const { entries, files } = await read(
      ["Router", "WLAN"],
      [
        { name: "Router/Vertrag.txt", data: "Geheimer Vertrag" },
        { name: "Router/leer.txt", data: "" },
      ],
    );
    const source = fromPlain(files);
    const contents = entries.map(({ content }) => content);
    expect(filesToImport(contents, source)).toEqual({ count: 2, size: 16, absent: 0 });
    const sent: string[] = [];
    const fetch = (async (input: string, init: RequestInit = {}) => {
      if (init.body) sent.push(Buffer.from(init.body as Uint8Array).toString("latin1"));
      return o.fetch(input, init);
    }) as typeof globalThis.fetch;
    expect(await importFrom(o, entries, source, { fetch })).toEqual({
      imported: 2,
      unsaved: 0,
      missing: [],
    });
    expect(Object.fromEntries(await arrived(o))).toEqual({
      WLAN: [],
      Router: [
        ["Vertrag.txt", "Geheimer Vertrag"],
        ["leer.txt", ""],
      ],
    });
    expect(sent.length).toBeGreaterThan(0);
    for (const secret of ["Geheimer", "Vertrag.txt", "Router"])
      expect(sent.join()).not.toContain(secret);
    expect([...o.state.open]).toEqual([]);
  }, 30_000);

  it("holds one of them at a time, and overwrites it before the next", async () => {
    const o = await office();
    const { entries, files } = await read(
      ["Router"],
      [
        { name: "Router/a", data: "eins" },
        { name: "Router/b", data: "zwei" },
      ],
    );
    const given: Uint8Array[] = [];
    const zeroed = () => given.every((bytes) => bytes.every((byte) => byte === 0));
    const watched: ImportedFiles = {
      ...files,
      read: async (field) => {
        expect(zeroed()).toBe(true);
        const bytes = await files.read(field);
        if (bytes) given.push(bytes);
        return bytes;
      },
    };
    const work = (async (job: SealJob, signal: AbortSignal) => {
      expect(zeroed()).toBe(true);
      return inThread(job, signal);
    }) as FileWork;
    await importFrom(o, entries, fromPlain(watched), { work });
    expect(given).toHaveLength(2);
    expect(zeroed()).toBe(true);
    expect(await arrived(o)).toEqual([
      [
        "Router",
        [
          ["a", "eins"],
          ["b", "zwei"],
        ],
      ],
    ]);
  }, 30_000);

  it("are named with the reason when they stay out, and their entries arrive all the same", async () => {
    const o = await office();
    const built = zipOf(
      ["Router", "Film"],
      [
        { name: "Router/gut.txt", data: "gut" },
        { name: "Router/kaputt.bin", data: nodeBytes(500), method: "stored" },
        { name: "Router/geheim.txt", data: "x", flags: 1 },
        { name: "Film/groß.mov", data: new Uint8Array(25 * 1024 * 1024 + 1), method: "stored" },
      ],
    );
    const damagedAt = (built.local[2] ?? 0) + 300;
    built.bytes[damagedAt] = (built.bytes[damagedAt] as number) ^ 1;
    const { entries, files } = opened(await parseBitwardenZip(built.bytes));
    const source = fromPlain(files);
    const contents = entries.map(({ content }) => content);
    expect(filesToImport(contents, source)).toMatchObject({ count: 3, absent: 1 });
    expect(await importFrom(o, entries, source)).toEqual({
      imported: 2,
      unsaved: 0,
      missing: [
        { entry: "Film", name: "groß.mov", why: "too-large" },
        { entry: "Router", name: "kaputt.bin", why: "broken" },
        { entry: "Router", name: "geheim.txt", why: "broken" },
      ],
    });
    expect(Object.fromEntries(await arrived(o))).toEqual({
      Router: [["gut.txt", "gut"]],
      Film: [],
    });
  }, 60_000);

  it("says so when the export is gone from the disk meanwhile", async () => {
    const o = await office();
    const { entries, files } = await read(["Router"], [{ name: "Router/a", data: "eins" }]);
    const gone = { ...files, read: async () => Promise.reject(new Error("NotReadableError")) };
    expect(await importFrom(o, entries, fromPlain(gone))).toMatchObject({
      imported: 1,
      missing: [{ entry: "Router", name: "a", why: "unreadable" }],
    });
  }, 30_000);

  it("breaks off when no worker starts, and leaves no entry behind", async () => {
    const o = await office();
    const { entries, files } = await read(["Router"], [{ name: "Router/a", data: "eins" }]);
    const work = (async () => ({ ok: false, error: "no-worker" })) as unknown as FileWork;
    expect(await importFrom(o, entries, fromPlain(files), { work })).toMatchObject({
      imported: 0,
      error: "unreachable",
    });
    expect(await inBooks(o)).toEqual([]);
  }, 30_000);
});

describe("an export on the disk", () => {
  it("is read in the pieces asked for", async () => {
    const file = new Blob(["Kennwort"]);
    const whole = vi.spyOn(file, "arrayBuffer");
    const source = onDisk(file);
    expect(source.size).toBe(8);
    expect(new TextDecoder().decode(await source.read(4, 8))).toBe("wort");
    expect(whole).not.toHaveBeenCalled();
  });
});
