import { describe, expect, it, vi } from "vitest";

// F-17: a refused content hands out no AK, so the copy taken out of it is overwritten here; the
// caller only knows the bytes it opened (AGENTS.md "Nie")
const seen = vi.hoisted(() => ({ parts: [] as Uint8Array[] }));
vi.mock("@kennwort/crypto", async (original) => {
  const real = await original<typeof import("@kennwort/crypto")>();
  return {
    ...real,
    decode: (...args: Parameters<typeof real.decode>) => {
      const parts = real.decode(...args);
      if (parts.ok) seen.parts = parts.value as Uint8Array[];
      return parts;
    },
  };
});

const { encode } = await import("@kennwort/crypto");
const { readBiometricPlain } = await import("./biometric-box.ts");

const key = new Uint8Array(32).fill(7);
const name = new Uint8Array(32).fill(8);

describe("AK read out of an opened biometric box", () => {
  it("is overwritten when the rest of the content is refused", () => {
    expect(readBiometricPlain(encode(key, "", name))).toEqual({ ok: false, error: "malformed" });
    expect(seen.parts[0]).toEqual(new Uint8Array(32));
  });

  it("is handed out untouched when the content holds", () => {
    const read = readBiometricPlain(encode(key, "t", name));
    expect(read.ok && read.value.accountKey).toBe(seen.parts[0]);
    expect(read.ok && read.value.accountKey).toEqual(key);
  });
});
