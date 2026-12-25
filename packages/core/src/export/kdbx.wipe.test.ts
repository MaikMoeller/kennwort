import { describe, expect, it, vi } from "vitest";

// #195: the unpacked database, passwords and files in plain text, is overwritten once encrypted
const seen = vi.hoisted(() => ({ plain: [] as Uint8Array[] }));
vi.mock("@kennwort/crypto", async (original) => {
  const real = await original<typeof import("@kennwort/crypto")>();
  return {
    ...real,
    kdbxEncrypt: (...args: Parameters<typeof real.kdbxEncrypt>) => {
      seen.plain.push(args[3]);
      return real.kdbxEncrypt(...args);
    },
  };
});

const { writeKdbx } = await import("./kdbx.ts");

describe("a KDBX export in memory", () => {
  it("is zeroed after it is encrypted, the caller's files are not", async () => {
    const bytes = new Uint8Array(5).fill(7);
    await writeKdbx([{ name: "Büro", entries: [] }], "Kessel Rohr", 0, {
      argon2: { memoryKiB: 8, iterations: 1, parallelism: 1 },
      random: (length) => new Uint8Array(length).fill(1),
      files: [{ vault: 0, entry: 0, name: "a", bytes }],
    });
    expect(seen.plain).toHaveLength(1);
    expect(seen.plain[0]?.length).toBeGreaterThan(100);
    expect(seen.plain[0]?.every((byte) => byte === 0)).toBe(true);
    expect(bytes).toEqual(new Uint8Array(5).fill(7));
  });
});
