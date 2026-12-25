/**
 * F-16 of docs/sicherheitsdesign.md: a file attached to an entry (#195), sealed in chunks of a
 * fixed size under a key of its own. The chunks follow the STREAM construction (Hoang,
 * Reyhanitabar, Rogaway, Vizár, CRYPTO 2015) as the age format uses it (C2SP, age.md, "Payload"):
 * every chunk is bound to its number and to whether it is the last one. Built only from the F-01
 * box, so number and last flag stand in the associated data, not in the nonce.
 *
 *   padded = file ‖ zeros, as long as Padmé says (attachmentLength), cut into plaintext₀, …
 *   chunkᵢ = F-01(key, plaintextᵢ, purpose "attachment",
 *                 context 1, vault ID, entry ID, attachment ID, i, 1 if last else 0)
 *   digest = SHA-512/256(enc("kennwort/attachment/v1", SHA-512/256(chunk₀), …, SHA-512/256(chunkₙ₋₁)))
 *
 * Key, digest and size stand only in the entry's ciphertext, which an editor signed. The digest
 * keeps out whoever knows the key but may not edit: a reader, or someone who left.
 */
import { KEY_LENGTH, NONCE_LENGTH, open, sealWithNonce } from "./box.ts";
import { constantTimeEqual } from "./commitment.ts";
import { digest } from "./digest.ts";
import { encode } from "./encoding.ts";
import { randomBytes } from "./random.ts";
import { err, ok, type Result } from "./result.ts";

export const ATTACHMENT_V1 = 1;
export const ATTACHMENT_ID_LENGTH = 16;
/** The plaintext of every chunk but the last, fixed in v1 */
export const ATTACHMENT_CHUNK_LENGTH = 1024 * 1024;
/** What F-01 adds to a chunk: version, nonce and tag */
export const ATTACHMENT_CHUNK_OVERHEAD = 1 + NONCE_LENGTH + 16;

/** The entry a file is attached to */
export type AttachmentPlace = { vaultId: Uint8Array; entryId: Uint8Array };
/** What the entry says about the file: all it takes to open its chunks and to tell they are all */
export type AttachmentSecret = {
  id: Uint8Array;
  key: Uint8Array;
  digest: Uint8Array;
  size: number;
};
export type AttachmentOpenError = "wrong-size" | "wrong-digest" | "not-authentic" | "wrong-padding";

/**
 * No file is padded to less: up to here the server cannot tell files apart. Private keys lie below
 * it whatever their kind (as PEM, Ed25519 has 119 bytes, RSA-4096 3,272), and so do recovery codes.
 */
const MIN_LENGTH = 4096;
/** ⌊log₂ value⌋ of a whole number, read off its binary digits: Math.log2 rounds near a power of two */
const floorLog2 = (value: number) => value.toString(2).length - 1;

/**
 * The length a file is padded to before it is sealed, so its chunks show only a class of sizes:
 * Padmé (Nikitin et al., "Reducing Metadata Leakage from Encrypted Files and Communication with
 * PURBs", PoPETs 2019), a length whose binary digits after the first few are zero, at most 6.25 %
 * more from the minimum on. Exact for every size a number holds exactly: it divides and multiplies by powers of two.
 */
export const attachmentLength = (size: number) => {
  const length = Math.max(size, MIN_LENGTH);
  const exponent = floorLog2(length);
  const step = 2 ** (exponent - floorLog2(exponent) - 1);
  return Math.ceil(length / step) * step;
};

/** How many chunks a file of this size has, padded; never none, and no empty one after a full last */
export const attachmentChunks = (size: number) =>
  Math.ceil(attachmentLength(size) / ATTACHMENT_CHUNK_LENGTH);

const chunkPlace = (
  { vaultId, entryId }: AttachmentPlace,
  id: Uint8Array,
  index: number,
  count: number,
) => ({
  purpose: "attachment",
  context: [ATTACHMENT_V1, vaultId, entryId, id, index, index === count - 1 ? 1 : 0],
});

const digestOf = (chunks: readonly Uint8Array[]) =>
  digest(encode("kennwort/attachment/v1", ...chunks.map(digest)));

/** With a given ID, key and nonce per chunk; only for test vectors and tests */
export const sealAttachmentWith = (
  { id, key, nonces }: { id: Uint8Array; key: Uint8Array; nonces: readonly Uint8Array[] },
  plaintext: Uint8Array,
  place: AttachmentPlace,
): { secret: AttachmentSecret; chunks: Uint8Array[] } => {
  const padded = new Uint8Array(attachmentLength(plaintext.length));
  padded.set(plaintext);
  const chunks = nonces.map((nonce, index) => {
    const start = index * ATTACHMENT_CHUNK_LENGTH;
    const part = padded.subarray(start, start + ATTACHMENT_CHUNK_LENGTH);
    return sealWithNonce(key, nonce, part, chunkPlace(place, id, index, nonces.length));
  });
  padded.fill(0);
  return { secret: { id, key, digest: digestOf(chunks), size: plaintext.length }, chunks };
};

/**
 * The file sealed for this entry, always under a fresh ID and key: a file never changes in place,
 * so no chunk of an earlier state fits a later one
 */
export const sealAttachment = (plaintext: Uint8Array, place: AttachmentPlace) =>
  sealAttachmentWith(
    {
      id: randomBytes(ATTACHMENT_ID_LENGTH),
      key: randomBytes(KEY_LENGTH),
      nonces: Array.from({ length: attachmentChunks(plaintext.length) }, () =>
        randomBytes(NONCE_LENGTH),
      ),
    },
    plaintext,
    place,
  );

/** Whether these are as many chunks, each as long, as a file of this size has once padded */
const fits = (size: number, chunks: readonly Uint8Array[]) =>
  Number.isSafeInteger(size) &&
  size >= 0 &&
  chunks.length === attachmentChunks(size) &&
  chunks.every((chunk, index) => {
    const rest = attachmentLength(size) - index * ATTACHMENT_CHUNK_LENGTH;
    return chunk.length === Math.min(rest, ATTACHMENT_CHUNK_LENGTH) + ATTACHMENT_CHUNK_OVERHEAD;
  });

/**
 * The whole file, or an error and no byte of it: the plaintext leaves this function only once every
 * chunk has passed and all that follows the file is zero. Memory is taken only for a length the
 * chunks at hand really have. The copies made on the way are overwritten, on an error the file too.
 */
export const openAttachment = (
  secret: AttachmentSecret,
  place: AttachmentPlace,
  chunks: readonly Uint8Array[],
): Result<Uint8Array, AttachmentOpenError> => {
  if (!fits(secret.size, chunks)) return err("wrong-size");
  if (!constantTimeEqual(digestOf(chunks), secret.digest)) return err("wrong-digest");
  const padded = new Uint8Array(attachmentLength(secret.size));
  const refuse = (error: AttachmentOpenError) => {
    padded.fill(0);
    return err(error);
  };
  for (const [index, chunk] of chunks.entries()) {
    const opened = open(secret.key, chunk, chunkPlace(place, secret.id, index, chunks.length));
    if (!opened.ok) return refuse("not-authentic");
    padded.set(opened.value, index * ATTACHMENT_CHUNK_LENGTH);
    opened.value.fill(0);
  }
  if (padded.subarray(secret.size).some((byte) => byte !== 0)) return refuse("wrong-padding");
  return ok(padded.subarray(0, secret.size));
};
