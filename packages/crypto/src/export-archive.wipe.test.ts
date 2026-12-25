import { describe, expect, it, vi } from "vitest";

// F-18: the key that opens an export's index is overwritten once it was used, whether it fits or
// not; the caller never sees it
const seen = vi.hoisted(() => ({ keys: [] as { key: Uint8Array; before: Uint8Array }[] }));
vi.mock("./box.ts", async (original) => {
  const real = await original<typeof import("./box.ts")>();
  return {
    ...real,
    open: (...args: Parameters<typeof real.open>) => {
      seen.keys.push({ key: args[0], before: args[0].slice() });
      return real.open(...args);
    },
  };
});

const { ARCHIVE_HEAD_LENGTH, archiveKeyWith, openArchiveIndexWith, sealArchiveIndex } =
  await import("./export-archive.ts");

describe("the key that opens an index", () => {
  it("is overwritten after use, with the right passphrase and with a wrong one", async () => {
    const cheap = { m: 8, t: 1, p: 1 };
    const salt = new Uint8Array(16).fill(7);
    const made = await archiveKeyWith(cheap, "Kessel", salt);
    const index = sealArchiveIndex(made, new Uint8Array(5)).subarray(ARCHIVE_HEAD_LENGTH);
    expect((await openArchiveIndexWith(cheap, "Kessel", salt, index)).ok).toBe(true);
    expect((await openArchiveIndexWith(cheap, "Kesse1", salt, index)).ok).toBe(false);
    expect(seen.keys).toHaveLength(2);
    expect(seen.keys[0]?.before).toEqual(made.key);
    for (const { key } of seen.keys) expect(key).toEqual(new Uint8Array(32));
  });
});
