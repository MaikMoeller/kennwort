import { encodeBytes, type Stored, unlockWithPassphrase } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { changeOwnPassphrase } from "../account/passphrase-change.ts";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";

// Issue #185: after the passphrase changed, only the new one unlocks, online and from the offline
// copy, on every device; a server that plays the replaced box back is noticed and nothing opens

const NEW = "Rohr Zange Ventil Kessel";
const unreachable = { ok: false as const, error: "unreachable" as const };

/** Every write the session started on the copy done: the memory store answers in microtasks */
const idle = async (copy: ReturnType<typeof createLocalCopy>) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await copy.settled();
};

/** Jonas set up, unlocked once online, and a second device of his that did the same */
const jonas = async () => {
  const server = fakeApi();
  const net = { online: true, lie: undefined as Stored | undefined, silentOnceReset: false };
  /** A device's calls: offline they do not answer; a lying server accepts any sign-in */
  const api = {
    ...server,
    signIn: async (...args: Parameters<typeof server.signIn>) => {
      if (!net.online) return unreachable;
      const honest = await server.signIn(...args);
      return net.lie ? { ok: true as const, token: "signed-in-0" } : honest;
    },
    signInWithLoginKey: async (...args: Parameters<typeof server.signInWithLoginKey>) =>
      net.online ? server.signInWithLoginKey(...args) : unreachable,
    keys: async (token: string) => (net.online ? (net.lie ?? server.keys(token)) : undefined),
    replaceUnlock: async (...args: Parameters<typeof server.replaceUnlock>) => {
      const answer = await server.replaceUnlock(...args);
      net.online = !net.silentOnceReset;
      return answer;
    },
  };
  const device = (storage = memory()) => {
    const copy = createLocalCopy(memoryKeyValue());
    return { storage, copy, session: createSession({ api, storage, derive, copy }) };
  };
  const laptop = device();
  const made = await laptop.session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  await idle(laptop.copy);
  // The phone knows the account and its Secret Key (as after pairing) and unlocked once
  const phone = device();
  const first = await phone.session.unlock(
    PASSPHRASE,
    made.value.secretKey,
    laptop.session.accountIdText(),
  );
  expect(first).toEqual({ ok: true, value: true });
  await idle(phone.copy);
  const before = await server.keys("signed-in-0");
  if (!before) throw new Error("no keys");
  const change = (current = PASSPHRASE, next = NEW) =>
    changeOwnPassphrase(api, laptop.session, { current, next }, derive);
  return { server, net, api, device, laptop, phone, made: made.value, before, change, idle };
};

describe("after the passphrase changed", () => {
  it("the account stays open with the same AK, and only the new passphrase unlocks", async () => {
    const { laptop, change, made, server } = await jonas();
    // Setup leaves the account open without a session of the passphrase: unlock for one
    laptop.session.lock();
    expect(await laptop.session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    const accountKey = laptop.session.opened()?.accountKey;
    expect(await change()).toEqual({ ok: true });
    expect(laptop.session.opened()?.accountKey).toBe(accountKey);
    expect(accountKey?.some((byte) => byte !== 0)).toBe(true);
    expect(laptop.session.opened()?.state.retiredUnlock).toHaveLength(1);
    laptop.session.lock();
    expect(await laptop.session.unlock(PASSPHRASE)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(laptop.session.opened()).toBeUndefined();
    expect(await laptop.session.unlock(NEW)).toEqual({ ok: true, value: true });
    // The Secret Key stays: the device still remembers the one of the kit
    expect(laptop.session.device()?.secretKey).toEqual(made.secretKey);
    const stored = await server.keys("signed-in-0");
    expect(stored && unlockWithPassphrase(stored, NEW, made.secretKey, derive).ok).toBe(true);
  });

  it("names a wrong current passphrase and changes nothing", async () => {
    const { laptop, change, server, before } = await jonas();
    laptop.session.lock();
    await laptop.session.unlock(PASSPHRASE);
    expect(await change("Vertippt Wasser Licht Kupfer")).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(await server.keys("signed-in-0")).toBe(before);
  });

  it("refuses when nothing is unlocked", async () => {
    const { laptop, change } = await jonas();
    laptop.session.lock();
    // A setter shows in what a read gives only once the batch ran (Solid 2.0)
    flush();
    expect(await change()).toEqual({ ok: false, error: "locked" });
  });

  it("says where to change it while another company of the account is on screen (K-605)", async () => {
    const { laptop, api, server, before } = await jonas();
    laptop.session.lock();
    await laptop.session.unlock(PASSPHRASE);
    const home = laptop.session.opened();
    if (!home) throw new Error("locked");
    // The account on screen is the further company's; the device knows the home account
    const elsewhere = {
      ...laptop.session,
      opened: () => ({ ...home, accountId: new Uint8Array(16).fill(0x42) }),
    };
    expect(
      await changeOwnPassphrase(api, elsewhere, { current: PASSPHRASE, next: NEW }, derive),
    ).toEqual({ ok: false, error: "other-company" });
    expect(await server.keys("signed-in-0")).toBe(before);
  });

  it("the device that changed it opens its offline copy with the new passphrase only", async () => {
    const { laptop, change, net, idle } = await jonas();
    laptop.session.lock();
    await laptop.session.unlock(PASSPHRASE);
    expect(await change()).toEqual({ ok: true });
    await idle(laptop.copy);
    laptop.session.lock();
    net.online = false;
    expect(await laptop.session.unlock(PASSPHRASE)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(await laptop.session.unlock(NEW)).toEqual({ ok: true, value: true });
  });

  it("another device is asked for the new passphrase at its next unlock", async () => {
    const { laptop, phone, change, idle } = await jonas();
    laptop.session.lock();
    await laptop.session.unlock(PASSPHRASE);
    expect(await change()).toEqual({ ok: true });
    phone.session.lock();
    expect(await phone.session.unlock(PASSPHRASE)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(await phone.session.unlock(NEW)).toEqual({ ok: true, value: true });
    expect(phone.session.opened()?.state.retiredUnlock).toHaveLength(1);
    // ... and from then on its offline copy holds the new box too
    await idle(phone.copy);
    phone.session.lock();
    expect(await phone.session.unlock(NEW)).toEqual({ ok: true, value: true });
  });
});

// Review of #185: a second device that stays open while the passphrase changes elsewhere learns of
// the replaced box with the next account state it writes; its offline copy must follow
describe("another device that stayed open while the passphrase changed", () => {
  /**
   * The phone open, the laptop changes the passphrase, the phone writes its account state and
   * locks; then there is no server. `cut`: the connection is gone right after the state was written
   */
  const learned = async (cut = false) => {
    const j = await jonas();
    j.laptop.session.lock();
    await j.laptop.session.unlock(PASSPHRASE);
    expect(await j.change()).toEqual({ ok: true });
    const written: { sealed?: Uint8Array; counter?: number } = {};
    const stateApi = {
      keys: async (token: string) => {
        const held = await j.server.keys(token);
        j.net.online = !cut;
        return held && written.sealed && written.counter
          ? { ...held, state: written.sealed, stateCounter: written.counter }
          : held;
      },
      writeState: async (_token: string, sealed: Uint8Array, counter: number) => {
        Object.assign(written, { sealed, counter });
        return { ok: true as const };
      },
    };
    const saved = await j.phone.session.updateState(stateApi, (state) => ({
      ...state,
      neverSave: ["bank.example"],
    }));
    expect(saved.ok && saved.value.retiredUnlock).toHaveLength(1);
    await j.idle(j.phone.copy);
    j.phone.session.lock();
    j.net.online = false;
    return j;
  };

  it("opens its offline copy with the new passphrase", async () => {
    const { phone } = await learned();
    expect(await phone.session.unlock(NEW)).toEqual({ ok: true, value: true });
    expect(phone.session.opened()?.state.neverSave).toEqual(["bank.example"]);
  });

  it("and no more with the old one, which it says is not the passphrase", async () => {
    const { phone } = await learned();
    expect(await phone.session.unlock(PASSPHRASE)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(phone.session.opened()).toBeUndefined();
  });

  it("without the new box, the connection cut in between: the old passphrase is still refused as wrong", async () => {
    const { phone } = await learned(true);
    expect(await phone.session.unlock(PASSPHRASE)).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(phone.session.opened()).toBeUndefined();
  });
});

describe("a server that plays the replaced box back", () => {
  /** Changed on the laptop; the phone unlocked with the new passphrase once since */
  const changed = async () => {
    const j = await jonas();
    j.laptop.session.lock();
    await j.laptop.session.unlock(PASSPHRASE);
    expect(await j.change()).toEqual({ ok: true });
    await j.idle(j.laptop.copy);
    j.laptop.session.lock();
    j.phone.session.lock();
    expect(await j.phone.session.unlock(NEW)).toEqual({ ok: true, value: true });
    await j.idle(j.phone.copy);
    j.phone.session.lock();
    return j;
  };

  it("with the whole old answer: both devices stay locked and say why", async () => {
    const { laptop, phone, net, before } = await changed();
    net.lie = before;
    for (const device of [laptop, phone]) {
      expect(await device.session.unlock(PASSPHRASE)).toEqual({
        ok: false,
        error: "rolled-back",
      });
      expect(device.session.opened()).toBeUndefined();
    }
  });

  it("with the old box under the current state: locked as well", async () => {
    const { laptop, net, before, server } = await changed();
    const now = await server.keys("signed-in-0");
    if (!now) throw new Error("no keys");
    net.lie = { ...now, accountSalt: before.accountSalt, unlock: before.unlock };
    expect(await laptop.session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
    expect(laptop.session.opened()).toBeUndefined();
  });

  it("does not lock out the new passphrase once the server is honest again", async () => {
    const { laptop, net, before } = await changed();
    net.lie = before;
    await laptop.session.unlock(PASSPHRASE);
    net.lie = undefined;
    expect(await laptop.session.unlock(NEW)).toEqual({ ok: true, value: true });
  });
});

// Issue #248: the passphrase is forgotten and replaced with the Recovery Key (P-12). The box of AK
// it opened is replaced too, and playing it back must be noticed as after a change in the settings
describe("a server that plays the box of a forgotten passphrase back", () => {
  /** Jonas forgot his passphrase on the laptop; the phone unlocked with the new one once since */
  const forgotten = async (whileRecovering?: (before: Stored) => Stored) => {
    const j = await jonas();
    j.laptop.session.lock();
    // Unlocked online before: the laptop keeps the account's ciphertexts in its offline copy
    expect(await j.laptop.session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    await j.idle(j.laptop.copy);
    j.laptop.session.lock();
    j.net.lie = whileRecovering?.(j.before);
    const recovered = await j.laptop.session.recover(j.made.recoveryKey, NEW);
    if (!recovered.ok) throw new Error(recovered.error);
    j.net.lie = undefined;
    await j.idle(j.laptop.copy);
    j.laptop.session.lock();
    j.phone.session.lock();
    expect(await j.phone.session.unlock(NEW)).toEqual({ ok: true, value: true });
    await j.idle(j.phone.copy);
    j.phone.session.lock();
    return j;
  };

  it("with the whole old answer: both devices stay locked and say why", async () => {
    const { laptop, phone, net, before } = await forgotten();
    net.lie = before;
    for (const device of [laptop, phone]) {
      expect(await device.session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
      expect(device.session.opened()).toBeUndefined();
    }
  });

  it("with the old box under the current state: a device that kept nothing stays locked too", async () => {
    const { device, net, before, server, made } = await forgotten();
    const now = await server.keys("signed-in-0");
    if (!now) throw new Error("no keys");
    net.lie = { ...now, accountSalt: before.accountSalt, unlock: before.unlock };
    const fresh = device().session;
    const id = encodeBytes(made.accountId);
    expect(await fresh.unlock(PASSPHRASE, made.secretKey, id)).toEqual({
      ok: false,
      error: "rolled-back",
    });
    expect(fresh.opened()).toBeUndefined();
  });

  it("which does not answer once the passphrase is replaced: the device that did it knows still", async () => {
    const { laptop, net, before, made, idle: settled } = await jonas();
    laptop.session.lock();
    expect(await laptop.session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    await settled(laptop.copy);
    laptop.session.lock();
    net.silentOnceReset = true;
    expect((await laptop.session.recover(made.recoveryKey, NEW)).ok).toBe(true);
    await settled(laptop.copy);
    laptop.session.lock();
    net.online = true;
    net.lie = before;
    expect(await laptop.session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
    expect(laptop.session.opened()).toBeUndefined();
    // The device kept the new stand by itself: the new passphrase opens its copy
    net.online = false;
    expect(await laptop.session.unlock(NEW)).toEqual({ ok: true, value: true });
  });

  it("which served another box while the Recovery Key was used: the known device names the one it kept", async () => {
    const { laptop, phone, net, before } = await forgotten((real) => ({
      ...real,
      unlock: { ...real.unlock, passphrase: new Uint8Array(73).fill(1) },
    }));
    net.lie = before;
    for (const device of [laptop, phone])
      expect(await device.session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
  });
});
