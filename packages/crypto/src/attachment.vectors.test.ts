import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import vectors from "../vectors/attachment-v1.json" with { type: "json" };
import { attachmentLength, openAttachment, sealAttachmentWith } from "./attachment.ts";
import { fromHex, hex } from "./test-helpers.ts";

const hash = (bytes: Uint8Array) => createHash("sha512-256").update(bytes).digest("hex");

it.each(vectors.lengths)("pads $size bytes to $padded (Padmé on BigInt)", ({ size, padded }) => {
  expect(attachmentLength(size)).toBe(padded);
});

describe.each(vectors.files)("F-16 vector: $name (libsodium, node:crypto)", (vector) => {
  const id = fromHex(vector.id);
  const key = fromHex(vector.key);
  const place = { vaultId: fromHex(vector.vaultId), entryId: fromHex(vector.entryId) };
  const file = Uint8Array.from({ length: vector.size }, (_, index) => index % 251);
  const nonces = vector.chunks.map((chunk) => fromHex(chunk.nonce));

  it("seals to the same chunks and digest", () => {
    const { secret, chunks } = sealAttachmentWith({ id, key, nonces }, file, place);
    expect(chunks.map((chunk) => ({ length: chunk.length, hash: hash(chunk) }))).toEqual(
      vector.chunks.map(({ length, hash }) => ({ length, hash })),
    );
    expect(hex(secret.digest)).toBe(vector.digest);
    expect(secret.size).toBe(vector.size);
    expect(chunks.reduce((sum, chunk) => sum + chunk.length - 41, 0)).toBe(vector.padded);
  });

  it("opens to the file with the vector's digest", () => {
    const { chunks } = sealAttachmentWith({ id, key, nonces }, file, place);
    const secret = { id, key, digest: fromHex(vector.digest), size: vector.size };
    const opened = openAttachment(secret, place, chunks);
    expect(opened.ok && hash(opened.value)).toBe(hash(file));
  });
});
