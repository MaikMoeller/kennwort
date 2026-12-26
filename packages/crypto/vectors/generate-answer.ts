/**
 * Writes answer-v2.json: test vectors for the answer to a server's challenge (P-02, P-12, P-28,
 * packages/core/src/auth/answer.ts), computed without the code under test: Ed25519 from libsodium;
 * only the encoding of F-04 (encode) is shared, and box-v1.json pins it against libsodium already.
 * Dev only; run with `bun packages/crypto/vectors/generate-answer.ts` after a deliberate format
 * change.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sodium from "libsodium-wrappers-sumo";
import { encode } from "../src/encoding.ts";

await sodium.ready;
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const bytes = (length: number, start: number) =>
  Uint8Array.from({ length }, (_, index) => (start + index) & 0xff);

const cases = [
  { way: "passphrase", purpose: "server-login", server: "https://kennwort.example.de", start: 1 },
  {
    way: "recovery",
    purpose: "server-login-recovery",
    server: "https://xn--broserver-q9a.example:8443",
    start: 0x40,
  },
  { way: "delete", purpose: "server-delete-account", server: "http://localhost:8100", start: 0x80 },
  // A new account has no challenge: its own public key stands there (P-01, P-08)
  { way: "enrol", purpose: "server-enrol", server: "https://kennwort.example.de", start: 0xb0 },
  // The new Ed25519 key signs; the sign-in key it belongs to stands there
  { way: "keys", purpose: "server-account-keys", server: "http://localhost:8100", start: 0xd0 },
];

const vectors = cases.map(({ way, purpose, server, start }) => {
  const seed = bytes(32, start);
  const signer = sodium.crypto_sign_seed_keypair(seed);
  const accountId = Buffer.from(bytes(16, start + 1)).toString("base64url");
  const challenge = way === "enrol" ? signer.publicKey : bytes(32, start + 2);
  const message = encode("kennwort/sig/v1", purpose, server, accountId, challenge);
  const signature = new Uint8Array([
    0x01,
    ...sodium.crypto_sign_detached(message, signer.privateKey),
  ]);
  return {
    way,
    server,
    seed: hex(seed),
    publicKey: hex(signer.publicKey),
    accountId,
    challenge: hex(challenge),
    signature: hex(signature),
  };
});

writeFileSync(
  join(import.meta.dirname, "answer-v2.json"),
  `${JSON.stringify({ vectors }, null, 2)}\n`,
);
