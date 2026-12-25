import { describe, expect, it } from "vitest";
import { gunzip } from "./gunzip.ts";

describe("gunzip", () => {
  it("unpacks and stops past the limit", async () => {
    const { gzipSync } = await import("node:zlib");
    const packed = new Uint8Array(gzipSync(new Uint8Array(1000).fill(7)));
    const out = await gunzip(packed, 1000);
    expect(out.ok && out.value).toEqual(new Uint8Array(1000).fill(7));
    expect(await gunzip(packed, 999)).toEqual({ ok: false, error: "too-large" });
    expect(await gunzip(new Uint8Array(0), 10)).toEqual({ ok: false, error: "bad-kdbx" });
    expect(await gunzip(Uint8Array.of(1, 2, 3), 10)).toEqual({ ok: false, error: "bad-kdbx" });
  });

  it("stops past the limit without a stray rejection when junk follows the gzip data", async () => {
    // Node 24's DecompressionStream rejects a cancel when junk follows the stream's end
    // (ERR_TRAILING_JUNK_AFTER_STREAM_END); left unhandled, that would crash a server
    const { gzipSync } = await import("node:zlib");
    const packed = new Uint8Array([...gzipSync(new Uint8Array(1000).fill(7)), 1, 2, 3]);
    const stray: unknown[] = [];
    const listener = (reason: unknown) => stray.push(reason);
    process.on("unhandledRejection", listener);
    try {
      // Which error comes first is zlib's: Node 24 hands out the 1000 bytes before it reports the
      // junk (too-large), Node 22 reads the junk as a broken second gzip member and fails before
      // any output (Z_DATA_ERROR, bad-kdbx). The data stays this small so that on Node 24 the
      // output and the junk land in one zlib call, the case where a cancel rejected
      const result = await gunzip(packed, 1);
      expect(result.ok ? "ok" : result.error).toMatch(/^(too-large|bad-kdbx)$/);
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      process.off("unhandledRejection", listener);
    }
    expect(stray).toEqual([]);
  });
});
