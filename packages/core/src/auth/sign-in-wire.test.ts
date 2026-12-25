import { describe, expect, it } from "vitest";
import { ChallengeAnswer, ChallengeRequest } from "../account/requests.ts";
import { around, b, needsAllOf, raw, refuses } from "../sync/test/wire-cases.ts";
import { ChallengeWire, TokenWire } from "./sign-in-wire.ts";

// P-02 on the wire, one schema for both sides (issue #169)
describe("the sign-in on the wire", () => {
  it("asks for a challenge, for the passphrase's key unless it says otherwise", () => {
    expect(ChallengeRequest.parse({ accountId: "a" })).toEqual({
      accountId: "a",
      way: "passphrase",
    });
    const body = { accountId: "x".repeat(64), way: "recovery" };
    expect(ChallengeRequest.parse(body)).toEqual(body);
    needsAllOf(ChallengeRequest, body, ["way"]);
    refuses(ChallengeRequest, body, { accountId: ["", "x".repeat(65)], way: ["delete", ""] });
    expect(ChallengeRequest.safeParse({ ...body, way: "passphrase" }).success).toBe(true);
  });

  it("gives a challenge of 32 bytes and the account's salt", () => {
    const answer = { challengeId: "c", challenge: b(32, 1), accountSalt: b(16, 2) };
    expect(ChallengeWire.parse(answer)).toEqual({
      challengeId: "c",
      challenge: raw(32, 1),
      accountSalt: raw(16, 2),
    });
    needsAllOf(ChallengeWire, answer);
    refuses(ChallengeWire, answer, {
      challengeId: [1],
      challenge: around(32),
      accountSalt: around(16),
    });
  });

  it("answers it with a signature and gets a token", () => {
    const body = { challengeId: "c", signature: b(65, 3) };
    expect(ChallengeAnswer.parse(body)).toEqual({ challengeId: "c", signature: raw(65, 3) });
    needsAllOf(ChallengeAnswer, body);
    refuses(ChallengeAnswer, body, {
      challengeId: ["", "x".repeat(65)],
      signature: around(65),
    });
    expect(ChallengeAnswer.safeParse({ ...body, challengeId: "x".repeat(64) }).success).toBe(true);
    expect(TokenWire.parse({ token: "t" })).toEqual({ token: "t" });
    refuses(TokenWire, { token: "t" }, { token: ["", undefined] });
  });
});
