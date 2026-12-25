// Issue #248, P-12: the device that reset the passphrase keeps the new stand as it sent it. Locked
// between the two writes of its offline copy (the button, the lock time) it must keep it as well: a
// lying server then plays the whole old answer back.
import type { Stored } from "@kennwort/core";
import { expect, it } from "vitest";
import { type KeyValue, memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";

const NEW = "Rohr Zange Ventil Kessel";

it("locked while the new stand is written: the forgotten passphrase stays out on the device that reset it", async () => {
  const server = fakeApi();
  const net = { lie: undefined as Stored | undefined };
  const api = {
    ...server,
    signIn: async (...args: Parameters<typeof server.signIn>) => {
      const honest = await server.signIn(...args);
      return net.lie ? { ok: true as const, token: "signed-in-0" } : honest;
    },
    keys: async (token: string) => net.lie ?? server.keys(token),
  };
  const data = memoryKeyValue();
  const during = { written: (_key: string) => {} };
  const store: KeyValue = {
    ...data,
    set: async (key, value, held) => {
      const kept = await data.set(key, value, held);
      during.written(key);
      return kept;
    },
  };
  const copy = createLocalCopy(store);
  const session = createSession({ api, storage: memory(), derive, copy });
  const settled = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await copy.settled();
  };
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  await settled();
  session.lock();
  expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  await settled();
  session.lock();
  const held = await server.keys("signed-in-0");
  if (!held) throw new Error("no keys");
  const before = { ...held };
  during.written = (key) => {
    if (key === "keys") session.lock();
  };
  expect((await session.recover(made.value.recoveryKey, NEW)).ok).toBe(true);
  await settled();
  during.written = () => {};
  session.lock();
  net.lie = before;
  expect(await session.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
});
