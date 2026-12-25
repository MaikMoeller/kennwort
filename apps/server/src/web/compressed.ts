/**
 * The app's files as they go over the wire (issue #339): text as gzip for whoever takes it, and an
 * ETag, so a file asked for again costs an empty 304. Each file is read and compressed once and
 * then answered from memory; a build is a few megabytes and never changes in the image. Only the
 * build comes through here, public and the same for everyone; the server's own answers stay
 * uncompressed, since the length of a compressed one can give away a secret in it (BREACH).
 */
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";
import { constants, gzip } from "node:zlib";

/** Fonts and pictures are compressed already */
const TEXT = /\.(?:html|js|css|json|webmanifest|svg|sig)$/;

type Bytes = Uint8Array<ArrayBuffer>;
/** The file's hash, and its bytes as gzip where that makes it smaller */
type Read = { hash: string; packed: Bytes | undefined };
/** What is sent of a file, and the ETag that names exactly these bytes */
export type Sent = { etag: string; vary: boolean; packed: Bytes | undefined };

const compress = promisify(gzip);

const read = async (file: string): Promise<Read> => {
  const bytes = await Bun.file(file).bytes();
  const hash = createHash("sha256").update(bytes).digest("base64url");
  if (!TEXT.test(file)) return { hash, packed: undefined };
  const packed = new Uint8Array(await compress(bytes, { level: constants.Z_BEST_COMPRESSION }));
  return { hash, packed: packed.length < bytes.length ? packed : undefined };
};

/** Whether an Accept-Encoding takes gzip: named, or by `*`, and not with a weight of 0 */
export const takesGzip = (header: string | undefined) => {
  const weights = new Map(
    (header ?? "").split(",").map((part) => {
      const [name = "", ...parameters] = part.split(";").map((text) => text.trim().toLowerCase());
      const q = parameters.find((text) => text.startsWith("q="));
      return [name, q === undefined ? 1 : Number(q.slice(2))] as const;
    }),
  );
  return (weights.get("gzip") ?? weights.get("*") ?? 0) > 0;
};

/** Whether If-None-Match names what would be sent; a proxy may have marked the tag as weak */
export const isKnown = (header: string | undefined, etag: string) =>
  (header ?? "")
    .split(",")
    .map((tag) => tag.trim().replace(/^W\//, ""))
    .some((tag) => tag === etag || tag === "*");

/** Gives what to send of a file; the reads are kept until the file is another one */
export const createSender = () => {
  const reads = new Map<string, { stamp: string; read: Promise<Read> }>();
  const readOnce = async (file: string) => {
    const { ino, size, mtimeMs, ctimeMs } = await stat(file);
    const stamp = [ino, size, mtimeMs, ctimeMs].join();
    const kept = reads.get(file);
    if (kept?.stamp === stamp) return kept.read;
    const fresh = read(file);
    reads.set(file, { stamp, read: fresh });
    // A read that failed is not kept: the next request tries again
    fresh.catch(() => reads.delete(file));
    return fresh;
  };
  return async (file: string, acceptEncoding: string | undefined): Promise<Sent> => {
    const { hash, packed } = await readOnce(file);
    const gzipped = packed !== undefined && takesGzip(acceptEncoding);
    return {
      etag: gzipped ? `"${hash}-gzip"` : `"${hash}"`,
      vary: packed !== undefined,
      packed: gzipped ? packed : undefined,
    };
  };
};
