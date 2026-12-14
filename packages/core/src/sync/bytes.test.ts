import { describe, expect, it } from "vitest";
import { bytes, bytesUpTo, encodeBytes, MAX_FIELD_BYTES } from "./bytes.ts";

describe("bytes on the wire", () => {
  it("round-trip through base64url without padding", () => {
    for (const length of [0, 1, 2, 3, 16, 65]) {
      const value = Uint8Array.from({ length }, (_, i) => (i * 37 + 251) & 0xff);
      const text = encodeBytes(value);
      expect(text).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(bytes().parse(text)).toEqual(value);
    }
    expect(encodeBytes(Uint8Array.of(0xfb, 0xff))).toBe("-_8");
  });

  it("names what is wrong", () => {
    const issue = (schema: ReturnType<typeof bytes>, text: string) =>
      schema.safeParse(text).error?.issues[0];
    expect(issue(bytes(), "A")).toMatchObject({ code: "custom", message: "not base64url" });
    expect(issue(bytes(16), "AAAA")).toMatchObject({
      code: "custom",
      message: "expected 16 bytes",
    });
    expect(bytes(3).safeParse("AAAA").success).toBe(true);
    expect(bytes().safeParse("a=").success).toBe(false);
  });

  // #181: String.fromCharCode(...bytes) threw a RangeError from about 640 KB
  it("round-trip values of any size, across the chunks they are encoded in", () => {
    for (const length of [0x7fff, 0x8000, 0x8001, 0x10000, 700_000, MAX_FIELD_BYTES]) {
      const value = Uint8Array.from({ length }, (_, i) => (i * 37 + 251) & 0xff);
      const text = encodeBytes(value);
      expect(text.length).toBe(Math.ceil((length * 4) / 3));
      expect(bytes().parse(text)).toEqual(value);
    }
  });

  it("encodes like the platform's base64 does", () => {
    const value = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 131 + 17) & 0xff);
    expect(encodeBytes(value)).toBe(Buffer.from(value).toString("base64url"));
  });

  it("attack: refuses text over the limit as too big, before any of it is decoded", () => {
    const issues = (schema: ReturnType<typeof bytes>, text: string) =>
      schema.safeParse(text).error?.issues.map((issue) => issue.code);
    expect(bytes().safeParse("A".repeat(Math.ceil((MAX_FIELD_BYTES * 4) / 3))).success).toBe(true);
    expect(issues(bytes(), "A".repeat(Math.ceil((MAX_FIELD_BYTES * 4) / 3) + 1))).toEqual([
      "too_big",
    ]);
    // Broken text over the limit is told as too big only: the pattern is not run over it
    expect(issues(bytes(), "=".repeat(2 * MAX_FIELD_BYTES))).toEqual(["too_big"]);
    expect(MAX_FIELD_BYTES).toBe(1024 * 1024);
  });

  it("takes a limit of its own, to the byte", () => {
    for (const max of [3, 4, 5, 6]) {
      expect(bytesUpTo(max).parse(encodeBytes(new Uint8Array(max)))).toEqual(new Uint8Array(max));
      expect(bytesUpTo(max).safeParse(encodeBytes(new Uint8Array(max + 1))).success).toBe(false);
      expect(bytesUpTo(max).safeParse("").success).toBe(true);
    }
    expect(bytesUpTo(4).safeParse("A").error?.issues[0]).toMatchObject({
      message: "not base64url",
    });
  });

  it("of an exact length refuses longer text as too big", () => {
    expect(bytes(16).safeParse("A".repeat(22)).success).toBe(true);
    expect(bytes(16).safeParse("A".repeat(23)).error?.issues[0]?.code).toBe("too_big");
    expect(bytes(0).safeParse("").success).toBe(true);
    expect(bytes(0).safeParse("AA").error?.issues[0]?.code).toBe("too_big");
  });
});
