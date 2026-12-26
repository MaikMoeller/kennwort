import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { deviceCode, deviceEntryCode, deviceFingerprint } from "./device.ts";
import { bundleFingerprint, recoveryFingerprint } from "./fingerprint.ts";
import { hex } from "./test-helpers.ts";

// P-04: the vectors below were computed with SHA-512/256 from node:crypto over enc() of the inputs
const pk = new Uint8Array(1216).fill(7);

describe("deviceFingerprint", () => {
  it("matches the vector and differs from the other fingerprints of the same key", () => {
    expect(hex(deviceFingerprint(pk))).toBe(
      "698828bd5418ddaf6f00dce462cb8ac7abab78f43dd6aefd5cb4996aeabf8d1f",
    );
    expect(hex(deviceFingerprint(pk))).not.toBe(hex(recoveryFingerprint(pk)));
    expect(hex(deviceFingerprint(pk))).not.toBe(hex(bundleFingerprint(pk, new Uint8Array(32))));
  });
});

describe("deviceCode", () => {
  it("matches the vectors, leading zeros included", () => {
    expect(deviceCode(pk, new Uint8Array(100).fill(9))).toBe("620851");
    expect(deviceCode(pk, new Uint8Array([8]))).toBe("037768");
  });

  it("is always six digits and changes with the key or the package", () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 64 }),
        fc.uint8Array({ minLength: 1, maxLength: 64 }),
        (key, pkg) => {
          expect(deviceCode(key, pkg)).toMatch(/^\d{6}$/);
        },
      ),
      { numRuns: 200 },
    );
    const base = deviceCode(pk, new Uint8Array([1, 2, 3]));
    expect(deviceCode(pk, new Uint8Array([1, 2, 4]))).not.toBe(base);
    expect(deviceCode(new Uint8Array(1216).fill(8), new Uint8Array([1, 2, 3]))).not.toBe(base);
  });
});

describe("deviceEntryCode", () => {
  const ID = "AbC_-123";
  const server = "https://kennwort.example.de";
  const secret = (byte: number) => new Uint8Array(32).fill(byte);

  it("matches the vectors, leading zeros included", () => {
    expect(deviceEntryCode(pk, secret(0), server, ID)).toBe("XMQD87D75YNG");
    expect(deviceEntryCode(pk, secret(1), server, ID)).toBe("PVC2WBP5NJMN");
    expect(deviceEntryCode(pk, secret(59), server, ID)).toBe("06S374D0DPCZ");
  });

  it("is twelve digits of Base32, changes with the key, the secret, the server or the ID, and is not the comparison code", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }), fc.uint8Array({ maxLength: 64 }), (key, r) => {
        expect(deviceEntryCode(key, r, server, ID)).toMatch(/^[0-9A-HJKMNP-TV-Z]{12}$/);
      }),
      { numRuns: 200 },
    );
    const base = deviceEntryCode(pk, secret(0), server, ID);
    expect(deviceEntryCode(pk, secret(2), server, ID)).not.toBe(base);
    expect(deviceEntryCode(new Uint8Array(1216).fill(8), secret(0), server, ID)).not.toBe(base);
    expect(deviceEntryCode(pk, secret(0), "https://evil.example", ID)).not.toBe(base);
    expect(deviceEntryCode(pk, secret(0), server, "AbC_-124")).not.toBe(base);
    // Its own label: the same bytes as a package give another code
    expect(deviceCode(pk, secret(0))).not.toBe(base);
  });
});
