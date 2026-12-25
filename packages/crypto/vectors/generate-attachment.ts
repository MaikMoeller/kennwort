/**
 * Writes attachment-v1.json (F-16), computed without the code under test: XChaCha20-Poly1305 from
 * libsodium and SHA-512/256 from node:crypto, with the F-04 encoding written out by hand. A file
 * is given by its size, its byte at position i being i mod 251 and zeros after it, a chunk by its hash, so that
 * the vectors stay small. Dev only; run with
 * `bun packages/crypto/vectors/generate-attachment.ts`.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sodium from "libsodium-wrappers-sumo";

await sodium.ready;
const CHUNK = 1_048_576;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const bytes = (length: number, start: number) =>
  Uint8Array.from({ length }, (_, index) => (start + index) & 0xff);
const utf8 = (text: string) => new TextEncoder().encode(text);
const hash = (data: Uint8Array) => createHash("sha512-256").update(data).digest();
const number = (value: number) => {
  const out = Buffer.alloc(8);
  out.writeBigUInt64BE(BigInt(value));
  return out;
};
/** enc(t₁, …, tₙ) of F-04: each part as a 4-byte big-endian length and its bytes */
const enc = (...parts: Uint8Array[]) =>
  Buffer.concat(
    parts.flatMap((part) => {
      const length = Buffer.alloc(4);
      length.writeUInt32BE(part.length);
      return [length, Buffer.from(part)];
    }),
  );

/**
 * Padmé as the PURBs paper gives it (Nikitin et al., PoPETs 2019, algorithm 1), on BigInt: E the
 * floor of log2 L, S the bits E takes, and the last E - S bits of the length rounded up to zero.
 * Nothing is shorter than 4096 bytes.
 */
const floorLog2 = (value: bigint): bigint => (value > 1n ? 1n + floorLog2(value >> 1n) : 0n);
const padme = (size: number) => {
  const length = BigInt(size) < 4096n ? 4096n : BigInt(size);
  const e = floorLog2(length);
  const mask = (1n << (e - floorLog2(e) - 1n)) - 1n;
  return Number((length + mask) & ~mask);
};
const MIB = 1_048_576;
const lengths = [
  ...[
    0, 1, 256, 4095, 4096, 4097, 4352, 4353, 8191, 8192, 8193, 16_385, 32_769, 65_535, 65_536,
    65_537,
  ],
  ...[MIB - 1, MIB, MIB + 1, 9_000_000, 16 * MIB - 1, 16 * MIB + 1, 25 * MIB - 1, 25 * MIB],
  ...[25 * MIB + 1, 2 ** 32 - 1, 2 ** 32, 2 ** 32 + 1, 2 ** 48 - 1, 2 ** 48 + 1],
  ...[2 ** 52 - 1, 2 ** 52, 2 ** 52 + 1, Number.MAX_SAFE_INTEGER],
].map((size) => ({ size, padded: padme(size) }));

const cases = [
  { name: "empty file, one chunk of padding", size: 0, count: 1 },
  { name: "a short file", size: 20, count: 1 },
  { name: "exactly one full chunk, the last", size: CHUNK, count: 1 },
  { name: "one byte more than a chunk", size: CHUNK + 1, count: 2 },
  { name: "exactly two full chunks, no empty one after them", size: 2 * CHUNK, count: 2 },
];

const vector = ({ name, size, count }: (typeof cases)[number], at: number) => {
  const [vaultId, entryId, id] = [bytes(16, at), bytes(16, 0x20 + at), bytes(16, 0x40 + at)];
  const key = bytes(32, 0x60 + at);
  const padded = padme(size);
  const file = Uint8Array.from({ length: padded }, (_, index) => (index < size ? index % 251 : 0));
  const nonces = Array.from({ length: count }, (_, index) => bytes(24, 0x90 + at + index * 24));
  const chunks = nonces.map((nonce, index) => {
    const aad = enc(
      utf8("kennwort/box/v1"),
      utf8("attachment"),
      number(1),
      vaultId,
      entryId,
      id,
      number(index),
      number(index === count - 1 ? 1 : 0),
    );
    const sealed = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      file.subarray(index * CHUNK, (index + 1) * CHUNK),
      aad,
      null,
      nonce,
      key,
    );
    return Buffer.concat([Buffer.of(0x01), nonce, sealed]);
  });
  return {
    name,
    vaultId: hex(vaultId),
    entryId: hex(entryId),
    id: hex(id),
    key: hex(key),
    size,
    padded,
    chunks: chunks.map((chunk, index) => ({
      nonce: hex(nonces[index] as Uint8Array),
      length: chunk.length,
      hash: hex(hash(chunk)),
    })),
    digest: hex(hash(enc(utf8("kennwort/attachment/v1"), ...chunks.map(hash)))),
  };
};

writeFileSync(
  join(import.meta.dirname, "attachment-v1.json"),
  `${JSON.stringify({ lengths, files: cases.map(vector) }, null, 2)}\n`,
);
