// #277: the four commands of the plugin, and that nothing unexpected from it counts as an answer
import { describe, expect, it } from "vitest";
import { nativeBiometric } from "./biometric-native.ts";

const answering = (answer: unknown) => {
  const calls: { command: string; args: unknown }[] = [];
  const invoke = async <T>(command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    if (answer instanceof Error) throw answer;
    return answer as T;
  };
  return { native: nativeBiometric(invoke), calls };
};
const prompt = { title: "Kennwort entsperren", cancel: "Passphrase verwenden" };
const aad = Uint8Array.of(1, 2);
const data = Uint8Array.of(3, 4, 5);

describe("the Keystore plugin's bridge", () => {
  it("sends account, bytes as base64url and the dialog's words", async () => {
    const { native, calls } = answering({ data: "AwQF" });
    expect(await native.seal("a", aad, data, prompt)).toEqual({ ok: true, value: data });
    expect(await native.open("a", aad, data, prompt)).toEqual({ ok: true, value: data });
    await native.drop("a");
    const request = { account: "a", aad: "AQI", data: "AwQF", ...prompt };
    expect(calls).toEqual([
      { command: "biometric_seal", args: { request } },
      { command: "biometric_open", args: { request } },
      { command: "biometric_drop", args: { account: "a" } },
    ]);
  });

  it("reads the status, and nothing from a malformed one", async () => {
    const status = { usable: "ready", key: "valid", boot: 7, elapsed: 5000 };
    expect(await answering(status).native.status("a")).toEqual(status);
    for (const wrong of [
      null,
      {},
      { ...status, usable: "yes" },
      { ...status, key: true },
      { ...status, boot: -1 },
      { ...status, elapsed: 1.5 },
      { ...status, elapsed: "5000" },
    ])
      expect(await answering(wrong).native.status("a")).toBeUndefined();
  });

  it("knows the plugin's errors; anything else has failed", async () => {
    for (const error of ["cancelled", "locked-out", "invalidated", "failed"])
      expect(await answering({ error }).native.open("a", aad, data, prompt)).toEqual({
        ok: false,
        error,
      });
    for (const wrong of [null, {}, { data: "" }, { data: "!" }, { error: "ok" }])
      expect(await answering(wrong).native.open("a", aad, data, prompt)).toEqual({
        ok: false,
        error: "failed",
      });
  });

  it("fails quietly where there is no plugin", async () => {
    const { native } = answering(new Error("unsupported"));
    expect(await native.status("a")).toBeUndefined();
    expect(await native.seal("a", aad, data, prompt)).toEqual({ ok: false, error: "failed" });
    expect(await native.drop("a")).toBeUndefined();
  });
});
