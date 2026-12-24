// Issue found in the review of #254 and the races found in the review of #257: the home account
// unlocked from the offline copy, the server back, and a switch to another company
import { type AccountUpload, encodeBytes, type Stored } from "@kennwort/core";
import { flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { createLocalCopy } from "../offline/local-copy.ts";
import { keepAccount } from "./offline-unlock.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession } from "./session.ts";
import { stateServer } from "./state-server.test-kit.ts";

const gate = () => {
  let open = () => {};
  const wait = new Promise<void>((r) => (open = r));
  return { wait, open };
};
const tick = () => new Promise((r) => setTimeout(r, 5));

/** Server as apps/server: one device, so each sign-in to an account ends its earlier session */
const world = async () => {
  const uploads: AccountUpload[] = [];
  const base = fakeApi();
  const live = new Map<string, { account: string; inner: string }>();
  const hooks = {
    down: false,
    deny: false,
    key: async () => {},
    keys: async (_t: string) => {},
    signIns: 0,
    keyTries: 0,
  };
  let n = 0;
  const issue = (id: Uint8Array, inner: string) => {
    const account = encodeBytes(id);
    for (const [t, s] of live) if (s.account === account) live.delete(t);
    const token = `session-${++n}`;
    live.set(token, { account, inner });
    return { ok: true, token } as const;
  };
  const api = {
    ...base,
    setup: async (...a: Parameters<typeof base.setup>) => {
      uploads.push(a[2]);
      return base.setup(...a);
    },
    signIn: async (...a: Parameters<typeof base.signIn>) => {
      if (hooks.down) return { ok: false, error: "unreachable" } as const;
      hooks.signIns++;
      const r = await base.signIn(...a);
      return r.ok ? issue(a[0], r.token) : r;
    },
    signInWithLoginKey: async (...a: Parameters<typeof base.signInWithLoginKey>) => {
      hooks.keyTries++;
      await hooks.key();
      if (hooks.down) return { ok: false, error: "unreachable" } as const;
      if (hooks.deny) return { ok: false, error: "denied" } as const;
      const r = await base.signInWithLoginKey(...a);
      return r.ok ? issue(a[0], r.token) : r;
    },
    keys: async (token: string): Promise<Stored | undefined> => {
      await hooks.keys(token);
      const s = live.get(token);
      return s && base.keys(s.inner);
    },
  };
  const data = new Map<string, string>();
  const copy = createLocalCopy({
    get: async (k) => data.get(k),
    set: async (k, v) => void data.set(k, v),
    clear: async () => data.clear(),
  });
  const session = createSession({ api, storage: memory(), derive, copy });
  await session.setUp("richtiger-code", PASSPHRASE);
  flush();
  const upload = uploads[0] as AccountUpload;
  const further = await session.companies.setUp(
    stateServer(upload).deps,
    "Müller",
    "richtiger-code",
    "Mia Müller",
  );
  if (!further.ok) throw new Error("further");
  flush();
  const home = session.opened();
  if (!home) throw new Error("open");
  await copy.useAccount(encodeBytes(home.accountId));
  await keepAccount(copy, upload, home);
  session.lock();
  flush();
  hooks.down = true;
  expect(await session.unlock(PASSPHRASE)).toEqual({ ok: true, value: true });
  flush();
  expect(session.companies.home()?.token).toBe("");
  hooks.down = false;
  return {
    session,
    hooks,
    live,
    data,
    further: further.value,
    homeId: encodeBytes(home.accountId),
  };
};

it("leaves the home a live session when the background try runs at the same time", async () => {
  const w = await world();
  const slow = gate();
  let first = true;
  // the background try has its token; its next answer is slow
  w.hooks.keys = async () => {
    if (first) {
      first = false;
      await slow.wait;
    }
  };
  const background = w.session.reconnect();
  await tick();
  const switching = w.session.companies.switchTo(w.further);
  // B signed in and its keys answer arrives after A's
  const second = gate();
  w.hooks.keys = async () => {
    await second.wait;
  };
  await tick();
  slow.open();
  await background;
  flush();
  await tick();
  second.open();
  expect(await switching).toEqual({ ok: true, value: true });
  flush();
  const token = w.session.companies.home()?.token ?? "";
  expect(token).not.toBe("");
  expect([...w.live.keys()]).toContain(token);
});

it("leaves the home a live session when both tries start at once", async () => {
  const w = await world();
  w.hooks.key = tick as () => Promise<void>;
  w.hooks.keys = tick as () => Promise<void>;
  const background = w.session.reconnect();
  const switching = w.session.companies.switchTo(w.further);
  await background;
  expect(await switching).toEqual({ ok: true, value: true });
  flush();
  expect([...w.live.keys()]).toContain(w.session.companies.home()?.token);
});

it("opens nothing when locked while the home signs in", async () => {
  const w = await world();
  const g = gate();
  w.hooks.key = () => g.wait;
  const switching = w.session.companies.switchTo(w.further);
  const key = w.session.opened()?.accountKey as Uint8Array;
  w.session.lock();
  flush();
  g.open();
  expect(await switching).toEqual({ ok: false, error: "unexpected" });
  flush();
  expect(w.session.opened()).toBeUndefined();
  expect(w.session.companies.home()).toBeUndefined();
  expect(key.every((b) => b === 0)).toBe(true);
});

it("switches after one refused try when the passphrase changed elsewhere", async () => {
  const w = await world();
  w.hooks.deny = true;
  const loginKey = w.session.opened()?.loginKey as Uint8Array;
  expect(await w.session.companies.switchTo(w.further)).toEqual({ ok: true, value: true });
  flush();
  expect(w.session.companies.activeId()).toBe(w.further);
  expect(loginKey.every((b) => b === 0)).toBe(true);
  expect(w.hooks.keyTries).toBe(1);
  expect(w.session.companies.home()?.token).toBe("");
});

it("keeps only the home in the offline copy", async () => {
  const w = await world();
  await w.session.companies.switchTo(w.further);
  flush();
  await tick();
  expect(w.data.get("account")).toBe(w.homeId);
  expect(JSON.parse(w.data.get("keys") ?? "{}").accountId).toBe(w.homeId);
});

it("has a live session on the way back after both tries", async () => {
  const w = await world();
  w.hooks.key = tick as () => Promise<void>;
  w.hooks.keys = tick as () => Promise<void>;
  const background = w.session.reconnect();
  await w.session.companies.switchTo(w.further);
  await background;
  flush();
  await w.session.companies.switchTo(w.homeId);
  flush();
  await w.session.reconnect();
  flush();
  expect([...w.live.keys()]).toContain(w.session.opened()?.token);
});

it("puts nothing on screen when locked and unlocked anew meanwhile", async () => {
  const w = await world();
  const g = gate();
  w.hooks.key = () => g.wait;
  const orig = w.hooks.keys;
  let n = 0;
  w.hooks.keys = async () => {
    if (n++ === 0) await g.wait;
  };
  const switching = w.session.companies.switchTo(w.further);
  await tick();
  w.session.lock();
  flush();
  w.hooks.keys = orig;
  expect((await w.session.unlock(PASSPHRASE)).ok).toBe(true);
  flush();
  g.open();
  await switching;
  flush();
  expect(w.session.companies.activeId()).toBe(w.homeId);
});

it("signs the home in again before another company goes on screen", async () => {
  const w = await world();
  expect(await w.session.companies.switchTo(w.further)).toEqual({ ok: true, value: true });
  flush();
  expect(w.session.companies.activeId()).toBe(w.further);
  const home = w.session.companies.home();
  expect(home && encodeBytes(home.accountId)).toBe(w.homeId);
  expect([...w.live.keys()]).toContain(home?.token);
  expect(home?.loginKey).toBeUndefined();
});

afterEach(() => {
  vi.useRealTimers();
});

/** The first sign-in with the kept key never gets an answer, every later one does */
const hangFirstTry = (hooks: { key: () => Promise<void> }) => {
  let first = true;
  hooks.key = () => {
    if (!first) return Promise.resolve();
    first = false;
    return new Promise<void>(() => {});
  };
};

it("switches after three seconds when the background try gets no answer", async () => {
  const w = await world();
  hangFirstTry(w.hooks);
  void w.session.reconnect();
  await tick();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const switching = w.session.companies.switchTo(w.further);
  await vi.advanceTimersByTimeAsync(2999);
  flush();
  expect(w.session.companies.activeId()).toBe(w.homeId);
  await vi.advanceTimersByTimeAsync(1);
  expect(await switching).toEqual({ ok: true, value: true });
  flush();
  expect(w.session.companies.activeId()).toBe(w.further);
});

it("signs in anew when locked and unlocked offline during a try without an answer", async () => {
  const w = await world();
  hangFirstTry(w.hooks);
  void w.session.reconnect();
  await tick();
  w.session.lock();
  flush();
  w.hooks.down = true;
  expect((await w.session.unlock(PASSPHRASE)).ok).toBe(true);
  flush();
  w.hooks.down = false;
  expect(await w.session.reconnect()).toBe(true);
  flush();
  expect([...w.live.keys()]).toContain(w.session.opened()?.token);
});
