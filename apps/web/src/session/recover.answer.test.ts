// Issue #322, P-12: the server's answer to the new ways into the account gets lost. The app asks what
// counts now; while nobody can say, the person holds the new kit and the old one, and one of them opens
import { encodeBytes } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { readDevice } from "./device.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession, type NewKeys } from "./session.ts";

const NEW = "Rohr Zange Ventil Kessel";

/**
 * A device that recovers while the connection breaks: `arrives` says whether the new ways reach the
 * server, `back` whether the server answers again right after
 */
const recovering = async (where: "known" | "new", net: { arrives: boolean; back: boolean }) => {
  const server = fakeApi();
  const setup = createSession({ api: server, storage: memory(), derive });
  const made = await setup.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  setup.lock();
  const old = made.value;
  const id = encodeBytes(old.accountId);
  const storage = memory();
  if (where === "known") {
    const before = createSession({ api: server, storage, derive });
    expect((await before.unlock(PASSPHRASE, old.secretKey, id)).ok).toBe(true);
    before.lock();
  }
  const line = { cut: false };
  const session = createSession({
    api: {
      ...server,
      keys: async (token) => (line.cut ? undefined : server.keys(token)),
      replaceUnlock: async (...args) => {
        if (net.arrives) expect(await server.replaceUnlock(...args)).toBe("ok");
        line.cut = !net.back;
        return "unreachable";
      },
    },
    storage,
    derive,
  });
  const shown: NewKeys[] = [];
  const result = await session.recover(old.recoveryKey, NEW, id, (keys) => void shown.push(keys));
  const kit = shown.at(-1);
  if (!kit) throw new Error("no kit shown");
  /** Another browser with nothing but a kit */
  const elsewhere = () => createSession({ api: server, storage: memory(), derive });
  const opensWith = async ({ recoveryKey }: NewKeys) =>
    (await elsewhere().recover(recoveryKey, "Schelle Muffe Bogen Winkel", id)).ok;
  return { result, session, storage, old, kit, id, elsewhere, opensWith };
};

describe.each(["known", "new"] as const)("the answer is lost on a %s device", (where) => {
  it("asks the server, which took the new ways: open, with the new kit", async () => {
    const r = await recovering(where, { arrives: true, back: true });
    expect(r.result).toEqual({ ok: true, value: r.kit });
    expect(r.session.opened()).toBeDefined();
    expect(readDevice(r.storage)?.secretKey).toEqual(r.kit.secretKey);
    expect(await r.opensWith(r.kit)).toBe(true);
  });

  it("asks the server, which has not got them, but may yet: open, and the old kit still counts", async () => {
    const r = await recovering(where, { arrives: false, back: true });
    expect(r.result).toEqual({ ok: false, error: "unconfirmed" });
    expect(r.session.opened()).toBeUndefined();
    expect(await r.opensWith(r.old)).toBe(true);
  });

  it.each([true, false])("cannot ask, arrived %s: one of the two kits opens", async (arrives) => {
    const r = await recovering(where, { arrives, back: false });
    expect(r.result).toEqual({ ok: false, error: "unconfirmed" });
    expect(r.session.opened()).toBeUndefined();
    expect(await r.opensWith(arrives ? r.old : r.kit)).toBe(false);
    expect(await r.opensWith(arrives ? r.kit : r.old)).toBe(true);
  });

  it("cannot ask: the new passphrase opens with the new kit, and the device keeps nothing new", async () => {
    const r = await recovering(where, { arrives: true, back: false });
    expect(readDevice(r.storage)?.secretKey).toEqual(
      where === "known" ? r.old.secretKey : undefined,
    );
    expect((await r.elsewhere().unlock(NEW, r.kit.secretKey, r.id)).ok).toBe(true);
  });
});

it("shows the new kit before anything is sent, so that closing the app loses no way in", async () => {
  const order: string[] = [];
  const server = fakeApi();
  const session = createSession({
    api: {
      ...server,
      replaceUnlock: async (...args) => {
        order.push("sent");
        return server.replaceUnlock(...args);
      },
    },
    storage: memory(),
    derive,
  });
  const made = await session.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  session.lock();
  const shown = () => void order.push("shown");
  expect((await session.recover(made.value.recoveryKey, NEW, undefined, shown)).ok).toBe(true);
  expect(order).toEqual(["shown", "sent"]);
});
