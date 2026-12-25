import { describe, expect, it } from "vitest";
import {
  ATTACHMENT_CHUNK_LENGTH,
  ATTACHMENT_CHUNK_OVERHEAD,
  ATTACHMENT_V1,
  type AttachmentSecret,
  attachmentChunks,
  attachmentLength,
  openAttachment,
  sealAttachment,
  sealAttachmentWith,
} from "./attachment.ts";
import { seal } from "./box.ts";
import { digest } from "./digest.ts";
import { encode } from "./encoding.ts";
import { hex } from "./test-helpers.ts";

const CHUNK = ATTACHMENT_CHUNK_LENGTH;
const bytes = (length: number, fill: number) => new Uint8Array(length).fill(fill);
const place = { vaultId: bytes(16, 1), entryId: bytes(16, 2) };
/** A file whose chunks all differ */
const file = (size: number, seed = 0) =>
  Uint8Array.from({ length: size }, (_, i) => (i + seed + Math.floor(i / CHUNK)) % 251);

type Sealed = { secret: AttachmentSecret; chunks: Uint8Array[] };
const three = sealAttachment(file(2 * CHUNK + 5), place);
/** Two files of two full chunks each: every chunk but the last flag has the same shape */
const contract = sealAttachment(file(2 * CHUNK), place);
const licence = sealAttachment(file(2 * CHUNK, 7), place);
const at = (sealed: Sealed, index: number) => sealed.chunks[index] as Uint8Array;

/**
 * The secret with the digest of these chunks: what an attacker would need who also got past the
 * editor's signature on the entry. So a test shows that a chunk's own binding refuses it too.
 */
const redigest = (secret: AttachmentSecret, chunks: readonly Uint8Array[]): AttachmentSecret => ({
  ...secret,
  digest: digest(encode("kennwort/attachment/v1", ...chunks.map(digest))),
});
/** The bytes with zeros after them, as long as a file of this size is before it is cut */
const padded = (part: Uint8Array) => {
  const out = new Uint8Array(attachmentLength(part.length));
  out.set(part);
  return out;
};
const refused = (error: string) => ({ ok: false, error });

describe("sealAttachment", () => {
  it("fixes version 1, chunks of 1 MiB and 41 bytes on top of each", () => {
    expect([ATTACHMENT_V1, CHUNK, ATTACHMENT_CHUNK_OVERHEAD]).toEqual([1, 1048576, 41]);
  });

  it.each([
    [0, 1],
    [1, 1],
    [CHUNK - 1, 1],
    [CHUNK, 1],
    [CHUNK + 1, 2],
    [2 * CHUNK, 2],
    [2 * CHUNK + 5, 3],
  ])("opens what it sealed: %i bytes in %i chunk(s)", (size, count) => {
    const { secret, chunks } = sealAttachment(file(size), place);
    expect(attachmentChunks(size)).toBe(count);
    expect(chunks.length).toBe(count);
    expect(chunks.reduce((sum, chunk) => sum + chunk.length, 0)).toBe(
      attachmentLength(size) + 41 * count,
    );
    const opened = openAttachment(secret, place, chunks);
    expect(opened.ok && digest(opened.value)).toEqual(digest(file(size)));
  });

  it("draws a fresh ID, key and nonces each time, also for the same file", () => {
    const [a, b] = [sealAttachment(file(5), place), sealAttachment(file(5), place)];
    expect([a.secret.id.length, a.secret.key.length]).toEqual([16, 32]);
    expect(hex(a.secret.id)).not.toBe(hex(b.secret.id));
    expect(hex(a.secret.key)).not.toBe(hex(b.secret.key));
    const nonces = three.chunks.map((chunk) => hex(chunk.subarray(1, 25)));
    expect(new Set(nonces).size).toBe(3);
  });

  it("shows nothing of the file in the chunks", () => {
    const text = new TextEncoder().encode("Recovery-Codes 4711-0815");
    const { chunks } = sealAttachment(text, place);
    expect(hex(at({ secret: three.secret, chunks }, 0))).not.toContain(hex(text));
  });
});

describe("padding", () => {
  const lengthsOf = (size: number) =>
    sealAttachment(file(size), place).chunks.map((chunk) => chunk.length);

  it("shows the server the same for every file up to 4 KiB, and one class of larger ones", () => {
    for (const size of [0, 1, 256, 4095, 4096]) expect(lengthsOf(size)).toEqual([4096 + 41]);
    for (const size of [4097, 4352]) expect(lengthsOf(size)).toEqual([4352 + 41]);
    expect(lengthsOf(CHUNK + 1)).toEqual(lengthsOf(CHUNK + 32768));
  });

  it("hides which kind of private key a file is", () => {
    // PKCS#8 as PEM from OpenSSL: Ed25519, P-256, RSA-2048 and RSA-4096
    const lengths = [119, 241, 1704, 3272].map(attachmentLength);
    expect(new Set(lengths).size).toBe(1);
  });

  it("refuses a file whose padding is not all zeros, wherever the other byte stands", () => {
    const { id, key } = three.secret;
    const nonces = [bytes(24, 1)];
    for (const index of [5, 256, 4095]) {
      const filled = padded(file(5));
      filled[index] = 1;
      // Sealed right by someone who knows the key, with the digest to match
      const { secret, chunks } = sealAttachmentWith({ id, key, nonces }, filled, place);
      expect(openAttachment({ ...secret, size: 5 }, place, chunks)).toEqual(
        refused("wrong-padding"),
      );
      expect(openAttachment({ ...secret, size: index + 1 }, place, chunks).ok).toBe(true);
    }
  });

  it("refuses a smaller size of the same class, which would cut the file", () => {
    const secret = { ...three.secret, size: 2 * CHUNK + 4 };
    expect(openAttachment(secret, place, three.chunks)).toEqual(refused("wrong-padding"));
  });

  it("checks the tags before the padding", () => {
    const { secret, chunks } = sealAttachment(file(5), place);
    const other = { ...secret, size: 4, key: bytes(32, 9) };
    expect(openAttachment(other, place, chunks)).toEqual(refused("not-authentic"));
  });

  it("opens a file whose padding fills more than a whole chunk", () => {
    const size = 64 * CHUNK + 1;
    const { secret, chunks } = sealAttachment(new Uint8Array(size), place);
    expect(chunks.length).toBe(66);
    const opened = openAttachment(secret, place, chunks);
    expect(opened.ok && opened.value.length).toBe(size);
  }, 60_000);
});

describe("a server that changes which chunks it delivers (F-16)", () => {
  const [a, b, c] = three.chunks as [Uint8Array, Uint8Array, Uint8Array];
  const [x, y] = contract.chunks as [Uint8Array, Uint8Array];

  it.each([
    ["none", []],
    ["the last one missing", [a, b]],
    ["the first one missing", [b, c]],
    ["one doubled", [a, a, b, c]],
    ["one appended", [a, b, c, c]],
    ["the last one cut short", [a, b, c.subarray(0, -1)]],
    ["a full one cut short", [a.subarray(0, -1), b, c]],
    ["the last one longer", [a, b, Uint8Array.of(...c, 0)]],
    ["the short last one moved to the front", [c, a, b]],
  ])("refuses the chunks by number and length: %s", (_name, chunks) => {
    expect(openAttachment(three.secret, place, chunks)).toEqual(refused("wrong-size"));
    // The digest of the chunks as delivered would not help
    expect(openAttachment(redigest(three.secret, chunks), place, chunks)).toEqual(
      refused("wrong-size"),
    );
  });

  it.each([
    ["swapped", [y, x]],
    ["one twice, in place of another", [x, x]],
    ["the last one in every place", [y, y]],
    ["one of another file of the same entry", [x, at(licence, 1)]],
    ["all of another file of the same entry", licence.chunks],
  ])("refuses chunks of the right size: %s", (_name, chunks) => {
    expect(openAttachment(contract.secret, place, chunks)).toEqual(refused("wrong-digest"));
    expect(openAttachment(redigest(contract.secret, chunks), place, chunks)).toEqual(
      refused("not-authentic"),
    );
  });

  it("refuses a file cut at a chunk's end, even where size and digest were made to match", () => {
    const chunks = [x];
    const secret = { ...redigest(contract.secret, chunks), size: CHUNK };
    expect(openAttachment(secret, place, chunks)).toEqual(refused("not-authentic"));
  });

  it("refuses a file with a chunk appended, even where size and digest were made to match", () => {
    const chunks = [x, y, y];
    const secret = { ...redigest(contract.secret, chunks), size: 3 * CHUNK };
    expect(openAttachment(secret, place, chunks)).toEqual(refused("not-authentic"));
  });

  it("refuses a flipped byte in version, nonce, ciphertext or tag", () => {
    for (const index of [0, 1, 24, 25, y.length - 17, y.length - 1]) {
      const changed = y.slice();
      changed[index] = (changed[index] as number) ^ 1;
      const chunks = [x, changed];
      expect(openAttachment(contract.secret, place, chunks)).toEqual(refused("wrong-digest"));
      expect(openAttachment(redigest(contract.secret, chunks), place, chunks)).toEqual(
        refused("not-authentic"),
      );
    }
  });
});

describe("a chunk's binding to its place", () => {
  const sealed = sealAttachment(file(5), place);

  it("refuses the file under another vault or another entry", () => {
    for (const other of [
      { ...place, vaultId: bytes(16, 9) },
      { ...place, entryId: bytes(16, 9) },
      { vaultId: place.entryId, entryId: place.vaultId },
    ])
      expect(openAttachment(sealed.secret, other, sealed.chunks)).toEqual(refused("not-authentic"));
  });

  it("refuses the file under another attachment's ID or key", () => {
    for (const change of [{ id: bytes(16, 9) }, { key: bytes(32, 9) }, { key: bytes(31, 9) }])
      expect(openAttachment({ ...sealed.secret, ...change }, place, sealed.chunks)).toEqual(
        refused("not-authentic"),
      );
  });

  it("refuses an earlier state of the same file, which had another ID and key", () => {
    const before = sealAttachment(file(2 * CHUNK), place);
    const after = sealAttachment(file(2 * CHUNK, 1), place);
    const mixed = [at(after, 0), at(before, 1)];
    expect(openAttachment(after.secret, place, before.chunks)).toEqual(refused("wrong-digest"));
    expect(openAttachment(redigest(after.secret, mixed), place, mixed)).toEqual(
      refused("not-authentic"),
    );
  });

  it("refuses a chunk sealed for another format version or another purpose", () => {
    const { id, key } = sealed.secret;
    const context = [ATTACHMENT_V1, place.vaultId, place.entryId, id, 0, 1];
    const chunkOf = (purpose: string, parts: typeof context) => [
      seal(key, padded(file(5)), { purpose, context: parts }),
    ];
    // The same call with the right place opens, so the others fail for their place alone
    const right = chunkOf("attachment", context);
    expect(openAttachment(redigest(sealed.secret, right), place, right).ok).toBe(true);
    for (const wrong of [
      chunkOf("attachment", [2, ...context.slice(1)]),
      chunkOf("entry", context),
    ])
      expect(openAttachment(redigest(sealed.secret, wrong), place, wrong)).toEqual(
        refused("not-authentic"),
      );
  });

  it("refuses another content by someone who knows the key but cannot sign the entry", () => {
    const { id, key, digest: signed } = sealed.secret;
    // A reader, or someone who left, together with the server: every chunk is genuine by its key
    const forged = sealAttachmentWith({ id, key, nonces: [bytes(24, 3)] }, file(5, 1), place);
    expect(openAttachment(forged.secret, place, forged.chunks).ok).toBe(true);
    expect(openAttachment({ ...forged.secret, digest: signed }, place, forged.chunks)).toEqual(
      refused("wrong-digest"),
    );
  });
});

describe("an entry that states another size", () => {
  it("refuses a size that is not the chunks'", () => {
    for (const size of [2 * CHUNK, 2 * CHUNK + 65537, 0, CHUNK, Number.NaN])
      expect(openAttachment({ ...three.secret, size }, place, three.chunks)).toEqual(
        refused("wrong-size"),
      );
  });

  it("refuses a size that is no count of bytes, though its class would fit", () => {
    const { secret, chunks } = sealAttachment(new Uint8Array(5), place);
    for (const size of [-1, 1.5, Number.NEGATIVE_INFINITY])
      expect(openAttachment({ ...secret, size }, place, chunks)).toEqual(refused("wrong-size"));
  });

  it("takes no memory for a huge size the chunks do not have", () => {
    // An allocation of this size would throw a RangeError instead of returning the error
    for (const size of [2 ** 40, Number.MAX_SAFE_INTEGER, Number.POSITIVE_INFINITY])
      expect(openAttachment({ ...three.secret, size }, place, three.chunks)).toEqual(
        refused("wrong-size"),
      );
  });

  it("seals and opens beyond the 25 MiB a client takes today", () => {
    const size = 26 * CHUNK + 1;
    const { secret, chunks } = sealAttachment(new Uint8Array(size), place);
    expect(chunks.length).toBe(27);
    const opened = openAttachment(secret, place, chunks);
    expect(opened.ok && opened.value.length).toBe(size);
  }, 30_000);
});
