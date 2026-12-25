/** What the session tests share: a server in memory, storage in memory, a light Argon2id */

import type { AccountApi, Api as FullApi } from "@kennwort/client/session/api.ts";
import {
  type AccountUpload,
  encodeBytes,
  loginKeyPair,
  PASSPHRASE_CHANGE_PURPOSE,
  passphraseChangeFields,
  RENEWAL_PURPOSE,
  recoveryLoginKeyPair,
  recoveryRenewalFields,
  type Stored,
} from "@kennwort/core";
import { ed25519KeyPair, passphraseKeysWith, verify } from "@kennwort/crypto";

/** The session's calls, the change of the passphrase (issue #185) and the renewal of keys (P-12) */
type Api = AccountApi & Pick<FullApi, "changePassphrase" | "rekey" | "members">;

export const derive = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);
export const PASSPHRASE = "Heizung Wasser Licht Kupfer";

/** A server in memory: stores the upload, signs in only with the right sign-in key */
export const fakeApi = (overrides: Partial<Api> = {}) => {
  /** What the server holds: the upload, and later states under their own counter */
  const accounts = new Map<
    string,
    Omit<AccountUpload, "stateCounter"> & Pick<Stored, "stateCounter">
  >();
  const api: Api = {
    setup: async (code, _companyId, upload) => {
      if (code !== "richtiger-code") return { ok: false, error: "wrong-code" };
      accounts.set(encodeBytes(upload.accountId), upload);
      return { ok: true, value: "token-1" };
    },
    enrolOidc: async (ticket, upload) => {
      if (ticket !== "ticket") return { ok: false, error: "invalid-ticket" };
      accounts.set(encodeBytes(upload.accountId), upload);
      return { ok: true, value: "token-3" };
    },
    accept: async (_id, token, upload) => {
      if (token !== "einladung") return { ok: false, error: "invalid-invitation" };
      accounts.set(encodeBytes(upload.accountId), upload);
      return { ok: true, value: "token-2" };
    },
    uploadKeys: async () => true,
    members: async () => [],
    keys: async (token): Promise<Stored | undefined> => {
      const upload = [...accounts.values()].find((_, i) => token === `signed-in-${i}`);
      return upload;
    },
    signIn: async (accountId, passphrase, secretKey, d) => {
      const upload = accounts.get(encodeBytes(accountId));
      if (!upload) return { ok: false, error: "denied" };
      const keys = loginKeyPair(passphrase, upload.accountSalt, secretKey, accountId, d);
      const ok = encodeBytes(keys.publicKey) === encodeBytes(upload.loginPublicKey);
      const index = [...accounts.keys()].indexOf(encodeBytes(accountId));
      return ok ? { ok: true, token: `signed-in-${index}` } : { ok: false, error: "denied" };
    },
    signInWithRecovery: async (accountId, recoveryKey) => {
      const upload = accounts.get(encodeBytes(accountId));
      if (!upload) return { ok: false, error: "denied" };
      const { publicKey } = recoveryLoginKeyPair(recoveryKey, accountId);
      const ok = encodeBytes(publicKey) === encodeBytes(upload.recoveryLoginPublicKey);
      const index = [...accounts.keys()].indexOf(encodeBytes(accountId));
      return ok ? { ok: true, token: `signed-in-${index}` } : { ok: false, error: "denied" };
    },
    /** The sign-in key a device kept after it unlocked from its offline copy (K-308 part b) */
    signInWithLoginKey: async (accountId, loginKey) => {
      const upload = accounts.get(encodeBytes(accountId));
      if (!upload) return { ok: false, error: "denied" };
      const ok =
        encodeBytes(ed25519KeyPair(loginKey).publicKey) === encodeBytes(upload.loginPublicKey);
      const index = [...accounts.keys()].indexOf(encodeBytes(accountId));
      return ok ? { ok: true, token: `signed-in-${index}` } : { ok: false, error: "denied" };
    },
    // As apps/server after the Recovery Key: only with the proof of its sign-in key over the
    // account state too, only on the next counter
    replaceUnlock: async (token, update) => {
      const [id, held] = [...accounts.entries()].find((_, i) => token === `signed-in-${i}`) ?? [];
      if (!id || !held || !("state" in update)) return "failed";
      const { proof, ...values } = update;
      const fields = recoveryRenewalFields(id, values);
      if (!verify(held.recoveryLoginPublicKey, proof, RENEWAL_PURPOSE, ...fields)) return "failed";
      if (update.stateCounter !== held.stateCounter + 1) return "stale";
      accounts.set(id, { ...held, ...values });
      return "ok";
    },
    // As apps/server: only with the proof of the current sign-in key, only on the next counter
    changePassphrase: async (token, upload) => {
      const [id, held] = [...accounts.entries()].find((_, i) => token === `signed-in-${i}`) ?? [];
      const { proof, ...values } = upload;
      if (!id || !held) return "refused";
      const fields = passphraseChangeFields(id, values);
      if (!verify(held.loginPublicKey, proof, PASSPHRASE_CHANGE_PURPOSE, ...fields))
        return "refused";
      if (upload.stateCounter !== held.stateCounter + 1) return "stale";
      const { unlockPassphrase, ...rest } = values;
      accounts.set(id, {
        ...held,
        ...rest,
        unlock: { ...held.unlock, passphrase: unlockPassphrase },
      });
      return "ok";
    },
    // As apps/server: everything replaced, only on the next counter
    rekey: async (token, upload) => {
      const [id, held] = [...accounts.entries()].find((_, i) => token === `signed-in-${i}`) ?? [];
      if (!id || !held) return "refused";
      if (upload.stateCounter !== held.stateCounter + 1) return "stale";
      accounts.set(id, { ...held, ...upload });
      return "ok";
    },
    ...overrides,
  };
  return api;
};

/** A clock the test moves by hand; timers fire once their time has come */
export const fakeClock = () => {
  const state = { time: 0, next: 0 };
  const pending = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => state.time,
    schedule: (run: () => void, ms: number) => {
      state.next += 1;
      pending.set(state.next, { at: state.time + ms, run });
      return state.next;
    },
    cancel: (timer: unknown) => {
      pending.delete(timer as number);
    },
    /** How many timers are set */
    waiting: () => pending.size,
    /** The time passes, but no timer fires: a page the browser froze or held back */
    freeze: (ms: number) => {
      state.time += ms;
    },
    advance: (ms: number) => {
      state.time += ms;
      for (const [id, { at, run }] of [...pending])
        if (at <= state.time) {
          pending.delete(id);
          run();
        }
    },
  };
};

export const memory = () => {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};
