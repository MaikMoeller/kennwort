// Issue #248: the account state written with a forgotten passphrase (P-12) must
// carry what this device knows, as every other write of it does (docs/sicherheitsdesign.md on the
// account state: each device merges it with its own before it writes it back)
import { encodeBytes, isRetiredBox, openState, type Stored } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { changeOwnPassphrase } from "../account/passphrase-change.ts";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";

const SECOND = "Rohr Zange Ventil Kessel";
const THIRD = "Dichtung Pumpe Flansch Hahn";
const AFTER_RESET = "Schelle Muffe Bogen Winkel";
const TOKEN = "signed-in-0";

const idle = async (copy: ReturnType<typeof createLocalCopy>) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await copy.settled();
};

/** Jonas on his laptop, and the phone that knows the account and unlocked once */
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
  const device = () => {
    const copy = createLocalCopy(memoryKeyValue());
    return { copy, session: createSession({ api, storage: memory(), derive, copy }) };
  };
  const laptop = device();
  const made = await laptop.session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  // Setup leaves the account open without a session of the passphrase: unlock for one
  laptop.session.lock();
  expect(await laptop.session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  await idle(laptop.copy);
  const phone = device();
  const id = encodeBytes(made.value.accountId);
  expect((await phone.session.unlock(PASSPHRASE, made.value.secretKey, id)).ok).toBe(true);
  await idle(phone.copy);
  phone.session.lock();
  const held = async () => {
    const stored = await server.keys(TOKEN);
    if (!stored) throw new Error("no keys");
    return stored;
  };
  const reset = async () => {
    const recovered = await laptop.session.recover(made.value.recoveryKey, AFTER_RESET);
    if (!recovered.ok) throw new Error(recovered.error);
    await idle(laptop.copy);
  };
  return { api, net, laptop, phone, id, accountId: made.value.accountId, held, reset };
};

describe("the passphrase forgotten on a device that knows more than the server serves", () => {
  // docs/backup.md: the server restored from a backup made before the passphrase was changed; the
  // way out it names is "Passphrase vergessen?" with the recovery kit
  const restored = async () => {
    const j = await jonas();
    const { laptop } = j;
    const backup = { ...(await j.held()) };
    const change = async (current: string, next: string) =>
      expect(await changeOwnPassphrase(j.api, laptop.session, { current, next }, derive)).toEqual({
        ok: true,
      });
    await change(PASSPHRASE, SECOND);
    const second = { ...(await j.held()) };
    await change(SECOND, THIRD);
    const third = { ...(await j.held()) };
    await idle(laptop.copy);
    laptop.session.lock();
    // The restore: the server holds the account as it was in the backup
    Object.assign(await j.held(), backup);
    await j.reset();
    return { ...j, backup, second, third };
  };

  it("names every box this device saw replaced in the state it writes, not only the last", async () => {
    const { laptop, accountId, held, backup, second, third } = await restored();
    const accountKey = laptop.session.opened()?.accountKey ?? new Uint8Array(32);
    const { stateCounter, state } = await held();
    const written = openState(accountKey, accountId, stateCounter, state);
    if (!written.ok) throw new Error(written.error);
    const names = (stored: Stored) => isRetiredBox(written.value, stored.unlock.passphrase);
    expect([backup, second, third].map(names)).toEqual([true, true, true]);
  });

  it("another device that unlocked since stays locked when such a box is played back", async () => {
    const { phone, net, held, second } = await restored();
    expect(await phone.session.unlock(AFTER_RESET)).toEqual({ ok: true, value: true });
    await idle(phone.copy);
    phone.session.lock();
    net.lie = { ...(await held()), accountSalt: second.accountSalt, unlock: second.unlock };
    expect(await phone.session.unlock(SECOND)).toEqual({ ok: false, error: "rolled-back" });
  });
});

describe("the same knowledge after a change in the settings (control)", () => {
  it("changePassphrase writes the names this device knows, also onto an older served state", async () => {
    const { api, laptop, phone, net, held } = await jonas();
    const first = { ...(await held()) };
    const change = async (current: string, next: string) =>
      expect(await changeOwnPassphrase(api, laptop.session, { current, next }, derive)).toEqual({
        ok: true,
      });
    await change(PASSPHRASE, SECOND);
    // Only the account state is an older one again: the box is the current one
    const { state, stateCounter } = first;
    Object.assign(await held(), { state, stateCounter });
    await change(SECOND, THIRD);
    expect(await phone.session.unlock(THIRD)).toEqual({ ok: true, value: true });
    await idle(phone.copy);
    phone.session.lock();
    net.lie = { ...(await held()), accountSalt: first.accountSalt, unlock: first.unlock };
    expect(await phone.session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
  });
});
