// Issue #248: which boxes the reset with the Recovery Key (P-12) names, and that it sends nothing
// else of what this device kept
import { encodeBytes, isRetiredBox, openState, type Stored } from "@kennwort/core";
import { expect, it } from "vitest";
import { changeOwnPassphrase } from "../account/passphrase-change.ts";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";

const ON_PHONE = "Rohr Zange Ventil Kessel";
const AFTER_RESET = "Schelle Muffe Bogen Winkel";
const TOKEN = "signed-in-0";

/** Jonas on his laptop and his phone, both unlocked once; `writeState` as apps/server */
const jonas = async () => {
  const server = fakeApi();
  const net = { lie: undefined as Stored | undefined };
  const api = {
    ...server,
    signIn: async (...args: Parameters<typeof server.signIn>) => {
      const honest = await server.signIn(...args);
      return net.lie ? { ok: true as const, token: TOKEN } : honest;
    },
    keys: async (token: string) => net.lie ?? server.keys(token),
  };
  const held = async () => {
    const stored = await server.keys(TOKEN);
    if (!stored) throw new Error("no keys");
    return stored;
  };
  const writeState = async (_token: string, state: Uint8Array, stateCounter: number) => {
    Object.assign(await held(), { state, stateCounter });
    return { ok: true as const };
  };
  const device = () => {
    const copy = createLocalCopy(memoryKeyValue());
    const session = createSession({ api, storage: memory(), derive, copy });
    const lock = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await copy.settled();
      session.lock();
    };
    return { session, lock };
  };
  const [laptop, phone] = [device(), device()];
  const made = await laptop.session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  const { accountId, secretKey, recoveryKey } = made.value;
  await laptop.lock();
  expect((await laptop.session.unlock(PASSPHRASE)).ok).toBe(true);
  expect((await phone.session.unlock(PASSPHRASE, secretKey, encodeBytes(accountId))).ok).toBe(true);
  /** The reset on the laptop, and the account state the server holds after it */
  const reset = async () => {
    expect((await laptop.session.recover(recoveryKey, AFTER_RESET)).ok).toBe(true);
    const accountKey = laptop.session.opened()?.accountKey ?? new Uint8Array(32);
    const { state, stateCounter } = await held();
    const written = openState(accountKey, accountId, stateCounter, state);
    if (!written.ok) throw new Error(written.error);
    return written.value;
  };
  return { api, net, held, laptop, phone, reset, stateApi: { keys: api.keys, writeState } };
};

it("names the served box too when the copy holds an older one: changed on the phone, forgotten on the laptop", async () => {
  const { api, net, held, laptop, phone, reset } = await jonas();
  // The laptop's copy keeps the box from before the change
  await laptop.lock();
  const first = { ...(await held()) };
  const passphrases = { current: PASSPHRASE, next: ON_PHONE };
  expect(await changeOwnPassphrase(api, phone.session, passphrases, derive)).toEqual({ ok: true });
  const second = { ...(await held()) };
  const written = await reset();
  const named = ({ unlock }: Stored) => isRetiredBox(written, unlock.passphrase);
  expect([first, second].map(named)).toEqual([true, true]);
  await laptop.lock();
  net.lie = second;
  expect(await laptop.session.unlock(ON_PHONE)).toEqual({ ok: false, error: "rolled-back" });
});

it("sends the names only: what else this device kept stays in its own state", async () => {
  const { held, laptop, reset, stateApi } = await jonas();
  const backup = { ...(await held()) };
  const neverSave = ["bank.example"];
  const saved = await laptop.session.updateState(stateApi, (state) => ({ ...state, neverSave }));
  expect(saved.ok).toBe(true);
  await laptop.lock();
  // A backup from before that is restored (docs/backup.md)
  Object.assign(await held(), backup);
  expect((await reset()).neverSave).toEqual([]);
  expect(laptop.session.opened()?.state.neverSave).toEqual(neverSave);
});
