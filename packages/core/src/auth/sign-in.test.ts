import { passphraseKeysWith } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { bytes, encodeBytes } from "../sync/bytes.ts";
import { ANSWER_VERSION, checkAnswer } from "./answer.ts";
import {
  type Derive,
  loginKeyPair,
  type Post,
  postTo,
  type SignInBody,
  signInWithPassphrase,
} from "./sign-in.ts";

const quick: Derive = (p, salt, key, account) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
const salt = new Uint8Array(16).fill(3);
const secretKey = new Uint8Array(16).fill(7);
const challenge = new Uint8Array(32).fill(5);

/** A server stand-in that checks the signature like apps/server does */
const anna = new Uint8Array(16).fill(0x20);
const SERVER = "https://kennwort.weber-haustechnik.test";
const max = new Uint8Array(16).fill(0x30);

const server = (
  accountId: Uint8Array,
  passphrase: string,
  verifyStatus?: number,
  token = "session-token",
): Post => {
  const { publicKey } = loginKeyPair(passphrase, salt, secretKey, accountId, quick);
  return postTo(SERVER, async (path, body) => {
    if (path === "/auth/login-key/challenge")
      return {
        status: 200,
        json: {
          challengeId: "c1",
          challenge: encodeBytes(challenge),
          accountSalt: encodeBytes(salt),
          version: ANSWER_VERSION,
        },
      };
    if (path !== "/auth/login-key/verify") return { status: 404, json: {} };
    const { signature, server: signedFor } = body as { signature: string; server: string };
    const checked = checkAnswer(publicKey, SERVER, {
      way: "passphrase",
      signature: bytes(65).parse(signature),
      signedFor,
      accountId: encodeBytes(accountId),
      challenge,
    });
    if (verifyStatus) return { status: verifyStatus, json: { token } };
    if (checked === "other-address") return { status: 409, json: { error: checked, token } };
    return checked === "ok"
      ? { status: 200, json: { token } }
      : { status: 401, json: { error: "denied" } };
  });
};

describe("signInWithPassphrase", () => {
  it("answers the challenge with a signature for this server, account and challenge", async () => {
    expect(
      await signInWithPassphrase(server(anna, "richtig"), anna, "richtig", secretKey, quick),
    ).toEqual({
      ok: true,
      token: "session-token",
    });
  });

  it("is denied for another passphrase or account", async () => {
    expect(
      await signInWithPassphrase(server(anna, "richtig"), anna, "falsch", secretKey, quick),
    ).toEqual({
      ok: false,
      error: "denied",
    });
    expect(
      await signInWithPassphrase(server(anna, "richtig"), max, "richtig", secretKey, quick),
    ).toEqual({
      ok: false,
      error: "denied",
    });
  });

  it.each([
    [423, "locked"],
    [429, "too-many-requests"],
    [401, "denied"],
    [500, "unexpected"],
  ])("names a %i from the server as %s", async (status, error) => {
    expect(
      await signInWithPassphrase(
        server(anna, "richtig", status),
        anna,
        "richtig",
        secretKey,
        quick,
      ),
    ).toEqual({
      ok: false,
      error,
    });
  });

  it("refuses an answer without a token, or a challenge it cannot read", async () => {
    expect(
      await signInWithPassphrase(
        server(anna, "richtig", undefined, ""),
        anna,
        "richtig",
        secretKey,
        quick,
      ),
    ).toEqual({
      ok: false,
      error: "unexpected",
    });
    const brokenChallenge = postTo(SERVER, async () => ({
      status: 200,
      json: { challengeId: "c1", challenge: "AAAA", version: ANSWER_VERSION },
    }));
    expect(await signInWithPassphrase(brokenChallenge, anna, "richtig", secretKey, quick)).toEqual({
      ok: false,
      error: "unexpected",
    });
    const limited = postTo(SERVER, async (path) =>
      path === "/auth/login-key/challenge"
        ? {
            status: 429,
            json: {
              challengeId: "c1",
              challenge: encodeBytes(challenge),
              accountSalt: encodeBytes(salt),
              version: ANSWER_VERSION,
            },
          }
        : { status: 200, json: { token: "session-token" } },
    );
    expect(await signInWithPassphrase(limited, anna, "richtig", secretKey, quick)).toEqual({
      ok: false,
      error: "too-many-requests",
    });
  });

  it("sends the account ID first and then only the challenge ID, signature and server", async () => {
    const sent: unknown[] = [];
    const post = server(anna, "richtig");
    await signInWithPassphrase(
      postTo(SERVER, async (path, body) => {
        sent.push([path, body]);
        return post(path, body);
      }),
      anna,
      "richtig",
      secretKey,
      quick,
    );
    expect(sent[0]).toEqual([
      "/auth/login-key/challenge",
      { accountId: encodeBytes(anna), way: "passphrase" },
    ]);
    expect(Object.keys((sent[1] as [string, object])[1]).sort()).toEqual([
      "challengeId",
      "server",
      "signature",
    ]);
  });
});

/** Everything a device sent to a server at this address, which answers as `like` does */
const recorded = (address: string, like: (path: string, body: SignInBody) => ReturnType<Post>) => {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const post = postTo(address, async (path, body) => {
    sent.push({ path, body: body as Record<string, unknown> });
    return like(path, body);
  });
  return { post, sent };
};

describe("which server the device signs for", () => {
  it("attack: a foreign server passes the challenge on and gets nothing the genuine one takes", async () => {
    const genuine = server(anna, "richtig");
    const foreign = recorded("https://evil.example", async (path, body) => {
      const answer = await genuine(path, body);
      // It says that it were the genuine one, in every way it could
      return { ...answer, json: { ...(answer.json as object), server: SERVER, origin: SERVER } };
    });
    const signIn = (post: Post) => signInWithPassphrase(post, anna, "richtig", secretKey, quick);
    expect(await signIn(foreign.post)).toEqual({ ok: false, error: "other-address" });
    const passedOn = foreign.sent.at(-1)?.body;
    expect(passedOn?.server).toBe("https://evil.example");
    const relabelled = await genuine("/auth/login-key/verify", {
      challengeId: String(passedOn?.challengeId),
      signature: String(passedOn?.signature),
      server: SERVER,
    });
    expect(relabelled.status).toBe(401);
  });

  it("signs for the one spelling of the address it was given", async () => {
    const like = server(anna, "richtig");
    const typed = recorded("HTTPS://Kennwort.Weber-Haustechnik.test:443/", like);
    expect((await signInWithPassphrase(typed.post, anna, "richtig", secretKey, quick)).ok).toBe(
      true,
    );
    expect(typed.sent.at(-1)?.body.server).toBe(SERVER);
  });

  it("asks nothing of something that is no server's address", async () => {
    const none = recorded("null", server(anna, "richtig"));
    expect(await signInWithPassphrase(none.post, anna, "richtig", secretKey, quick)).toEqual({
      ok: false,
      error: "unexpected",
    });
    expect(none.sent).toEqual([]);
  });

  it.each([undefined, 1, 3])(
    "attack: a server that names version %s gets no signature, in no older form either",
    async (version) => {
      const like = server(anna, "richtig");
      const old = recorded(SERVER, async (path, body) => {
        const answer = await like(path, body);
        return { ...answer, json: { ...(answer.json as object), version } };
      });
      expect(await signInWithPassphrase(old.post, anna, "richtig", secretKey, quick)).toEqual({
        ok: false,
        error: "server-outdated",
      });
      expect(old.sent.map(({ path }) => path)).toEqual(["/auth/login-key/challenge"]);
    },
  );
});

describe("loginKeyPair", () => {
  it("is the Ed25519 key of F-05's login key, bound to the account", () => {
    const keys = loginKeyPair("richtig", salt, secretKey, anna, quick);
    expect(keys.publicKey).toEqual(loginKeyPair("richtig", salt, secretKey, anna, quick).publicKey);
    expect(keys.publicKey).not.toEqual(
      loginKeyPair("richtig", salt, secretKey, max, quick).publicKey,
    );
  });
});
