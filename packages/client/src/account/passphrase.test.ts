// Issue #185: changing the passphrase of an open account, against a server in memory that checks
// the proof and the state counter as apps/server does (apps/server/src/account/passphrase.ts)
import {
  createAccount,
  emptyState,
  encodeBytes,
  isRetiredBox,
  loginKeyPair,
  mergeStates,
  PASSPHRASE_CHANGE_PURPOSE,
  type PassphraseUpload,
  passphraseChangeFields,
  type Stored,
  sealState,
  unlockWithPassphrase,
} from "@kennwort/core";
import { passphraseKeysWith, verify } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import type { Opened } from "../session/open-account.ts";
import { playedBack, signInAndUnlock } from "../session/unlock.ts";
import { changeAccountPassphrase, type PassphraseApi } from "./passphrase.ts";

const OLD = "Heizung Wasser Licht Kupfer";
const NEW = "Rohr Zange Ventil Kessel";
const derive = (p: string, salt: Uint8Array, key: Uint8Array, account: Uint8Array) =>
  passphraseKeysWith({ m: 8, t: 1, p: 1 }, p, salt, key, account);

const setting = () => {
  const account = createAccount(OLD, emptyState(new Uint8Array(32).fill(1)), { derive });
  const first: Stored = {
    accountId: account.accountId,
    accountSalt: account.upload.accountSalt,
    keyBlock: account.upload.keyBlock,
    state: account.upload.state,
    stateCounter: 0,
    unlock: account.upload.unlock,
  };
  const server = { stored: first, loginPublicKey: account.upload.loginPublicKey, reachable: true };
  const uploads: PassphraseUpload[] = [];
  const api: PassphraseApi = {
    keys: async () => (server.reachable ? server.stored : undefined),
    changePassphrase: async (_token, upload) => {
      uploads.push(upload);
      const { proof, ...values } = upload;
      const fields = passphraseChangeFields(encodeBytes(account.accountId), values);
      if (!verify(server.loginPublicKey, proof, PASSPHRASE_CHANGE_PURPOSE, ...fields))
        return "refused";
      if (upload.stateCounter !== server.stored.stateCounter + 1) return "stale";
      server.stored = {
        ...server.stored,
        accountSalt: upload.accountSalt,
        state: upload.state,
        stateCounter: upload.stateCounter,
        unlock: { ...server.stored.unlock, passphrase: upload.unlockPassphrase },
      };
      server.loginPublicKey = upload.loginPublicKey;
      return "ok";
    },
  };
  const opened: Opened = { ...account, token: "token" };
  /** Another device writes the account state first */
  const otherDeviceWrites = () => {
    const counter = server.stored.stateCounter + 1;
    const state = { ...account.state, neverSave: ["bank.example"] };
    server.stored = {
      ...server.stored,
      state: sealState(account.accountKey, account.accountId, counter, state),
      stateCounter: counter,
    };
  };
  const change = (current = OLD, next = NEW) =>
    changeAccountPassphrase(api, opened, {
      current,
      next,
      secretKey: account.secretKey,
      derive,
    });
  return { account, first, server, uploads, api, opened, otherDeviceWrites, change };
};

describe("changeAccountPassphrase", () => {
  it("swaps the box on the server: the new passphrase opens the same AK, the old one nothing", async () => {
    const { account, first, server, change } = setting();
    const done = await change();
    if (!done.ok) throw new Error(done.error);
    expect(done.value.stored).toEqual(server.stored);
    expect(done.value.opened.accountKey).toBe(account.accountKey);
    expect(done.value.opened.token).toBe("token");
    const withNew = unlockWithPassphrase(server.stored, NEW, account.secretKey, derive);
    expect(withNew.ok && withNew.value.accountKey).toEqual(account.accountKey);
    expect(unlockWithPassphrase(server.stored, OLD, account.secretKey, derive).ok).toBe(false);
    expect(server.loginPublicKey).toEqual(
      loginKeyPair(NEW, server.stored.accountSalt, account.secretKey, account.accountId, derive)
        .publicKey,
    );
    expect(isRetiredBox(done.value.opened.state, first.unlock.passphrase)).toBe(true);
    expect(server.stored.unlock.recovery).toBe(first.unlock.recovery);
    expect(server.stored.keyBlock).toBe(first.keyBlock);
  });

  it("names a wrong current passphrase and sends nothing", async () => {
    const { uploads, change } = setting();
    expect(await change("Vertippt Wasser Licht Kupfer")).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(uploads).toEqual([]);
  });

  it("starts again on the newer state when another device wrote first, and keeps its change", async () => {
    const { server, api, otherDeviceWrites, uploads, opened, account } = setting();
    const racing: PassphraseApi = {
      ...api,
      changePassphrase: async (token, upload) => {
        if (uploads.length === 0) otherDeviceWrites();
        return api.changePassphrase(token, upload);
      },
    };
    const done = await changeAccountPassphrase(racing, opened, {
      current: OLD,
      next: NEW,
      secretKey: account.secretKey,
      derive,
    });
    expect(uploads.map((u) => u.stateCounter)).toEqual([1, 2]);
    expect(done.ok && done.value.opened.state.neverSave).toEqual(["bank.example"]);
    expect(server.stored.stateCounter).toBe(2);
  });

  it("gives up as a conflict when the state moves every time", async () => {
    const { api, opened, account, uploads } = setting();
    const never: PassphraseApi = { ...api, changePassphrase: async () => "stale" };
    expect(
      await changeAccountPassphrase(never, opened, {
        current: OLD,
        next: NEW,
        secretKey: account.secretKey,
        derive,
      }),
    ).toEqual({ ok: false, error: "conflict" });
    expect(uploads).toEqual([]);
  });

  it("says when the server does not answer or refuses, and changes nothing", async () => {
    const { server, api, opened, account, change, first } = setting();
    server.reachable = false;
    expect(await change()).toEqual({ ok: false, error: "unreachable" });
    server.reachable = true;
    for (const answer of ["refused", "unreachable"] as const) {
      const failing: PassphraseApi = { ...api, changePassphrase: async () => answer };
      expect(
        await changeAccountPassphrase(failing, opened, {
          current: OLD,
          next: NEW,
          secretKey: account.secretKey,
          derive,
        }),
      ).toEqual({ ok: false, error: answer });
    }
    expect(server.stored).toBe(first);
  });

  // Review of #185: the server swapped everything, but its answer never arrived
  it("counts a change the server stored although its answer got lost", async () => {
    const { server, api, opened, account, first } = setting();
    const lost: PassphraseApi = {
      ...api,
      changePassphrase: async (token, upload) => {
        expect(await api.changePassphrase(token, upload)).toBe("ok");
        return "unreachable";
      },
    };
    const done = await changeAccountPassphrase(lost, opened, {
      current: OLD,
      next: NEW,
      secretKey: account.secretKey,
      derive,
    });
    if (!done.ok) throw new Error(done.error);
    expect(done.value.stored).toEqual(server.stored);
    expect(isRetiredBox(done.value.opened.state, first.unlock.passphrase)).toBe(true);
    expect(unlockWithPassphrase(server.stored, NEW, account.secretKey, derive).ok).toBe(true);
  });

  // Chromium sends a PUT again by itself when the connection broke; the second answer arrives (#322)
  it.each(["refused", "stale"] as const)(
    "counts a change the server stored although the browser's second request got %s",
    async (second) => {
      const { api, opened, account } = setting();
      const resent: PassphraseApi = {
        ...api,
        changePassphrase: async (token, upload) => {
          expect(await api.changePassphrase(token, upload)).toBe("ok");
          return second;
        },
      };
      const done = await changeAccountPassphrase(resent, opened, {
        current: OLD,
        next: NEW,
        secretKey: account.secretKey,
        derive,
      });
      expect(done.ok ? "ok" : done.error).toBe("ok");
    },
  );

  it("does not say nothing changed when it cannot tell whether the server stored it", async () => {
    const { server, api, opened, account } = setting();
    const cut: PassphraseApi = {
      ...api,
      changePassphrase: async (token, upload) => {
        await api.changePassphrase(token, upload);
        server.reachable = false;
        return "unreachable";
      },
    };
    expect(
      await changeAccountPassphrase(cut, opened, {
        current: OLD,
        next: NEW,
        secretKey: account.secretKey,
        derive,
      }),
    ).toEqual({ ok: false, error: "unconfirmed" });
  });

  it("refuses a state of the server that does not fit this device's", async () => {
    const { api, opened, account } = setting();
    const other = { ...opened, state: { ...opened.state, rootFingerprint: new Uint8Array(32) } };
    expect(
      await changeAccountPassphrase(api, other, {
        current: OLD,
        next: NEW,
        secretKey: account.secretKey,
        derive,
      }),
    ).toEqual({ ok: false, error: "damaged" });
  });
});

describe("a server that plays the replaced box back", () => {
  const changed = async () => {
    const s = setting();
    const done = await s.change();
    if (!done.ok) throw new Error(done.error);
    /** The server accepts the old sign-in again and serves what it likes */
    const lying = (stored: Stored) => ({
      signIn: async () => ({ ok: true as const, token: "token" }),
      keys: async () => stored,
    });
    return { ...s, done: done.value, lying };
  };

  it("old box and salt under the current state: the unlock says rolled back", async () => {
    const { account, first, server, lying } = await changed();
    const replayed = {
      ...server.stored,
      accountSalt: first.accountSalt,
      unlock: first.unlock,
    };
    expect(
      await signInAndUnlock(lying(replayed), account.accountId, OLD, account.secretKey, derive),
    ).toEqual({ ok: false, error: "rolled-back" });
  });

  it("the whole old answer: it opens, and the state the device kept gives it away", async () => {
    const { account, first, done, lying } = await changed();
    const unlocked = await signInAndUnlock(
      lying(first),
      account.accountId,
      OLD,
      account.secretKey,
      derive,
    );
    if (!unlocked.ok) throw new Error(unlocked.error);
    const { opened, stored } = unlocked.value;
    expect(playedBack(opened.state, stored)).toBe(false);
    const merged = mergeStates(done.opened.state, opened.state);
    expect(merged.ok && playedBack(merged.value, stored)).toBe(true);
  });

  it("the honest answer is not taken for one", async () => {
    const { account, server, lying, done } = await changed();
    const unlocked = await signInAndUnlock(
      lying(server.stored),
      account.accountId,
      NEW,
      account.secretKey,
      derive,
    );
    expect(unlocked.ok && playedBack(unlocked.value.opened.state, unlocked.value.stored)).toBe(
      false,
    );
    expect(unlocked.ok && unlocked.value.opened.state).toEqual(done.opened.state);
  });
});
