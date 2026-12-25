import { describe, expect, it } from "vitest";
import { fromBase64 } from "./base64.ts";

describe("Base64 as KeePass writes it", () => {
  it("reads padded standard Base64", () => {
    expect(fromBase64("V2ViZXI=")).toEqual(new TextEncoder().encode("Weber"));
    expect(fromBase64("SGF1cw==")).toEqual(new TextEncoder().encode("Haus"));
    expect(fromBase64("TWF4")).toEqual(new TextEncoder().encode("Max"));
    expect(fromBase64("+/+/")).toEqual(Uint8Array.of(0xfb, 0xff, 0xbf));
    expect(fromBase64("")).toEqual(new Uint8Array());
  });

  it("reads a text of many MiB (#195)", () => {
    const bytes = new Uint8Array(12 * 1024 * 1024).fill(77);
    expect(fromBase64(Buffer.from(bytes).toString("base64"))?.length).toBe(bytes.length);
  }, 30_000);

  it("refuses what atob would let through", () => {
    for (const text of [
      "V2ViZXI",
      "TWF 4",
      "-_-_",
      "TWF4=",
      "T===",
      "TWF4\n",
      "=",
      "==",
      "====",
      "TW=4",
      "TWF=TWF4",
      "TWF4TWFä",
    ]) {
      expect([text, fromBase64(text)]).toEqual([text, undefined]);
    }
  });
});
