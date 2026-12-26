// The answer names the server it is for (P-02, P-12, P-28), checked against vectors made with
// libsodium (packages/crypto/vectors/generate-answer.ts)
import { ed25519KeyPair, sign } from "@kennwort/crypto";
import vectors from "@kennwort/crypto/vectors/answer-v2.json" with { type: "json" };
import { describe, expect, it } from "vitest";
import {
  ANSWER_PURPOSE,
  type Answered,
  type AnswerWay,
  answerChallenge,
  checkAnswer,
  ServerAddressWire,
  serverAddress,
  signAccountKeys,
  signEnrolment,
} from "./answer.ts";

const unhex = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));
const GENUINE = "https://kennwort.weber-haustechnik.test";
const FOREIGN = "https://kennwort.weber-haustechnik.test.evil.example";
const { secretKey, publicKey } = ed25519KeyPair(new Uint8Array(32).fill(3));
const challenge = new Uint8Array(32).fill(5);
const WAYS: AnswerWay[] = ["passphrase", "recovery", "delete", "enrol", "keys"];

const answered = (way: AnswerWay, server: string, more: Partial<Answered> = {}): Answered => ({
  way,
  signature: answerChallenge(way, secretKey, server, "anna", challenge),
  signedFor: server,
  accountId: "anna",
  challenge,
  ...more,
});

describe("the answer to a challenge", () => {
  it.each(vectors.vectors)("matches the vector of libsodium for $way", (vector) => {
    const way = vector.way as AnswerWay;
    const asked = unhex(vector.challenge);
    const signature = answerChallenge(
      way,
      unhex(vector.seed),
      vector.server,
      vector.accountId,
      asked,
    );
    expect(Buffer.from(signature).toString("hex")).toBe(vector.signature);
    const { server, accountId } = vector;
    expect(
      checkAnswer(unhex(vector.publicKey), server, {
        way,
        signature,
        signedFor: server,
        accountId,
        challenge: asked,
      }),
    ).toBe("ok");
  });

  it.each(WAYS)("attack: one for a foreign server counts at no other (%s)", (way) => {
    expect(checkAnswer(publicKey, GENUINE, answered(way, FOREIGN))).toBe("other-address");
    // The foreign server says it was signed for the genuine one
    const lie = answered(way, FOREIGN, { signedFor: GENUINE });
    expect(checkAnswer(publicKey, GENUINE, lie)).toBe("denied");
  });

  it.each([
    ["passphrase", "login"],
    ["recovery", "login-recovery"],
    ["delete", "delete-account"],
  ] as const)("attack: one of before, which names no server, never counts (%s)", (way, purpose) => {
    const signature = sign(secretKey, purpose, "anna", challenge);
    expect(checkAnswer(publicKey, GENUINE, answered(way, GENUINE, { signature }))).toBe("denied");
  });

  it("counts for its own way, account and challenge only", () => {
    for (const way of WAYS)
      for (const other of WAYS)
        expect(checkAnswer(publicKey, GENUINE, { ...answered(way, GENUINE), way: other })).toBe(
          way === other ? "ok" : "denied",
        );
    expect(new Set(Object.values(ANSWER_PURPOSE)).size).toBe(WAYS.length);
    const good = answered("passphrase", GENUINE);
    expect(checkAnswer(publicKey, GENUINE, { ...good, accountId: "jonas" })).toBe("denied");
    const later = new Uint8Array(32).fill(6);
    expect(checkAnswer(publicKey, GENUINE, { ...good, challenge: later })).toBe("denied");
  });

  it("of another key is denied, whichever address it names", () => {
    const other = ed25519KeyPair(new Uint8Array(32).fill(4)).publicKey;
    expect(checkAnswer(other, GENUINE, answered("passphrase", GENUINE))).toBe("denied");
    expect(checkAnswer(other, GENUINE, answered("passphrase", FOREIGN))).toBe("denied");
  });
});

describe("the proof with a new account", () => {
  it("is an answer of its own way, with the new key where the challenge would be", () => {
    const signature = signEnrolment({ secretKey, publicKey }, GENUINE, "anna");
    const given = answered("enrol", GENUINE, { signature, challenge: publicKey });
    expect(checkAnswer(publicKey, GENUINE, given)).toBe("ok");
    expect(checkAnswer(publicKey, GENUINE, { ...given, accountId: "eve" })).toBe("denied");
    expect(checkAnswer(publicKey, FOREIGN, given)).toBe("other-address");
  });
});

describe("the proof with an account's own keys", () => {
  it("is an answer of its own way by the Ed25519 key, for the sign-in key it names", () => {
    const login = new Uint8Array(32).fill(6);
    const signature = signAccountKeys(secretKey, GENUINE, "anna", login);
    const given = answered("keys", GENUINE, { signature, challenge: login });
    expect(checkAnswer(publicKey, GENUINE, given)).toBe("ok");
    const ofForeign = { ...given, challenge: new Uint8Array(32).fill(7) };
    expect(checkAnswer(publicKey, GENUINE, ofForeign)).toBe("denied");
    expect(checkAnswer(publicKey, GENUINE, { ...given, way: "enrol" })).toBe("denied");
  });
});

describe("the one spelling of an address", () => {
  it.each([
    ["https://kennwort.example.de", "https://kennwort.example.de"],
    ["HTTPS://Kennwort.Example.DE/", "https://kennwort.example.de"],
    ["https://kennwort.example.de:443", "https://kennwort.example.de"],
    ["https://kennwort.example.de:8443/app?x=1#y", "https://kennwort.example.de:8443"],
    ["http://localhost:80", "http://localhost"],
    ["https://büroserver.example", "https://xn--broserver-q9a.example"],
    ["https://[2001:DB8:0::1]", "https://[2001:db8::1]"],
  ])("%s is %s", (typed, canonical) => {
    expect(serverAddress(typed)).toBe(canonical);
    expect(ServerAddressWire.safeParse(canonical).success).toBe(true);
    expect(ServerAddressWire.safeParse(typed).success).toBe(typed === canonical);
  });

  it("keeps apart what a browser keeps apart: scheme, port and host", () => {
    const same = ["https://a.example", "http://a.example", "https://a.example:444"];
    const hosts = ["https://a.example.", "https://b.a.example"];
    const all = [...same, ...hosts].map(serverAddress);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each(["", "kennwort.example.de", "ftp://a.example", "file:///x", "javascript:alert(1)"])(
    "%j is no server's address",
    (typed) => {
      expect(serverAddress(typed)).toBeUndefined();
      expect(ServerAddressWire.safeParse(typed).success).toBe(false);
    },
  );

  it("on the wire is a short text", () => {
    expect(ServerAddressWire.safeParse(5).success).toBe(false);
    const long = (length: number) => `https://${"a".repeat(length - 8)}`;
    expect(ServerAddressWire.safeParse(long(300)).success).toBe(true);
    expect(ServerAddressWire.safeParse(long(301)).success).toBe(false);
  });
});
