import {
  type AttachmentPlace,
  attachmentLength,
  openAttachment,
  sealAttachment,
} from "@kennwort/crypto";
import {
  type ArchiveKey,
  archiveKeyWith,
  archivePlace,
  sealArchiveIndex,
} from "@kennwort/crypto/export-archive";
import vector from "@kennwort/crypto/vectors/export-archive-v1.json" with { type: "json" };
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ByteSource } from "../import/source.ts";
import { attachFile, readAttachment } from "../sync/attachment.ts";
import { encodeBytes } from "../sync/bytes.ts";
import type { EntryContent, Field } from "../sync/content.ts";
import {
  ARCHIVE_LIMITS,
  type Archive,
  fitsArchive,
  missingFile,
  openArchive,
  writeArchiveIndex,
} from "./archive.ts";
import type { ExportPayload } from "./payload.ts";
import { TECHNIK } from "./test/weber.ts";

// F-18: the export with files (#195), and what someone may do to the file on its way
const MIB = 1024 * 1024;
const cheap = { m: 8, t: 1, p: 1 };
const salt = new Uint8Array(16).fill(7);
const key: ArchiveKey = await archiveKeyWith(cheap, "Kessel", salt);
const joined = (parts: readonly Uint8Array[]) => new Uint8Array(Buffer.concat(parts));

/** A source that says what was read of it */
const sourceOf = (file: Uint8Array) => {
  const reads: [number, number][] = [];
  const source: ByteSource = {
    size: file.length,
    read: async (start, end) => {
      reads.push([start, end]);
      return file.slice(start, end);
    },
  };
  return { source, reads };
};
const openFile = (file: Uint8Array, passphrase = "Kessel") =>
  openArchive(sourceOf(file).source, passphrase, cheap);

const sealed = (name: string, bytes: Uint8Array, place: AttachmentPlace = archivePlace(salt)) => {
  const made = attachFile({ name, type: "text/plain", bytes }, place);
  if (!made.ok) throw new Error(made.error);
  return { ...made.value, bytes };
};
const router = (fields: Field[]): EntryContent => ({
  type: "login",
  title: "Router Lager", // i18n-ignore: sample data
  fields: [{ id: "username", name: "Benutzername", value: "admin", kind: "text" }, ...fields],
  tags: [],
  favorite: false,
  history: [],
});
const payloadOf = (...entries: EntryContent[]): ExportPayload => ({
  version: 1,
  exportedAt: 5,
  vaults: [{ name: "Büro", entries }, TECHNIK],
});

const large = sealed("Plan.pdf", new Uint8Array(MIB + 5).fill(3));
const small = sealed("Portliste.txt", new TextEncoder().encode("Port 1"));
const empty = sealed("leer.txt", new Uint8Array());
const payload = payloadOf(router([large.field, small.field]), router([empty.field]));
const start = writeArchiveIndex(key, payload, [large.id, small.id, empty.id]);
const file = joined([start, ...large.chunks, ...small.chunks, ...empty.chunks]);

/** The files of an opened export as the import opens them: with all that F-16 checks */
const contents = async (archive: Archive) =>
  Promise.all(
    archive.entries
      .flatMap(({ content }) => content.fields.filter((f) => f.id.startsWith("attachment:")))
      .map(async (field) => {
        const read = readAttachment(field);
        const chunks = await archive.chunks(field);
        if (!read?.ok || !chunks) return undefined;
        const opened = openAttachment(read.value, archive.place, chunks);
        return opened.ok ? opened.value : opened.error;
      }),
  );

describe("export with files", () => {
  it("brings back every entry and every file, each vault's name as the folder", async () => {
    const opened = await openFile(file);
    if (!opened.ok) throw new Error(opened.error);
    expect(opened.value.entries.slice(0, 2)).toEqual([
      { content: payload.vaults[0]?.entries[0], folders: ["Büro"] },
      { content: payload.vaults[0]?.entries[1], folders: ["Büro"] },
    ]);
    expect(opened.value.entries).toHaveLength(2 + TECHNIK.entries.length);
    expect(await contents(opened.value)).toEqual([large.bytes, small.bytes, empty.bytes]);
  });

  it("reads the vector made without this code", async () => {
    const bytes = new Uint8Array(Buffer.from(vector.file, "hex"));
    const opened = await openArchive(sourceOf(bytes).source, vector.passphrase);
    if (!opened.ok) throw new Error(opened.error);
    expect(opened.value.entries.map(({ content }) => content.title)).toEqual(["Router Lager"]);
    expect(await contents(opened.value)).toEqual(
      vector.files.map((one) => new Uint8Array(Buffer.from(one.plaintext, "hex"))),
    );
  }, 30_000);

  it("reads head and index first, and of the files only the chunks asked for", async () => {
    const { source, reads } = sourceOf(file);
    const opened = await openArchive(source, "Kessel", cheap);
    if (!opened.ok) throw new Error(opened.error);
    expect(reads).toEqual([
      [0, 37],
      [37, start.length],
    ]);
    reads.length = 0;
    expect(await opened.value.chunks(large.field)).toEqual(large.chunks);
    const second = start.length + MIB + 41;
    expect(reads).toEqual([
      [start.length, second],
      [second, second + attachmentLength(MIB + 5) - MIB + 41],
    ]);
  });

  it("names a file that could not be loaded, without anything that opens it", async () => {
    const gone = missingFile(large.field);
    expect(gone).toEqual({ ...large.field, value: "{}" });
    const index = writeArchiveIndex(key, payloadOf(router([gone, small.field])), [small.id]);
    const opened = await openFile(joined([index, ...small.chunks]));
    if (!opened.ok) throw new Error(opened.error);
    expect(opened.value.entries[0]?.content.fields[1]).toEqual(gone);
    expect(opened.value.chunks(gone)).toBeUndefined();
    expect(opened.value.chunks(large.field)).toBeUndefined();
    expect(opened.value.chunks({ ...small.field, id: "note" })).toBeUndefined();
    expect(await opened.value.chunks(small.field)).toEqual(small.chunks);
    const { has } = opened.value;
    expect([has(gone), has(large.field), has(small.field)]).toEqual([false, false, true]);
  });

  it("writes no index it could not read again", () => {
    const withNote = (length: number) => {
      const note = { id: "note", name: "", value: "x".repeat(length), kind: "note" } as const;
      return writeArchiveIndex(key, payloadOf(router([note])), []);
    };
    // The index as it lies in the file, sealed: 64 MiB and not a byte more
    const room = 64 * MIB - (withNote(0).length - 37);
    expect(withNote(room)).toHaveLength(37 + 64 * MIB);
    expect(() => withNote(room + 1)).toThrow("export index too large");
  }, 30_000);
});

describe("limits", () => {
  it("takes as many files and bytes as a company stores, counted padded", () => {
    expect(ARCHIVE_LIMITS).toEqual({ bytes: 1024 * MIB, files: 10_000 });
    expect(Object.isFrozen(ARCHIVE_LIMITS)).toBe(true);
    const full = Array.from({ length: 1024 }, () => MIB);
    expect(fitsArchive(full)).toBe(true);
    expect(fitsArchive([...full, 0])).toBe(false);
    // One byte more is padded to more than a MiB
    expect(fitsArchive([...full.slice(1), MIB + 1])).toBe(false);
    expect(fitsArchive(Array.from({ length: 10_000 }, () => 1))).toBe(true);
    expect(fitsArchive(Array.from({ length: 10_001 }, () => 1))).toBe(false);
  });
});

describe("what someone did to the file", () => {
  const damaged = { ok: false, error: "damaged" };

  it("refuses a file that was cut anywhere, before any file in it is read", async () => {
    const cuts = [
      36,
      37,
      start.length - 1,
      start.length,
      start.length + MIB + 41,
      file.length - empty.chunks.reduce((sum, chunk) => sum + chunk.length, 0),
      file.length - 1,
    ];
    for (const cut of cuts) expect(await openFile(file.slice(0, cut))).toEqual(damaged);
  });

  it("refuses a byte or a whole chunk added at the end", async () => {
    expect(await openFile(joined([file, Uint8Array.of(0)]))).toEqual(damaged);
    expect(await openFile(joined([file, ...small.chunks]))).toEqual(damaged);
  });

  it("opens no file whose chunks were swapped with another's, reordered or changed", async () => {
    const swapped = joined([start, ...large.chunks, ...empty.chunks, ...small.chunks]);
    const opened = await openFile(swapped);
    if (!opened.ok) throw new Error(opened.error);
    expect(await contents(opened.value)).toEqual([large.bytes, "wrong-digest", "wrong-digest"]);

    const twoMib = sealed("Foto.jpg", new Uint8Array(2 * MIB).fill(1));
    const index = writeArchiveIndex(key, payloadOf(router([twoMib.field])), [twoMib.id]);
    const reordered = await openFile(joined([index, ...twoMib.chunks.toReversed()]));
    if (!reordered.ok) throw new Error(reordered.error);
    expect(await contents(reordered.value)).toEqual(["wrong-digest"]);

    const changed = file.slice();
    changed[start.length + 99] = (changed[start.length + 99] as number) ^ 1;
    const flipped = await openFile(changed);
    if (!flipped.ok) throw new Error(flipped.error);
    expect(await contents(flipped.value)).toEqual(["wrong-digest", small.bytes, empty.bytes]);
  });

  it("takes neither index nor files of another export under the same passphrase", async () => {
    const otherSalt = new Uint8Array(16).fill(8);
    const other = await archiveKeyWith(cheap, "Kessel", otherSalt);
    const index = writeArchiveIndex(other, payload, [large.id, small.id, empty.id]);
    // This head with the other's index
    const mixed = joined([file.slice(0, 37), index.slice(37), file.slice(start.length)]);
    expect(await openFile(mixed)).toEqual({ ok: false, error: "wrong-key" });
    // An index that names chunks sealed for another export: the place does not fit
    const opened = await openFile(joined([index, file.slice(start.length)]));
    if (!opened.ok) throw new Error(opened.error);
    expect(await contents(opened.value)).toEqual(Array(3).fill("not-authentic"));
  });

  it("refuses a wrong passphrase, another version and another format", async () => {
    expect(await openFile(file, "Kesse1")).toEqual({ ok: false, error: "wrong-key" });
    const newer = file.slice();
    newer[16] = 2;
    expect(await openFile(newer)).toEqual({ ok: false, error: "unsupported" });
    for (const other of ["", "{}", "PK\u0003\u0004"])
      expect(await openFile(new TextEncoder().encode(other))).toEqual({
        ok: false,
        error: "wrong-format",
      });
  });

  it("takes no memory for an index longer than any, or than the file", async () => {
    const lying = file.slice();
    const claim = (length: number) => {
      new DataView(lying.buffer).setUint32(33, length);
      return sourceOf(lying);
    };
    const huge = claim(64 * MIB + 1);
    expect(await openArchive(huge.source, "Kessel", cheap)).toEqual({
      ok: false,
      error: "too-large",
    });
    const largest = claim(64 * MIB);
    expect(await openArchive(largest.source, "Kessel", cheap)).toEqual(damaged);
    const beyond = claim(file.length - 36);
    expect(await openArchive(beyond.source, "Kessel", cheap)).toEqual(damaged);
    for (const { reads } of [huge, largest, beyond]) expect(reads).toEqual([[0, 37]]);
  });
});

// Whoever has a passphrase can write an export: an authentic index is still no reason to trust it
describe("an index written by someone who means harm", () => {
  const open = async (entries: EntryContent[], order: Uint8Array[], chunks: Uint8Array[] = []) =>
    openFile(joined([writeArchiveIndex(key, payloadOf(...entries), order), ...chunks]));
  const sized = (field: Field, size: number): Field => ({
    ...field,
    value: JSON.stringify({ ...JSON.parse(field.value), size }),
  });
  const damaged = { ok: false, error: "damaged" };

  it("may not name one file twice, in the order, in an entry or in two", async () => {
    const { field, id, chunks } = small;
    const twice = [...chunks, ...chunks];
    expect(await open([router([field])], [id, id], twice)).toEqual(damaged);
    expect(await open([router([field, { ...field, id: "attachment:x" }])], [id], chunks)).toEqual(
      damaged,
    );
    expect(await open([router([field]), router([field])], [id], chunks)).toEqual(damaged);
  });

  it("may not hold a file no entry names", async () => {
    expect(await open([router([])], [small.id], small.chunks)).toEqual(damaged);
    expect(await open([router([small.field])], [], small.chunks)).toEqual(damaged);
  });

  it("may not name a file it does not hold: the export writes such a field without a reference", async () => {
    expect(await open([router([small.field])], [])).toEqual(damaged);
    expect(await open([router([small.field, large.field])], [small.id], small.chunks)).toEqual(
      damaged,
    );
  });

  it("may not name a file larger than the app attaches, nor more than an export takes", async () => {
    const tooLarge = { ok: false, error: "too-large" };
    expect(await open([router([sized(small.field, 25 * MIB + 1)])], [small.id])).toEqual(tooLarge);
    expect(await open([router([sized(small.field, 25 * MIB)])], [small.id])).toEqual(damaged);
    const many = Array.from({ length: 41 }, () =>
      sealAttachment(new Uint8Array(1), archivePlace(salt)),
    );
    const fields = many.map(({ secret }) => ({
      ...small.field,
      value: JSON.stringify({
        ...JSON.parse(small.field.value),
        id: encodeBytes(secret.id),
        size: 25 * MIB,
      }),
    }));
    expect(
      await open(
        [router(fields)],
        many.map(({ secret }) => secret.id),
      ),
    ).toEqual(tooLarge);
  });

  it("is refused when it is no index at all", async () => {
    for (const content of ["", "[]", '{"version":1,"exportedAt":0,"vaults":[]}']) {
      const bytes = sealArchiveIndex(key, new TextEncoder().encode(content));
      expect(await openFile(bytes)).toEqual({ ok: false, error: "wrong-format" });
    }
  });
});

describe("the reader under fuzzing", () => {
  it("answers random bytes and an export with any byte of its start changed", async () => {
    const magic = new TextEncoder().encode("kennwort-archive\u0001");
    await fc.assert(
      fc.asyncProperty(fc.uint8Array({ maxLength: 200 }), async (bytes) => {
        expect((await openFile(bytes)).ok).toBe(false);
        expect((await openFile(joined([magic, bytes]))).ok).toBe(false);
      }),
      { numRuns: 150 },
    );
    await fc.assert(
      fc.asyncProperty(
        fc.nat({ max: start.length - 1 }),
        fc.integer({ min: 1, max: 255 }),
        async (at, flip) => {
          const changed = file.slice();
          changed[at] = (changed[at] as number) ^ flip;
          expect((await openFile(changed)).ok).toBe(false);
        },
      ),
      { numRuns: 60 },
    );
  });
});
