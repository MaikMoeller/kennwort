/**
 * Writes certificate-v2.json: test vectors for a member's certificate with its signed name (F-06 v2,
 * #190), computed without the code under test: Ed25519 from libsodium; only the encoding of F-04
 * (encode) is shared, and box-v1.json pins it against libsodium already. The X-Wing public key is
 * 1216 bytes of a counter: the certificate signs it as bytes, whatever key it is.
 * Dev only; run with `bun packages/crypto/vectors/generate-certificate.ts` after a deliberate format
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
  { what: "Anna, a member of Weber Haustechnik", start: 0x20, role: "member", name: "Anna Weber" },
  {
    what: "an owner whose name has an umlaut (NFC)",
    start: 0x50,
    role: "owner",
    name: "Jörg Weiß",
  },
  { what: "an admin with a name in another script", start: 0x90, role: "admin", name: "田中 太郎" },
  { what: "the longest name, 64 characters", start: 0xc0, role: "member", name: "a".repeat(64) },
];

const vectors = cases.map(({ what, start, role, name }) => {
  const rootSeed = bytes(32, start);
  const root = sodium.crypto_sign_seed_keypair(rootSeed);
  const accountId = bytes(16, start + 1);
  const companyId = bytes(16, start + 2);
  const xwingPublicKey = bytes(1216, start + 3);
  const edPublicKey = sodium.crypto_sign_seed_keypair(bytes(32, start + 4)).publicKey;
  const issuedAt = 1_800_000_000 + start;
  const bundle = encode("kennwort/bundle/v1", accountId, xwingPublicKey, edPublicKey);
  const message = encode("kennwort/certificate/v2", bundle, companyId, role, issuedAt, name);
  const signed = sodium.crypto_sign_detached(
    encode("kennwort/sig/v1", "certificate", message),
    root.privateKey,
  );
  return {
    what,
    rootSeed: hex(rootSeed),
    rootPublicKey: hex(root.publicKey),
    accountId: hex(accountId),
    companyId: hex(companyId),
    xwingPublicKey: hex(xwingPublicKey),
    edPublicKey: hex(edPublicKey),
    role,
    issuedAt,
    name,
    nameUtf8: hex(new TextEncoder().encode(name)),
    message: hex(message),
    signature: `01${hex(signed)}`,
  };
});

writeFileSync(
  join(import.meta.dirname, "certificate-v2.json"),
  `${JSON.stringify({ certificates: vectors }, null, 2)}\n`,
);
