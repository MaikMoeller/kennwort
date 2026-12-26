// #276: Argon2id is most of the wait at an unlock, so one unlock derives the keys once
import { createAccount, emptyState, type Stored } from "@kennwort/core";
import { type PassphraseKeys, passphraseKeysWith } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import type { AccountApi } from "./api.ts";
import { signInAndUnlock } from "./unlock.ts";

const PASSPHRASE = "Heizung Wasser Licht Kupfer";

/** Whether every key made was overwritten, and there was one to overwrite */
const overwritten = (made: PassphraseKeys[]) =>
  made.length > 0 &&
  made.flatMap(({ unlock, login }) => [...unlock, ...login]).every((b) => b === 0);

const setting = () => {
  const made: PassphraseKeys[] = [];
  const derive = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) => {
    const keys = passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
    made.push(keys);
    return keys;
  };
  const account = createAccount(PASSPHRASE, emptyState(new Uint8Array(32).fill(1)), { derive });
  made.length = 0;
  const { accountId, upload } = account;
  const { enrolAt: _, keysAt: __, ...sent } = upload;
  const stored: Stored = { ...sent, accountId };
  /** A server that names this salt at the sign-in, and serves these ciphertexts */
  const unlock = (salt = stored.accountSalt, served = stored) =>
    signInAndUnlock(
      {
        signIn: async (id, passphrase, secretKey, derived) => {
          derived?.(passphrase, salt, secretKey, id);
          return { ok: true as const, token: "token" };
        },
        keys: async () => served,
      },
      accountId,
      PASSPHRASE,
      account.secretKey,
      derive,
    );
  return { account, stored, made, derive, unlock };
};

describe("signInAndUnlock", () => {
  it("derives the keys once for the sign-in and the unlock, and overwrites them", async () => {
    const { account, made, unlock } = setting();
    const unlocked = await unlock();
    expect(unlocked.ok && unlocked.value.opened.accountKey).toEqual(account.accountKey);
    expect(made).toHaveLength(1);
    expect(overwritten(made)).toBe(true);
  });

  it("derives anew for another salt than the sign-in's: it changed in between", async () => {
    const { made, unlock } = setting();
    expect((await unlock(new Uint8Array(16).fill(7))).ok).toBe(true);
    expect(made).toHaveLength(2);
  });

  it("attack: ciphertexts under another account's ID do not open with the kept keys", async () => {
    const { stored, made, unlock } = setting();
    const other = { ...stored, accountId: new Uint8Array(16).fill(9) };
    expect(await unlock(stored.accountSalt, other)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(made).toHaveLength(2);
  });

  const { account, stored } = setting();
  const damaged = structuredClone(stored);
  damaged.unlock.passphrase[20] = (damaged.unlock.passphrase[20] ?? 0) ^ 1;
  const signedIn = async () => ({ ok: true as const, token: "token" });
  it.each<[string, () => ReturnType<AccountApi["signIn"]>, () => Promise<Stored | undefined>]>([
    ["the server refuses", async () => ({ ok: false, error: "denied" }), async () => stored],
    ["no ciphertexts come", signedIn, async () => undefined],
    ["the ciphertexts do not open", signedIn, async () => damaged],
    ["the sign-in breaks off", () => Promise.reject(new Error("aborted")), async () => stored],
    ["the ciphertexts break off", signedIn, () => Promise.reject(new Error("aborted"))],
  ])("overwrites the keys also when %s", async (_, answer, keys) => {
    const { made, derive } = setting();
    const signIn: AccountApi["signIn"] = async (id, passphrase, secretKey, derived) => {
      derived?.(passphrase, stored.accountSalt, secretKey, id);
      return answer();
    };
    const unlocked = await signInAndUnlock(
      { signIn, keys },
      stored.accountId,
      PASSPHRASE,
      account.secretKey,
      derive,
    ).catch(() => undefined);
    expect(unlocked?.ok ?? false).toBe(false);
    expect(overwritten(made)).toBe(true);
  });
});
