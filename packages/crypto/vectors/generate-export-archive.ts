/**
 * Writes export-archive-v1.json (F-18), computed without the code under test: Argon2id, HKDF-SHA-512
 * and SHA-512/256 from node:crypto, XChaCha20-Poly1305 from libsodium, with the F-04 encoding and
 * Padmé's lengths written out by hand. Dev only; run with
 * `bun packages/crypto/vectors/generate-export-archive.ts`.
 */
import { argon2Sync, createHash, hkdfSync } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sodium from "libsodium-wrappers-sumo";

await sodium.ready;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const bytes = (length: number, start: number) =>
  Uint8Array.from({ length }, (_, index) => (start + index) & 0xff);
const utf8 = (text: string) => new TextEncoder().encode(text);
const sha = (data: Uint8Array) => new Uint8Array(createHash("sha512-256").update(data).digest());
const u32 = (value: number) => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
};
const u64 = (value: number) => {
  const out = Buffer.alloc(8);
  out.writeBigUInt64BE(BigInt(value));
  return out;
};
/** enc(t₁, …, tₙ) of F-04: each part as a 4-byte big-endian length and its bytes */
const enc = (...parts: Uint8Array[]) =>
  Buffer.concat(parts.flatMap((part) => [u32(part.length), Buffer.from(part)]));
/** F-01 */
const box = (key: Uint8Array, nonce: Uint8Array, plain: Uint8Array, ...where: Uint8Array[]) =>
  Buffer.concat([
    Buffer.of(0x01),
    nonce,
    sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      plain,
      enc(utf8("kennwort/box/v1"), ...where),
      null,
      nonce,
      key,
    ),
  ]);

const passphrase = "Pumpe Kessel Rohr Ventil Export";
const salt = bytes(16, 0x20);
const p1 = argon2Sync("argon2id", {
  message: utf8(passphrase),
  nonce: salt,
  parallelism: 1,
  tagLength: 32,
  memory: 64 * 1024,
  passes: 3,
});
const key = new Uint8Array(
  hkdfSync("sha512", p1, new Uint8Array(0), enc(utf8("kennwort/export-archive/v1")), 32),
);

/** Two files below 4 KiB: F-16 pads both to 4096 bytes, one chunk each, which is the last */
const files = ["Port 1: Büro", "Mietvertrag bis 2028"].map((text, number) => {
  const plain = utf8(text);
  const padded = new Uint8Array(4096);
  padded.set(plain);
  const id = bytes(16, 0x80 + 16 * number);
  const fileKey = bytes(32, 0xa0 + 32 * number);
  const nonce = bytes(24, 0x11 + 24 * number);
  const place = [u64(1), salt, new Uint8Array(16), id, u64(0), u64(1)];
  const chunk = box(fileKey, nonce, padded, utf8("attachment"), ...place);
  const digest = sha(enc(utf8("kennwort/attachment/v1"), sha(chunk)));
  return { id, key: fileKey, digest, size: plain.length, plain, chunk };
});
const b64 = (data: Uint8Array) => Buffer.from(data).toString("base64url");
const content = {
  version: 1,
  exportedAt: 1_798_000_000_000,
  vaults: [
    {
      name: "Büro", // i18n-ignore: sample data
      entries: [
        {
          type: "login",
          title: "Router Lager", // i18n-ignore: sample data
          fields: files.map((file, number) => ({
            id: `attachment:${b64(file.id)}`,
            name: ["Portliste.txt", "Mietvertrag.txt"][number],
            value: JSON.stringify({
              version: 1,
              id: b64(file.id),
              key: b64(file.key),
              digest: b64(file.digest),
              type: "text/plain",
              size: file.size,
            }),
            kind: "secret",
          })),
          tags: [],
          favorite: false,
          history: [],
        },
      ],
    },
  ],
  files: files.map((file) => b64(file.id)),
};
const plaintext = utf8(JSON.stringify(content));
const nonce = bytes(24, 0x60);
const index = box(key, nonce, plaintext, utf8("export-archive"), u64(1), salt);
const file = Buffer.concat([
  utf8("kennwort-archive"),
  Buffer.of(0x01),
  salt,
  u32(index.length),
  index,
  ...files.map(({ chunk }) => chunk),
]);

writeFileSync(
  join(import.meta.dirname, "export-archive-v1.json"),
  `${JSON.stringify(
    {
      passphrase,
      salt: hex(salt),
      nonce: hex(nonce),
      key: hex(key),
      plaintext: hex(plaintext),
      files: files.map(({ id, plain }) => ({ id: hex(id), plaintext: hex(plain) })),
      file: hex(file),
    },
    null,
    2,
  )}\n`,
);
