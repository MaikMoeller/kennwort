// P-12, P-03: the renewal asks the server; whatever was locked or opened meanwhile, no account opens
// by itself afterwards, and this device unlocks with the passphrase under the new Secret Key
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { type AccountUpload, encodeBytes } from "@kennwort/core";
import { overwritten } from "@kennwort/crypto";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { readDevice } from "./device.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";
import { stateServer } from "./state-server.test-kit.ts";

const OTHER = "Rohr Zange Ventil Kessel";
const INVITATION = {
  id: "BQUFBQUFBQUFBQUFBQUFBQ",
  token: "einladung",
  rootFingerprint: new Uint8Array(32).fill(7),
  secret: new Uint8Array(32).fill(8),
};

/** Jonas's account unlocked on a device with an offline copy, and one renewal of its keys */
const device = async () => {
  const uploads: AccountUpload[] = [];
  const base = fakeApi();
  const net = { down: false, keys: async () => {} };
  const api = {
    ...base,
    setup: async (...a: Parameters<typeof base.setup>) => {
      uploads.push(a[2]);
      return base.setup(...a);
    },
    accept: async (...a: Parameters<typeof base.accept>) => {
      uploads.push(a[2]);
      return base.accept(...a);
    },
    signIn: async (...a: Parameters<typeof base.signIn>) =>
      net.down ? { ok: false as const, error: "unreachable" as const } : base.signIn(...a),
    keys: async (token: string) => {
      const stored = await base.keys(token);
      await net.keys();
      return stored;
    },
  };
  const storage = memory();
  const copy = createLocalCopy(memoryKeyValue());
  const session = createSession({ api, storage, derive, copy });
  const settled = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await copy.settled();
    flush();
  };
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  session.lock();
  expect((await session.unlock(PASSPHRASE)).ok).toBe(true);
  await settled();
  /** `meanwhile` happens once the server took the new keys and before its answer is here */
  const renew = async (meanwhile: () => unknown) => {
    const from = session.opened();
    const secretKey = session.device()?.secretKey;
    if (!from || !secretKey) throw new Error("locked");
    const server = {
      ...base,
      auditAction: async () => true,
      rekey: async (...a: Parameters<typeof base.rekey>) => {
        const answer = await base.rekey(...a);
        await meanwhile();
        flush();
        return answer;
      },
    };
    const input = { passphrase: PASSPHRASE, secretKey, rings: [], derive, me: undefined };
    const renewed = await renewKeys(server, from, input);
    if (!renewed.ok) throw new Error(renewed.error);
    const newSecretKey = renewed.value.secretKey.slice();
    const onScreen = await session.renewed(renewed.value, from);
    await settled();
    return { from, next: renewed.value.opened, onScreen, newSecretKey };
  };
  const id = encodeBytes(made.value.accountId);
  return { session, storage, copy, net, uploads, renew, settled, id, made: made.value };
};
type Device = Awaited<ReturnType<typeof device>>;

/** With the passphrase only: with the server, and from the offline copy */
const unlocksAgain = async ({ session, net, settled }: Device, newKey: Uint8Array) => {
  for (const down of [true, false]) {
    net.down = down;
    expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
    flush();
    expect(session.opened()?.keyBlock.ed.publicKey).toEqual(newKey);
    await settled();
    session.lock();
    flush();
  }
};
const gone = (opened: { accountKey: Uint8Array; keyBlock: { ed: { secretKey: Uint8Array } } }) =>
  overwritten(opened.accountKey) && overwritten(opened.keyBlock.ed.secretKey);

describe("the keys renewed while something else happens on the device", () => {
  it("opens the account under its new keys while it is still open", async () => {
    const d = await device();
    const { from, next, onScreen } = await d.renew(() => {});
    expect(onScreen).toBe(true);
    expect(d.session.opened()?.accountKey).toBe(next.accountKey);
    expect([gone(from), gone(next)]).toEqual([true, false]);
    d.session.lock();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("stays locked, overwrites the new keys and unlocks with the passphrase", async () => {
    const d = await device();
    const { next, onScreen, newSecretKey } = await d.renew(() => d.session.lock());
    expect(d.session.opened()).toBeUndefined();
    expect(onScreen).toBe(false);
    expect(gone(next)).toBe(true);
    expect(readDevice(d.storage)?.secretKey).toEqual(newSecretKey);
    expect(d.session.device()?.secretKey).toEqual(newSecretKey);
    expect(await d.copy.state(d.id)).toBeDefined();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("locks an account unlocked anew from the offline copy with the old keys", async () => {
    const d = await device();
    const again: (typeof d.session.opened extends () => infer O ? O : never)[] = [];
    const { next, onScreen } = await d.renew(async () => {
      d.session.lock();
      d.net.down = true;
      expect((await d.session.unlock(PASSPHRASE)).ok).toBe(true);
      flush();
      again.push(d.session.opened());
    });
    expect(onScreen).toBe(false);
    expect(d.session.opened()).toBeUndefined();
    expect(again[0] && gone(again[0])).toBe(true);
    expect(gone(next)).toBe(true);
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("keeps the new Secret Key when an unlock with the old one ends after the renewal", async () => {
    const d = await device();
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let unlocking: Promise<unknown> = Promise.resolve();
    // The new unlock has the old ciphertexts already when the server takes the new keys
    const { next, newSecretKey } = await d.renew(async () => {
      d.session.lock();
      flush();
      d.net.down = true;
      const kept = d.copy.keys;
      d.copy.keys = async (id) => {
        const stored = await kept(id);
        await waiting;
        return stored;
      };
      unlocking = d.session.unlock(PASSPHRASE);
      await new Promise((resolve) => setTimeout(resolve, 0));
      d.copy.keys = kept;
    });
    d.net.down = false;
    answer();
    expect(await unlocking).toEqual({ ok: true, value: true });
    await d.settled();
    expect(readDevice(d.storage)?.secretKey).toEqual(newSecretKey);
    expect(d.session.opened()?.keyBlock.ed.publicKey).toEqual(next.keyBlock.ed.publicKey);
    d.session.lock();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("leaves another account open and offers the renewed one after its lock", async () => {
    const d = await device();
    const { next, onScreen, newSecretKey } = await d.renew(async () => {
      d.session.lock();
      expect((await d.session.setUp("richtiger-code", OTHER)).ok).toBe(true);
      await d.settled();
    });
    const other = encodeBytes((d.uploads[1] as AccountUpload).accountId);
    expect(onScreen).toBe(false);
    expect(gone(next)).toBe(true);
    expect(d.session.accountIdText()).toBe(other);
    // Pairing a device takes both: the open account never goes with the other one's Secret Key
    expect(d.session.device()?.accountId).toBe(other);
    expect(await d.copy.keys(d.id)).toBeUndefined();
    d.session.lock();
    flush();
    expect(d.session.device()).toEqual({ accountId: d.id, secretKey: newSecretKey });
    expect((await d.session.unlock(PASSPHRASE)).ok).toBe(true);
    await d.settled();
    d.session.lock();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("stays on another company's screen; the home behind it has the new keys", async () => {
    const d = await device();
    const server = stateServer(d.uploads[0] as AccountUpload);
    expect((await d.session.companies.join(server.deps, "Müller", INVITATION)).ok).toBe(true);
    flush();
    const mueller = encodeBytes((d.uploads[1] as AccountUpload).accountId);
    const { from, next, onScreen } = await d.renew(async () => {
      expect((await d.session.companies.switchTo(mueller)).ok).toBe(true);
    });
    expect(onScreen).toBe(false);
    expect(d.session.companies.activeId()).toBe(mueller);
    expect(d.session.opened() && gone(d.session.opened() as never)).toBe(false);
    expect([gone(from), gone(next)]).toEqual([true, false]);
    expect((await d.session.companies.switchTo(d.id)).ok).toBe(true);
    flush();
    expect(d.session.opened()?.accountKey).toBe(next.accountKey);
    d.session.lock();
    expect(gone(next)).toBe(true);
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });
});
