import { createDecipheriv } from "node:crypto";
import { encode } from "@kennwort/crypto";
import vectors from "@kennwort/crypto/vectors/biometric-box-v1.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import { encodeBytes } from "../sync/bytes.ts";
import {
  biometricAad,
  biometricBox,
  biometricPlain,
  readBiometricPlain,
  sealedOfBox,
} from "./biometric-box.ts";

const fromHex = (text: string) => new Uint8Array(Buffer.from(text, "hex"));
const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

// F-17 v1, computed with node:crypto (packages/crypto/vectors/generate-biometric-box.ts)
describe.each(vectors.boxes)("F-17 biometric box vector: $name", (vector) => {
  const accountKey = fromHex(vector.accountKey);
  const place = {
    accountId: fromHex(vector.accountId),
    deviceId: vector.deviceId,
    boot: vector.boot,
    typed: vector.typed,
  };

  it("binds the box to account, device and time with the same bytes", () => {
    expect(hex(biometricAad(place))).toBe(vector.aad);
  });

  it("seals the same content", () => {
    const plain = biometricPlain(accountKey, vector.token, fromHex(vector.wrapped));
    expect(hex(plain)).toBe(vector.plain);
  });

  it("reads the content of the opened box", () => {
    const sealed = sealedOfBox(fromHex(vector.box));
    if (!sealed.ok) throw new Error(sealed.error);
    expect(hex(biometricBox(sealed.value))).toBe(vector.box);
    const decipher = createDecipheriv("aes-256-gcm", fromHex(vector.key), sealed.value.slice(0, 12))
      .setAAD(biometricAad(place))
      .setAuthTag(sealed.value.slice(-16));
    const plain = Buffer.concat([decipher.update(sealed.value.slice(12, -16)), decipher.final()]);
    const { token, passphraseBox } = vector;
    expect(readBiometricPlain(new Uint8Array(plain))).toEqual({
      ok: true,
      value: { accountKey, token, passphraseBox },
    });
  });
});

describe("a biometric box that is none (F-17)", () => {
  const key = new Uint8Array(32).fill(7);
  const name = new Uint8Array(32).fill(8);

  it("refuses another version and a box too short to hold anything", () => {
    const box = biometricBox(new Uint8Array(29).fill(2));
    expect(sealedOfBox(box)).toEqual({ ok: true, value: new Uint8Array(29).fill(2) });
    expect(sealedOfBox(Uint8Array.of(2, ...box.slice(1)))).toEqual({
      ok: false,
      error: "unknown-version",
    });
    expect(sealedOfBox(new Uint8Array())).toEqual({ ok: false, error: "unknown-version" });
    expect(sealedOfBox(box.slice(0, 29))).toEqual({ ok: false, error: "malformed" });
  });

  it("never seals an overwritten AK", () => {
    expect(() => biometricPlain(new Uint8Array(32), "t", new Uint8Array(73))).toThrow(
      "account key is overwritten",
    );
  });

  it.each([
    ["no parts", Uint8Array.of(1, 2)],
    ["two parts", encode(key, "t")],
    ["four parts", encode(key, "t", name, "x")],
    ["a short AK", encode(key.slice(1), "t", name)],
    ["no token", encode(key, "", name)],
    ["a short name", encode(key, "t", name.slice(1))],
  ])("refuses a content with %s", (_what, plain) => {
    expect(readBiometricPlain(plain)).toEqual({ ok: false, error: "malformed" });
  });

  it("hands out copies, so the caller can overwrite the opened bytes", () => {
    const plain = encode(key, "t", name);
    const read = readBiometricPlain(plain);
    plain.fill(0);
    expect(read).toEqual({
      ok: true,
      value: { accountKey: key, token: "t", passphraseBox: encodeBytes(name) },
    });
  });
});
