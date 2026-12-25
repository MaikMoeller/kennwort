/**
 * What the tests of unlocking with fingerprint or face share (#277): a phone in memory with a
 * Keystore that seals with AES-256-GCM like Android's, a finger, a boot counter and a clock, and the
 * session on it with the server of the session tests.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { Call } from "@kennwort/client/session/api.ts";
import { encodeBytes, type Stored } from "@kennwort/core";
import { flush } from "solid-js";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "../session/session.test-kit.ts";
import { createSession } from "../session/session.ts";
import { connectBiometric } from "./biometric.ts";
import type { NativeBiometric, NativeError, NativeStatus } from "./biometric-native.ts";

export const HOUR = 60 * 60 * 1000;

/** The phone: its keys, what happens at the sensor, and what the plugin was asked */
export const fakePhone = () => {
  const keys = new Map<string, { key: Uint8Array; valid: boolean }>();
  const phone = {
    usable: "ready" as NativeStatus["usable"],
    boot: 7,
    elapsed: 2 * HOUR,
    /** What the sensor says next; undefined is a finger the phone knows */
    refuses: undefined as NativeError | undefined,
    /** Runs while Android's dialog is up */
    during: () => {},
    /** Holds back the next answer about the status, taken before; for what happens meanwhile */
    statusAfter: undefined as Promise<void> | undefined,
    asked: [] as string[],
    /** The very arrays handed to the webview and taken from it, to see them overwritten */
    plain: [] as Uint8Array[],
    keys,
    restart: () => {
      phone.boot += 1;
      phone.elapsed = 60_000;
    },
    /** As KeyPermanentlyInvalidatedException: every key bound to the enrolled fingers is gone */
    enrolFinger: () => {
      for (const entry of keys.values()) entry.valid = false;
    },
  };
  const native: NativeBiometric = {
    status: async (account) => {
      const held = keys.get(account);
      const key = held ? (held.valid ? "valid" : "invalidated") : "missing";
      const now = { usable: phone.usable, key, boot: phone.boot, elapsed: phone.elapsed } as const;
      await phone.statusAfter;
      return now;
    },
    seal: async (account, aad, plain) => {
      phone.asked.push("seal");
      const key = randomBytes(32);
      keys.set(account, { key, valid: true });
      const taken = Uint8Array.from(plain);
      phone.plain.push(plain);
      phone.during();
      if (phone.refuses) return { ok: false, error: phone.refuses };
      const nonce = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(aad);
      const body = Buffer.concat([cipher.update(taken), cipher.final(), cipher.getAuthTag()]);
      return { ok: true, value: Uint8Array.from([...nonce, ...body]) };
    },
    open: async (account, aad, sealed) => {
      phone.asked.push("open");
      const held = keys.get(account);
      if (!held?.valid) return { ok: false, error: "invalidated" };
      phone.during();
      if (phone.refuses) return { ok: false, error: phone.refuses };
      try {
        const cipher = createDecipheriv("aes-256-gcm", held.key, sealed.slice(0, 12))
          .setAAD(aad)
          .setAuthTag(sealed.slice(-16));
        const body = Buffer.concat([cipher.update(sealed.slice(12, -16)), cipher.final()]);
        const value = Uint8Array.from(body);
        phone.plain.push(value);
        return { ok: true, value };
      } catch {
        return { ok: false, error: "failed" };
      }
    },
    drop: async (account) => {
      phone.asked.push("drop");
      keys.delete(account);
    },
  };
  return { phone, native };
};

const wire = ({ accountId, accountSalt, keyBlock, state, stateCounter, unlock }: Stored) => ({
  accountId: encodeBytes(accountId),
  accountSalt: encodeBytes(accountSalt),
  keyBlock: encodeBytes(keyBlock),
  state: encodeBytes(state),
  stateCounter,
  unlock: { passphrase: encodeBytes(unlock.passphrase), recovery: encodeBytes(unlock.recovery) },
});

/** Something that happens only when `go` is called */
export const held = () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { wait: promise, go: () => resolve() };
};

/** The box as the app's storage holds it */
export const RECORD = "kennwort-biometric";

/** Jonas's phone: the account set up and unlocked with the passphrase, fingerprint still off */
export const jonasPhone = async () => {
  const server = fakeApi();
  const net = {
    online: true,
    signedOut: false,
    broken: false,
    /** The server plays these ciphertexts back */
    lie: undefined as Stored | undefined,
    /** Holds back the server's next answer to the token of the box, given before */
    answerAfter: undefined as Promise<void> | undefined,
  };
  const unreachable = { ok: false as const, error: "unreachable" as const };
  const api = {
    ...server,
    signIn: async (...args: Parameters<typeof server.signIn>) =>
      net.online ? server.signIn(...args) : unreachable,
    keys: async (token: string) => (net.online ? server.keys(token) : undefined),
  };
  const requests: string[] = [];
  const call: Call = async (method, path, body, token) => {
    requests.push(JSON.stringify([method, path, body ?? null, token ?? null]));
    if (!net.online) return { status: 0, json: undefined };
    if (net.signedOut) {
      await net.answerAfter;
      return { status: 401, json: { error: "unauthorized" } };
    }
    if (net.broken) return { status: 502, json: undefined };
    const stored = net.lie ?? (await server.keys(token ?? ""));
    return stored ? { status: 200, json: wire(stored) } : { status: 401, json: undefined };
  };
  const { phone, native } = fakePhone();
  const storage = memory();
  const copy = createLocalCopy(memoryKeyValue());
  const start = (deviceId = "AAAAAAAAAAAAAAAAAAAAAA") => {
    const session = createSession({
      api,
      storage,
      derive,
      copy,
      biometric: connectBiometric({ native, call, deviceId }),
    });
    const { biometric } = session;
    if (!biometric) throw new Error("no biometric");
    return { session, biometric };
  };
  const { session, biometric } = start();
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  /** What the session does without being waited for is done */
  const idle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await copy.settled();
    flush();
  };
  await idle();
  session.lock();
  flush();
  if (!(await session.unlock(PASSPHRASE)).ok) throw new Error("not unlocked");
  await idle();
  const lock = () => {
    session.lock();
    flush();
  };
  /** Turned on and locked again, as the person leaves it */
  const turnedOn = async () => {
    const result = await biometric.turnOn(PASSPHRASE);
    if (!result.ok) throw new Error(result.error);
    await idle();
    lock();
  };
  const accountId = encodeBytes(made.value.accountId);
  const record = () => JSON.parse(storage.getItem(RECORD) ?? "null") as Record<string, unknown>;
  const tamper = (change: Record<string, unknown>) =>
    storage.setItem(RECORD, JSON.stringify({ ...record(), ...change }));
  const parts = { session, biometric, phone, net, server, api, storage, copy, requests };
  return { ...parts, made: made.value, accountId, start, idle, lock, turnedOn, record, tamper };
};
