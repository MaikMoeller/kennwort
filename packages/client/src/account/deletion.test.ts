import {
  ANSWER_VERSION,
  checkAnswer,
  createAccount,
  emptyState,
  encodeBytes,
  type Stored,
} from "@kennwort/core";
import { ed25519KeyPair, passphraseKeysWith } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { checkPassphrase, confirmDeletion, type DeletionApi } from "./deletion.ts";

// K-607 (P-28): Anna confirms the deletion of her account with her passphrase
const quick = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
const PASSPHRASE = "Annas Passphrase lang genug";
const anna = createAccount(PASSPHRASE, emptyState(new Uint8Array(32).fill(1)), { derive: quick });
const account = { accountId: anna.accountId, token: "t-anna", secretKey: anna.secretKey };
const stored: Stored = {
  accountId: anna.accountId,
  accountSalt: anna.upload.accountSalt,
  keyBlock: anna.upload.keyBlock,
  state: anna.upload.state,
  stateCounter: 0,
  unlock: anna.upload.unlock,
};
const challenge = new Uint8Array(32).fill(7);
const SERVER = "https://kennwort.weber-haustechnik.test";
/** What the genuine server makes of an answer, as apps/server does */
const checked = (publicKey: Uint8Array, signature: Uint8Array, signedFor: string) =>
  checkAnswer(publicKey, SERVER, {
    way: "delete",
    signature,
    signedFor,
    accountId: encodeBytes(anna.accountId),
    challenge,
  });

/** A server stand-in that checks the answer as apps/server does */
const server = ({ keys }: { keys: Stored | undefined } = { keys: stored }) => {
  const asked: string[] = [];
  const api: DeletionApi = {
    server: SERVER,
    keys: async (token) => {
      asked.push(`keys:${token}`);
      return keys;
    },
    deletionChallenge: async (token) => {
      asked.push(`challenge:${token}`);
      return {
        challengeId: "c1",
        challenge,
        accountSalt: anna.upload.accountSalt,
        version: ANSWER_VERSION,
      };
    },
    deleteAccount: async (token, challengeId, signature, signedFor) => {
      asked.push(`delete:${token}:${challengeId}`);
      const answer = checked(anna.upload.loginPublicKey, signature, signedFor);
      return answer === "ok" ? { ok: true, company: false } : { ok: false, error: answer };
    },
  };
  return { api, asked };
};

describe("checkPassphrase", () => {
  it("opens the stored AK with the right passphrase only", async () => {
    const { api, asked } = server();
    expect(await checkPassphrase(api, account, PASSPHRASE, quick)).toEqual({ ok: true });
    expect(await checkPassphrase(api, account, "falsch", quick)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(asked).toEqual(["keys:t-anna", "keys:t-anna"]);
  });

  it("says so when the server gives no keys", async () => {
    const { api } = server({ keys: undefined });
    expect(await checkPassphrase(api, account, PASSPHRASE, quick)).toEqual({
      ok: false,
      error: "unreachable",
    });
  });
});

describe("confirmDeletion", () => {
  it("answers the challenge with the sign-in key from the passphrase", async () => {
    const { api, asked } = server();
    expect(await confirmDeletion(api, account, PASSPHRASE, quick)).toEqual({
      ok: true,
      company: false,
    });
    expect(asked).toEqual(["challenge:t-anna", "delete:t-anna:c1"]);
  });

  it("is denied with another passphrase", async () => {
    const { api } = server();
    expect(await confirmDeletion(api, account, "falsch", quick)).toEqual({
      ok: false,
      error: "denied",
    });
  });

  it("deletes nothing without a challenge", async () => {
    const { api, asked } = server();
    const without: DeletionApi = { ...api, deletionChallenge: async () => undefined };
    expect(await confirmDeletion(without, account, PASSPHRASE, quick)).toEqual({
      ok: false,
      error: "unexpected",
    });
    expect(asked).toEqual([]);
  });

  it("attack: a foreign server that passes the challenge on gets nothing the genuine one takes", async () => {
    const { api } = server();
    const foreign: DeletionApi = { ...api, server: "https://evil.example" };
    expect(await confirmDeletion(foreign, account, PASSPHRASE, quick)).toEqual({
      ok: false,
      error: "other-address",
    });
  });

  it("attack: a server that cannot check for which one it is gets no signature", async () => {
    const { api, asked } = server();
    for (const version of [undefined, 1, 3]) {
      const old: DeletionApi = {
        ...api,
        deletionChallenge: async () => ({
          challengeId: "c1",
          challenge,
          accountSalt: anna.upload.accountSalt,
          version,
        }),
      };
      expect(await confirmDeletion(old, account, PASSPHRASE, quick)).toEqual({
        ok: false,
        error: "server-outdated",
      });
    }
    expect(asked).toEqual([]);
  });

  it("signs with no other key than the sign-in key", async () => {
    const other = ed25519KeyPair(new Uint8Array(32).fill(9));
    const { api } = server();
    const strict: DeletionApi = {
      ...api,
      deleteAccount: async (_, __, signature, signedFor) =>
        checked(other.publicKey, signature, signedFor) === "ok"
          ? { ok: true, company: false }
          : { ok: false, error: "denied" },
    };
    expect((await confirmDeletion(strict, account, PASSPHRASE, quick)).ok).toBe(false);
  });
});
