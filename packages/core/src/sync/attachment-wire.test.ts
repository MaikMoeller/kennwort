// What client and server say to each other about an attached file (#195, F-16, P-29)
import { describe, expect, it } from "vitest";
import { MissingAttachmentsWire, UploadProgressWire } from "./attachment-answers.ts";
import {
  AttachmentAnnouncement,
  ChunkRefusedWire,
  chunkIndex,
  chunkLength,
  chunkTotal,
  PushedRecord,
} from "./attachment-wire.ts";
import { encodeBytes } from "./bytes.ts";
import { recordToWire } from "./record.ts";
import { recordOf } from "./test/attachment-kit.ts";
import { id, jonas } from "./test/fixtures.ts";
import { needsAllOf, refuses } from "./test/wire-cases.ts";

const MIB = 1024 * 1024;

describe("an announcement (P-29)", () => {
  const taken = (value: unknown) => AttachmentAnnouncement.safeParse(value).success;
  it("takes an ID of 16 bytes and a length files are padded to", () => {
    const announced = { id: encodeBytes(id(1)), length: 4096 };
    expect(AttachmentAnnouncement.parse(announced)).toEqual({ id: id(1), length: 4096 });
    expect(taken({ ...announced, length: MIB })).toBe(true);
    for (const length of [4097, 0, -4096, 4096.5, "4096", undefined, Number.NaN])
      expect([length, taken({ ...announced, length })]).toEqual([length, false]);
    expect(taken({ ...announced, id: encodeBytes(new Uint8Array(15)) })).toBe(false);
  });
});

describe("a pushed record (P-29)", () => {
  it("names files or says nothing of them, and an empty list is not nothing", () => {
    const record = recordOf(jonas, 1, []);
    const wire = recordToWire(record);
    expect(PushedRecord.parse(wire)).toEqual(record);
    expect(PushedRecord.parse({ ...wire, attachments: [] })).toEqual({
      ...record,
      attachments: [],
    });
    expect(PushedRecord.parse({ ...wire, attachments: [encodeBytes(id(1))] }).attachments).toEqual([
      id(1),
    ]);
    expect(PushedRecord.safeParse({ ...wire, attachments: ["short"] }).success).toBe(false);
  });
});

// What the server answers to an upload and to a version whose files it does not have (issue #169)
describe("the answers about files (P-29)", () => {
  it("say which chunk comes next", () => {
    expect(UploadProgressWire.parse({ next: 0 })).toEqual({ next: 0 });
    refuses(UploadProgressWire, { next: 0 }, { next: [-1, 0.5, "0", undefined] });
  });

  it("say why a chunk was not stored", () => {
    const early = { error: "order", next: 2 };
    expect(ChunkRefusedWire.parse(early)).toEqual(early);
    needsAllOf(ChunkRefusedWire, early);
    expect(ChunkRefusedWire.parse({ error: "different" })).toEqual({ error: "different" });
    refuses(ChunkRefusedWire, early, { error: ["other"], next: [-1, 0.5] });
  });

  it("name the files that are missing, beside the version the server holds", () => {
    const record = recordOf(jonas, 1, []);
    const refused = { error: "attachments", missing: [encodeBytes(id(1))], current: null };
    expect(MissingAttachmentsWire.parse(refused)).toEqual({ ...refused, missing: [id(1)] });
    expect(
      MissingAttachmentsWire.parse({ ...refused, missing: [], current: recordToWire(record) }),
    ).toEqual({ error: "attachments", missing: [], current: record });
    needsAllOf(MissingAttachmentsWire, refused);
    refuses(MissingAttachmentsWire, refused, {
      error: ["epoch"],
      missing: [["short"], null],
      current: [{}],
    });
  });
});

describe("the chunks of a padded length (F-16)", () => {
  it("are whole mebibytes and a rest, each 41 bytes longer once sealed", () => {
    expect([1, MIB, MIB + 1, 3 * MIB].map(chunkTotal)).toEqual([1, 1, 2, 3]);
    expect(chunkLength(4096, 0)).toBe(4096 + 41);
    expect(chunkLength(4096, 1)).toBeUndefined();
    expect([0, 1, 2].map((index) => chunkLength(MIB + 8192, index))).toEqual([
      MIB + 41,
      8192 + 41,
      undefined,
    ]);
    expect([1, 2].map((index) => chunkLength(2 * MIB, index))).toEqual([MIB + 41, undefined]);
  });

  it("have a number an address writes in one way only", () => {
    expect(["0", "7", "10", "9999999"].map(chunkIndex)).toEqual([0, 7, 10, 9999999]);
    for (const text of [
      "",
      "00",
      "01",
      "-1",
      "+1",
      "1.0",
      "1e3",
      " 1",
      "1 ",
      "1\n",
      "x",
      "12345678",
    ])
      expect([text, chunkIndex(text)]).toEqual([text, Number.NaN]);
    expect(chunkLength(4096, Number.NaN)).toBeUndefined();
  });
});
