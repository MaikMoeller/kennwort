/**
 * Writes biometric-box-v1.json: test vectors for the box behind fingerprint or face (F-17, P-30),
 * computed without the code under test: AES-256-GCM, as the Android Keystore runs it, and
 * SHA-512/256 from node:crypto; only the encoding of F-04 (encode) is shared, and box-v1.json pins it
 * against libsodium already. Dev only; run with `bun packages/crypto/vectors/generate-biometric-box.ts`
 * after a deliberate format change.
 */
import { createCipheriv, createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { encode } from "../src/encoding.ts";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const bytes = (length: number, start: number) =>
  Uint8Array.from({ length }, (_, index) => (start + index) & 0xff);

const cases = [
  { name: "Jonas's phone, a day after its start", start: 0x10, boot: 42, typed: 86_400_000 },
  { name: "another account, just started", start: 0x90, boot: 1, typed: 0 },
];

const vectors = cases.map(({ name, start, boot, typed }) => {
  const accountId = bytes(16, start);
  const deviceId = Buffer.from(bytes(16, start + 16)).toString("base64url");
  const accountKey = bytes(32, start + 32);
  const token = `token-${start}`;
  const wrapped = Uint8Array.of(1, ...bytes(72, start + 64));
  const key = bytes(32, start + 5);
  const nonce = bytes(12, start + 6);
  const aad = encode("kennwort/biometric-box/v1", accountId, deviceId, boot, typed);
  const passphraseBox = new Uint8Array(
    createHash("sha512-256").update(encode("kennwort/retired-unlock/v1", wrapped)).digest(),
  );
  const plain = encode(accountKey, token, passphraseBox);
  const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(aad);
  const sealed = Buffer.concat([nonce, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  return {
    name,
    accountId: hex(accountId),
    deviceId,
    boot,
    typed,
    accountKey: hex(accountKey),
    token,
    wrapped: hex(wrapped),
    key: hex(key),
    aad: hex(aad),
    passphraseBox: Buffer.from(passphraseBox).toString("base64url"),
    plain: hex(plain),
    box: hex(Uint8Array.of(1, ...sealed)),
  };
});

writeFileSync(
  join(import.meta.dirname, "biometric-box-v1.json"),
  `${JSON.stringify({ boxes: vectors }, null, 2)}\n`,
);
