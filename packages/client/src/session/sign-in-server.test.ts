// P-02: every client signs for the server it is connected to, and says what is wrong with the
// server instead of blaming the passphrase
import { ANSWER_VERSION, encodeBytes, type SignInResult } from "@kennwort/core";
import { passphraseKeysWith } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { createApi } from "./api.ts";
import { serverFetch } from "./server-fetch.ts";
import { signInAndUnlock } from "./unlock.ts";

const SERVER = "https://kennwort.weber-haustechnik.test";
const accountId = new Uint8Array(16).fill(1);
const secretKey = new Uint8Array(16).fill(2);
const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);

/** A server that answers the challenge as this version and the signature with this answer */
const connected = (version: number | undefined, status: number, json: unknown) => {
  const sent: { url: string; server: unknown }[] = [];
  const api = createApi(
    serverFetch(SERVER, async (input, init) => {
      const body = JSON.parse(String(init?.body)) as { server?: unknown };
      sent.push({ url: String(input), server: body.server });
      if (!String(input).endsWith("/challenge")) return Response.json(json, { status });
      return Response.json({
        challengeId: "c1",
        challenge: encodeBytes(new Uint8Array(32)),
        accountSalt: encodeBytes(new Uint8Array(16)),
        // What it calls itself counts for nothing
        server: "https://evil.example",
        version,
      });
    }),
    SERVER,
  );
  return { api, sent };
};
const unlock = (api: ReturnType<typeof createApi>) =>
  signInAndUnlock(api, accountId, "Heizung Wasser Licht", secretKey, quick);

describe("signing in at the connected server", () => {
  it("names the address the requests go to, whatever the server says", async () => {
    const { api, sent } = connected(ANSWER_VERSION, 409, { error: "other-address" });
    expect(await unlock(api)).toEqual({ ok: false, error: "other-address" });
    expect(sent).toEqual([
      { url: `${SERVER}/auth/login-key/challenge`, server: undefined },
      { url: `${SERVER}/auth/login-key/verify`, server: SERVER },
    ]);
  });

  it("says that the server is too old, in every way to sign in, and signs nothing", async () => {
    const { api, sent } = connected(undefined, 200, { token: "t" });
    expect(await unlock(api)).toEqual({ ok: false, error: "server-outdated" });
    const refused: SignInResult = { ok: false, error: "server-outdated" };
    expect(await api.signInWithLoginKey(accountId, new Uint8Array(32))).toEqual(refused);
    expect(await api.signInWithRecovery(accountId, new Uint8Array(32))).toEqual(refused);
    expect(sent.every(({ url }) => url.endsWith("/challenge"))).toBe(true);
  });

  it("still names a wrong passphrase as one", async () => {
    const { api } = connected(ANSWER_VERSION, 401, { error: "denied" });
    expect(await unlock(api)).toEqual({ ok: false, error: "wrong-passphrase" });
  });
});
