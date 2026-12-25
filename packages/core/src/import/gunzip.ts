/** gzip as KeePass packs a database and the files in its XML export (K-502 Teil 3, #195) */
import type { Result } from "@kennwort/crypto";
import { err, ok } from "../result.ts";
import { joinBytes } from "./kdbx-payload.ts";

/** What the reader still gives, up to `left` bytes, one chunk after the other */
const readUpTo = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  left: number,
  chunks: Uint8Array[] = [],
): Promise<Result<Uint8Array[], "bad-kdbx" | "too-large">> => {
  const chunk = await reader.read().catch(() => undefined);
  if (!chunk) return err("bad-kdbx");
  if (chunk.done) return ok(chunks);
  chunks.push(chunk.value);
  const rest = left - chunk.value.length;
  // Stopped by no longer reading: backpressure halts the inflater. A cancel would reject on
  // Node 24 when junk follows the stream's end (ERR_TRAILING_JUNK_AFTER_STREAM_END), unhandled
  return rest < 0 ? err("too-large") : readUpTo(reader, rest, chunks);
};

/** gzip unpacked with the platform, stopped as soon as it gives more than `max` bytes */
export const gunzip = async (
  packed: Uint8Array,
  max: number,
): Promise<Result<Uint8Array, "bad-kdbx" | "too-large">> => {
  const stream = new Blob([packed as Uint8Array<ArrayBuffer>]).stream();
  const reader = stream.pipeThrough(new DecompressionStream("gzip")).getReader();
  const chunks = await readUpTo(reader, max);
  return chunks.ok ? ok(joinBytes(chunks.value)) : chunks;
};
