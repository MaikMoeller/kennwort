import { argon2id } from "@noble/hashes/argon2.js";
import { describe, expect, it } from "vitest";
import vector from "../vectors/export-archive-v1.json" with { type: "json" };
import { open } from "./box.ts";
import { kdf } from "./derive.ts";
import {
  ARCHIVE_HEAD_LENGTH,
  ARCHIVE_INDEX_OVERHEAD,
  archiveKey,
  archiveKeyWith,
  archivePlace,
  isArchive,
  openArchiveIndexWith,
  readArchiveHead,
  sealArchiveIndex,
} from "./export-archive.ts";
import { EXPORT_ARGON2_V1 } from "./export-file.ts";
import { fromHex, hex } from "./test-helpers.ts";

// F-18: the export with files (#195); the vector comes from node:crypto and libsodium
const cheap = { m: 8, t: 1, p: 1 };
const salt = new Uint8Array(16).fill(7);
const text = new TextEncoder().encode("Weber Haustechnik");
const file = fromHex(vector.file);

describe("F-18 vector (node:crypto, libsodium)", () => {
  it("seals head and index to the same bytes and opens them again", async () => {
    const key = await archiveKeyWith(EXPORT_ARGON2_V1, vector.passphrase, fromHex(vector.salt));
    expect(hex(key.key)).toBe(vector.key);
    const head = sealArchiveIndex(key, fromHex(vector.plaintext), fromHex(vector.nonce));
    expect(hex(head)).toBe(vector.file.slice(0, 2 * head.length));
    const read = readArchiveHead(file.subarray(0, ARCHIVE_HEAD_LENGTH));
    if (!read.ok) throw new Error(read.error);
    expect(read.value).toEqual({
      salt: fromHex(vector.salt),
      indexLength: vector.plaintext.length / 2 + 41,
    });
    const index = file.subarray(ARCHIVE_HEAD_LENGTH, ARCHIVE_HEAD_LENGTH + read.value.indexLength);
    expect(
      await openArchiveIndexWith(EXPORT_ARGON2_V1, vector.passphrase, read.value.salt, index),
    ).toEqual({ ok: true, value: fromHex(vector.plaintext) });
  }, 30_000);
});

describe("sealArchiveIndex", () => {
  it("derives the key from the passphrase in NFKC under a label of its own", async () => {
    const { key } = await archiveKeyWith(cheap, "ﬁx", salt);
    const p1 = argon2id("fix", salt, { ...cheap, dkLen: 32 });
    expect(hex(key)).toBe(hex(kdf(p1, new Uint8Array(), "kennwort/export-archive/v1")));
    const head = sealArchiveIndex({ salt, key }, text);
    const where = { purpose: "export-archive", context: [1, salt] };
    expect(open(key, head.subarray(37), where)).toEqual({ ok: true, value: text });
    expect(new TextDecoder().decode(head.subarray(0, 16))).toBe("kennwort-archive");
    expect([head[16], ARCHIVE_HEAD_LENGTH, ARCHIVE_INDEX_OVERHEAD]).toEqual([1, 37, 41]);
    expect(hex(head.subarray(33, 37))).toBe("0000003a");
    // A fresh nonce each time
    expect(hex(sealArchiveIndex({ salt, key }, text))).not.toBe(hex(head));
  });

  it("draws a fresh salt for every export", async () => {
    const [a, b] = await Promise.all([archiveKey("Kessel"), archiveKey("Kessel")]);
    expect(a.salt).toHaveLength(16);
    expect(hex(a.salt)).not.toBe(hex(b.salt));
    expect(hex(a.key)).toBe(hex((await archiveKeyWith(EXPORT_ARGON2_V1, "Kessel", a.salt)).key));
  }, 30_000);

  it("refuses a salt of another length, an empty passphrase and a lone surrogate", async () => {
    await expect(archiveKeyWith(cheap, "x", new Uint8Array(15))).rejects.toThrow(
      "export salt must be 16 bytes",
    );
    await expect(archiveKeyWith(cheap, "", salt)).rejects.toThrow(
      "export passphrase must not be empty",
    );
    await expect(archiveKeyWith(cheap, "a\uD800", salt)).rejects.toThrow("not well-formed text");
  });

  it("gives the files a place no entry has: the salt as vault and sixteen zero bytes", () => {
    expect(archivePlace(salt)).toEqual({ vaultId: salt, entryId: new Uint8Array(16) });
  });
});

describe("readArchiveHead", () => {
  const head = file.slice(0, ARCHIVE_HEAD_LENGTH);
  const withByte = (at: number, value: number) => {
    const changed = head.slice();
    changed[at] = value;
    return changed;
  };

  it("tells an export with files from any other file by its first bytes", () => {
    expect(isArchive(head)).toBe(true);
    expect(isArchive(head.subarray(0, 16))).toBe(true);
    expect(isArchive(head.subarray(0, 15))).toBe(false);
    expect(isArchive(withByte(15, 0))).toBe(false);
    expect(readArchiveHead(new TextEncoder().encode('{"kennwort":"export"}'))).toEqual({
      ok: false,
      error: "no-archive",
    });
  });

  it("refuses another version, also of a shorter head, and never falls back", () => {
    for (const version of [0, 2, 255])
      expect(readArchiveHead(withByte(16, version))).toEqual({
        ok: false,
        error: "unknown-version",
      });
    expect(readArchiveHead(withByte(16, 2).subarray(0, 17))).toEqual({
      ok: false,
      error: "unknown-version",
    });
  });

  it("refuses a head that is cut and an index too short for a box", () => {
    for (const length of [16, 17, 36])
      expect(readArchiveHead(head.subarray(0, length))).toEqual({ ok: false, error: "too-short" });
    const short = head.slice();
    short.set([0, 0, 0, 40], 33);
    expect(readArchiveHead(short)).toEqual({ ok: false, error: "too-short" });
    short.set([0, 0, 0, 41], 33);
    expect(readArchiveHead(short)).toMatchObject({ ok: true, value: { indexLength: 41 } });
  });

  it("reads a head that lies inside a larger buffer", () => {
    const larger = new Uint8Array(100);
    larger.set(head, 9);
    expect(readArchiveHead(larger.subarray(9, 9 + ARCHIVE_HEAD_LENGTH))).toEqual(
      readArchiveHead(head),
    );
  });
});

describe("openArchiveIndexWith", () => {
  it("opens under no other passphrase, no other salt and with no byte changed", async () => {
    const key = await archiveKeyWith(cheap, "Kessel", salt);
    const index = sealArchiveIndex(key, text).subarray(ARCHIVE_HEAD_LENGTH);
    const refused = { ok: false, error: "wrong-passphrase" };
    expect(await openArchiveIndexWith(cheap, "Kessel", salt, index)).toEqual({
      ok: true,
      value: text,
    });
    expect(await openArchiveIndexWith(cheap, "Kesse1", salt, index)).toEqual(refused);
    expect(await openArchiveIndexWith(cheap, "a\uD800", salt, index)).toEqual(refused);
    expect(await openArchiveIndexWith(cheap, "Kessel", new Uint8Array(16), index)).toEqual(refused);
    for (const at of index.keys()) {
      const changed = index.slice();
      changed[at] = (changed[at] as number) ^ 1;
      expect(await openArchiveIndexWith(cheap, "Kessel", salt, changed)).toEqual(refused);
    }
    expect(await openArchiveIndexWith(cheap, "Kessel", salt, index.subarray(1))).toEqual(refused);
  });

  // A plain export and one with files under one passphrase and salt share no key
  it("takes no box of the export without files (F-13) for an index", async () => {
    const { sealExportWith } = await import("./export-file.ts");
    const plain = await sealExportWith(cheap, "Kessel", salt, new Uint8Array(24), text);
    expect((await openArchiveIndexWith(cheap, "Kessel", salt, plain.subarray(17))).ok).toBe(false);
  });

  it("takes a lone surrogate for no other passphrase, not even the one it would be encoded as", async () => {
    const key = await archiveKeyWith(cheap, "a\uFFFD", salt);
    const index = sealArchiveIndex(key, text).subarray(ARCHIVE_HEAD_LENGTH);
    expect((await openArchiveIndexWith(cheap, "a\uFFFD", salt, index)).ok).toBe(true);
    expect(await openArchiveIndexWith(cheap, "a\uD800", salt, index)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
  });
});
