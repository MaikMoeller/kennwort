import { ed25519KeyPair, recoveryLoginSeed } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { ANSWER_VERSION, checkAnswer } from "./answer.ts";
import { type Post, postTo, recoveryLoginKeyPair, signInWithRecoveryKey } from "./sign-in.ts";

// P-12: who forgot the passphrase signs in with the key the Recovery Key gives
const anna = new Uint8Array(16).fill(0x20);
const SERVER = "https://kennwort.weber-haustechnik.test";
const recoveryKey = new Uint8Array(32).fill(9);
const challenge = new Uint8Array(32).fill(5);

/** Checks like apps/server: the recovery way, its own purpose, the account's recovery key */
const server = (
  accountId: Uint8Array,
  key: Uint8Array,
  status?: number,
): { post: Post; sent: unknown[] } => {
  const { publicKey } = recoveryLoginKeyPair(key, accountId);
  const sent: unknown[] = [];
  const post = postTo(SERVER, async (path, body) => {
    sent.push([path, body]);
    if (path === "/auth/login-key/challenge")
      return {
        status: 200,
        json: {
          challengeId: "c1",
          challenge: encodeBytes(challenge),
          accountSalt: encodeBytes(new Uint8Array(16)),
          version: ANSWER_VERSION,
        },
      };
    const { signature, server: signedFor } = body as { signature: string; server: string };
    const checked = checkAnswer(publicKey, SERVER, {
      way: "recovery",
      signature: bytes(65).parse(signature),
      signedFor,
      accountId: encodeBytes(accountId),
      challenge,
    });
    if (status) return { status, json: {} };
    return checked === "ok"
      ? { status: 200, json: { token: "t" } }
      : { status: 401, json: { error: "denied" } };
  });
  return { post, sent };
};

describe("signInWithRecoveryKey", () => {
  it("asks for a recovery challenge and signs it with the Recovery Key's key", async () => {
    const { post, sent } = server(anna, recoveryKey);
    expect(await signInWithRecoveryKey(post, anna, recoveryKey)).toEqual({ ok: true, token: "t" });
    expect(sent[0]).toEqual([
      "/auth/login-key/challenge",
      { accountId: encodeBytes(anna), way: "recovery" },
    ]);
    expect(Object.keys((sent[1] as [string, object])[1]).sort()).toEqual([
      "challengeId",
      "server",
      "signature",
    ]);
  });

  it("is denied with another Recovery Key or for another account", async () => {
    expect(
      await signInWithRecoveryKey(server(anna, recoveryKey).post, anna, new Uint8Array(32).fill(8)),
    ).toEqual({
      ok: false,
      error: "denied",
    });
    expect(
      await signInWithRecoveryKey(
        server(anna, recoveryKey).post,
        new Uint8Array(16).fill(1),
        recoveryKey,
      ),
    ).toEqual({ ok: false, error: "denied" });
  });

  it("names the server's refusals", async () => {
    expect(
      await signInWithRecoveryKey(server(anna, recoveryKey, 423).post, anna, recoveryKey),
    ).toEqual({
      ok: false,
      error: "locked",
    });
  });
});

describe("the recovery key pair", () => {
  it("is the Ed25519 key of the recovery seed, bound to the account", () => {
    expect(recoveryLoginKeyPair(recoveryKey, anna)).toEqual(
      ed25519KeyPair(recoveryLoginSeed(recoveryKey, anna)),
    );
  });
});
