import { describe, expect, it, vi } from "vitest";

// K-504: the export's plaintext bytes are overwritten once sealed or read, so no copy of every
// secret waits in memory for the garbage collector (strings JavaScript cannot wipe)
const seen = vi.hoisted(() => ({ sealed: [] as Uint8Array[], opened: [] as Uint8Array[] }));
vi.mock("@kennwort/crypto", async (original) => {
  const real = await original<typeof import("@kennwort/crypto")>();
  return {
    ...real,
    sealExport: async (passphrase: string, plain: Uint8Array) => {
      seen.sealed.push(plain);
      return real.sealExportWith(
        { m: 8, t: 1, p: 1 },
        passphrase,
        new Uint8Array(16),
        new Uint8Array(24),
        plain.slice(),
      );
    },
    openExportWith: async (...args: Parameters<typeof real.openExportWith>) => {
      const opened = await real.openExportWith(...args);
      if (opened.ok) seen.opened.push(opened.value);
      return opened;
    },
  };
});

const { unlockKennwortExportWith, writeKennwortExport } = await import("./kennwort-json.ts");

describe("plaintext in memory", () => {
  it("zeroes the payload's bytes after sealing and after opening", async () => {
    const file = await writeKennwortExport("Kessel", { version: 1, exportedAt: 0, vaults: [] });
    expect(seen.sealed).toHaveLength(1);
    expect(seen.sealed[0]?.length).toBeGreaterThan(10);
    expect(seen.sealed[0]?.every((byte) => byte === 0)).toBe(true);
    const read = await unlockKennwortExportWith({ m: 8, t: 1, p: 1 }, file, "Kessel");
    expect(read).toEqual({ ok: true, value: [] });
    expect(seen.opened[0]?.length).toBeGreaterThan(10);
    expect(seen.opened[0]?.every((byte) => byte === 0)).toBe(true);
  });
});

// The export with files (F-18, #195) alike
describe("the index of an export with files in memory", () => {
  it("is zeroed after sealing and after opening", async () => {
    const { archiveKeyWith } = await import("@kennwort/crypto/export-archive");
    const { openArchive, writeArchiveIndex } = await import("./archive.ts");
    const key = await archiveKeyWith({ m: 8, t: 1, p: 1 }, "Kessel", new Uint8Array(16));
    const encode = vi.spyOn(TextEncoder.prototype, "encode");
    const decode = vi.spyOn(TextDecoder.prototype, "decode");
    const file = writeArchiveIndex(key, { version: 1, exportedAt: 0, vaults: [] }, []);
    const written = encode.mock.results[0]?.value as Uint8Array;
    const source = { size: file.length, read: async (a: number, b: number) => file.slice(a, b) };
    expect((await openArchive(source, "Kessel", { m: 8, t: 1, p: 1 })).ok).toBe(true);
    const read = decode.mock.calls[0]?.[0] as Uint8Array;
    encode.mockRestore();
    decode.mockRestore();
    for (const bytes of [written, read]) {
      expect(bytes.length).toBeGreaterThan(10);
      expect(bytes.every((byte) => byte === 0)).toBe(true);
    }
  });

  it("is zeroed when it is too large to be sealed", async () => {
    const { writeArchiveIndex } = await import("./archive.ts");
    const key = { salt: new Uint8Array(16), key: new Uint8Array(32) };
    const name = "x".repeat(64 * 1024 * 1024);
    const encode = vi.spyOn(TextEncoder.prototype, "encode");
    const write = () =>
      writeArchiveIndex(key, { version: 1, exportedAt: 0, vaults: [{ name, entries: [] }] }, []);
    expect(write).toThrow("export index too large");
    const written = encode.mock.results[0]?.value as Uint8Array;
    encode.mockRestore();
    expect(written.length).toBeGreaterThan(name.length);
    expect(written.findIndex((byte) => byte !== 0)).toBe(-1);
  });
});
