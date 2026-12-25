/** One device with an unlocked account and an offline copy, and renewals of its keys (P-12) */
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { type AccountUpload, encodeBytes } from "@kennwort/core";
import { overwritten } from "@kennwort/crypto";
import { flush } from "solid-js";
import { expect } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession, type SessionDeps } from "./session.ts";

export const OTHER = "Rohr Zange Ventil Kessel";
export const INVITATION = {
  id: "BQUFBQUFBQUFBQUFBQUFBQ",
  token: "einladung",
  rootFingerprint: new Uint8Array(32).fill(7),
  secret: new Uint8Array(32).fill(8),
};

/** Jonas's account unlocked on a device with an offline copy, and one renewal of its keys */
export const device = async () => {
  const uploads: AccountUpload[] = [];
  const base = fakeApi();
  const net = { down: false, keys: async () => {}, signIn: base.signIn };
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
      net.down ? { ok: false as const, error: "unreachable" as const } : net.signIn(...a),
    keys: async (token: string) => {
      const stored = await base.keys(token);
      await net.keys();
      return stored;
    },
  };
  const storage = memory();
  const copy = createLocalCopy(memoryKeyValue());
  const clock = { now: Date.now() };
  const pass: { unlock?: () => Promise<unknown> } = {};
  const flows = { unlock: () => pass.unlock?.() };
  const deps = { api, storage, derive, copy, passkeys: {}, flows, now: () => clock.now };
  /** Another tab, or the page loaded anew */
  const tab = () => createSession(deps as unknown as SessionDeps);
  const session = tab();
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
    const waits = session.renewal(from.accountId, secretKey, derive);
    const input = { passphrase: PASSPHRASE, secretKey, rings: [], ...waits, me: undefined };
    const renewed = await renewKeys(server, from, input);
    if (!renewed.ok) throw new Error(renewed.error);
    const newSecretKey = renewed.value.secretKey.slice();
    const onScreen = await session.renewed(renewed.value, from);
    await settled();
    return { from, next: renewed.value.opened, onScreen, newSecretKey };
  };
  const id = encodeBytes(made.value.accountId);
  return {
    base,
    tab,
    clock,
    pass,
    session,
    storage,
    copy,
    net,
    uploads,
    renew,
    settled,
    id,
    made: made.value,
  };
};
export type Device = Awaited<ReturnType<typeof device>>;

/** With the passphrase only: with the server, and from the offline copy */
export const unlocksAgain = async ({ session, net, settled }: Device, newKey: Uint8Array) => {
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
export const gone = (opened: {
  accountKey: Uint8Array;
  keyBlock: { ed: { secretKey: Uint8Array } };
}) => overwritten(opened.accountKey) && overwritten(opened.keyBlock.ed.secretKey);
