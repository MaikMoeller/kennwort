/**
 * Writes policy-v2.json: test vectors for the company policy with the company's signed name (F-07
 * v2, #178), computed without the code under test: Ed25519 from libsodium; only the encoding of
 * F-04 (encode) is shared, and box-v1.json pins it against libsodium already.
 * Dev only; run with `bun packages/crypto/vectors/generate-policy.ts` after a deliberate format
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
  { what: "a new company", start: 0x20, version: 1, minutes: 10, name: "Weber Haustechnik" },
  {
    what: "company recovery on, a name with umlauts (NFC)",
    start: 0x50,
    version: 7,
    minutes: 1,
    recovery: true,
    name: "Müller & Söhne GmbH",
  },
  { what: "a name in another script", start: 0x90, version: 300, minutes: 60, name: "田中 電気" },
  {
    what: "the longest name, 64 characters",
    start: 0xc0,
    version: 2,
    minutes: 15,
    name: "a".repeat(64),
  },
];

const vectors = cases.map(({ what, start, version, minutes, recovery, name }) => {
  const rootSeed = bytes(32, start);
  const root = sodium.crypto_sign_seed_keypair(rootSeed);
  const companyId = bytes(16, start + 1);
  const fingerprint = recovery ? bytes(32, start + 2) : new Uint8Array();
  const message = encode(
    "kennwort/policy/v2",
    companyId,
    version,
    minutes,
    recovery ? 1 : 0,
    fingerprint,
    name,
  );
  const signed = sodium.crypto_sign_detached(
    encode("kennwort/sig/v1", "policy", message),
    root.privateKey,
  );
  return {
    what,
    rootSeed: hex(rootSeed),
    rootPublicKey: hex(root.publicKey),
    companyId: hex(companyId),
    version,
    lockAfterMinutes: minutes,
    recoveryFingerprint: hex(fingerprint),
    name,
    nameUtf8: hex(new TextEncoder().encode(name)),
    message: hex(message),
    signature: `01${hex(signed)}`,
  };
});

writeFileSync(
  join(import.meta.dirname, "policy-v2.json"),
  `${JSON.stringify({ policies: vectors }, null, 2)}\n`,
);
