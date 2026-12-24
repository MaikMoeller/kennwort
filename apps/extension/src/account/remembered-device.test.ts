import { withWebLocks } from "@kennwort/client/session/web-locks.test-kit.ts";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import type { DiskArea } from "../disk-state.ts";
import { DEVICE_ITEM, KEYS_ITEM } from "../session-keys.ts";
import {
  accountServer,
  PASSPHRASE,
  SERVER,
  popupSetup as setup,
  stored,
} from "./popup.test-kit.ts";
import { createPopupAccount } from "./popup-account.ts";

// #269: the account this device remembers over a restart of the browser, when things go wrong
const failing = async () => Promise.reject(new Error("no database"));
const broken: DiskArea = { get: failing, set: failing, remove: failing };

describe("a browser that remembers nothing", () => {
  it.each([
    ["without a database", undefined, { ok: true }],
    // It cannot tell whether one from before is still there, so it says so
    ["with one that fails", broken, { ok: false, error: "not-forgotten" }],
  ])("works as before until it closes, %s", async (_name, deviceDisk, forgotten) => {
    const { account, input, reopen, restart } = setup({ deviceDisk });
    expect(await account.connect(input)).toEqual({ ok: true });
    await account.lock();
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("locked");
    expect(await again.unlock(PASSPHRASE)).toEqual({ ok: true });
    const { account: later } = restart();
    await later.restore();
    flush();
    expect(later.phase()).toBe("connect");
    expect(await again.forget()).toEqual(forgotten);
    // No dead end: the session area let go, so the popup asks to connect when it opens again
    const next = reopen();
    await next.restore();
    flush();
    expect(next.phase()).toBe("connect");
  });

  it("does not show the account from before once another one could not be written", async () => {
    const { account, input, deviceDisk, deps } = setup();
    deviceDisk.items.set(DEVICE_ITEM, { old: true });
    const full = { ...deps.deviceDisk, set: failing } as DiskArea;
    await account.connect(input);
    await createPopupAccount({ ...deps, deviceDisk: full }).connect(input);
    expect(deviceDisk.items.size).toBe(0);
  });
});

describe("the account from before #269, in the session area only", () => {
  it("is remembered with the next unlock", async () => {
    const { account, input, deviceDisk, reopen } = setup();
    await account.connect(input);
    await account.lock();
    deviceDisk.items.clear();
    const updated = reopen();
    await updated.restore();
    expect(await updated.unlock(PASSPHRASE)).toEqual({ ok: true });
    expect(deviceDisk.items.has(DEVICE_ITEM)).toBe(true);
  });
});

describe("nothing is remembered before it worked", () => {
  it("keeps no account of a failed connection", async () => {
    const { account, input, deviceDisk } = setup();
    await account.connect({ ...input, passphrase: "falsch" });
    expect(deviceDisk.items.size).toBe(0);
  });
});

describe("more than one popup", () => {
  it("does not bring back an account another popup forgot", async () => {
    const { account, input, area, disk, deviceDisk, reopen } = setup();
    await account.connect(input);
    await account.lock();
    const other = reopen();
    await other.restore();
    await other.forget();
    expect(await account.unlock(PASSPHRASE)).toEqual({ ok: false, error: "account-changed" });
    flush();
    expect(account.phase()).toBe("connect");
    for (const kept of [area, disk, deviceDisk]) expect(kept.items.size).toBe(0);
  });

  it("does not bring it back either when it was forgotten while the server answered", async () => {
    await withWebLocks(async () => {
      const { account, input, area, disk, deviceDisk, reopen, server } = setup();
      await account.connect(input);
      await account.lock();
      const other = reopen();
      await other.restore();
      const keys = server.api.keys;
      server.api.keys = async (token) => {
        await other.forget();
        return keys(token);
      };
      expect(await account.unlock(PASSPHRASE)).toEqual({ ok: false, error: "account-changed" });
      flush();
      expect(account.phase()).toBe("connect");
      for (const kept of [area, disk, deviceDisk]) expect(kept.items.size).toBe(0);
    });
  });

  // Review of #269: the passphrase typed for the account shown must not reach another one's server
  it("signs in nowhere when another popup connected another account meanwhile", async () => {
    const { input, deps, server } = setup();
    const other = accountServer();
    const signedInAt: string[] = [];
    const apiFor: typeof deps.apiFor = (device) => {
      const { api } = device.server === SERVER ? server : other;
      const signIn: typeof api.signIn = (...given) => {
        signedInAt.push(device.server);
        return api.signIn(...given);
      };
      return { ...api, signIn };
    };
    const first = createPopupAccount({ ...deps, apiFor });
    await first.connect(input);
    await first.lock();
    const second = createPopupAccount({ ...deps, apiFor });
    await second.restore();
    await second.forget();
    const { accountId, secretKey } = other;
    const elsewhere = { server: "https://b.test", accountId, secretKey, passphrase: PASSPHRASE };
    expect(await second.connect(elsewhere)).toEqual({ ok: true });
    await second.lock();
    signedInAt.length = 0;
    expect(await first.unlock(PASSPHRASE)).toEqual({ ok: false, error: "account-changed" });
    flush();
    expect(signedInAt).toEqual([]);
    expect(first.device()?.server).toBe("https://b.test");
    expect(await first.unlock(PASSPHRASE)).toEqual({ ok: true });
  });

  it("writes no account state from a popup still open once another one forgot the account", async () => {
    const { account, input, disk, reopen, server } = setup();
    await account.connect(input);
    const other = reopen();
    await other.restore();
    await account.forget();
    const written = await other.updateState(server.api, (state) => ({ ...state, policy: 7 }));
    expect(written.ok).toBe(true);
    expect(disk.items.size).toBe(0);
  });

  it("unlocks with the Secret Key another popup entered meanwhile", async () => {
    const { account, input, deps, area, deviceDisk } = setup();
    await account.connect(input);
    await account.lock();
    const right = stored(deviceDisk);
    // This popup opened while an old Secret Key was still kept
    const old = structuredClone(area.items.get(DEVICE_ITEM)) as Record<string, number[]>;
    area.items.set(DEVICE_ITEM, { ...old, secret: new Array(16).fill(9) });
    const stale = createPopupAccount(deps);
    await stale.restore();
    area.items.set(DEVICE_ITEM, old);
    expect(await stale.unlock(PASSPHRASE)).toEqual({ ok: true });
    expect(stored(deviceDisk)).toBe(right);
  });
});

describe('"Anderes Konto" on a disk that does not let go', () => {
  it("says so, stays with the account and deletes it at the next try", async () => {
    const { input, deps, area, deviceDisk } = setup();
    const stuck = { now: true };
    const disk = {
      ...deps.deviceDisk,
      remove: async (key: string) => {
        if (stuck.now) throw new Error("I/O error");
        await deps.deviceDisk?.remove(key);
      },
    } as DiskArea;
    const account = createPopupAccount({ ...deps, deviceDisk: disk });
    await account.connect(input);
    expect(await account.forget()).toEqual({ ok: false, error: "not-forgotten" });
    flush();
    expect(account.phase()).toBe("locked");
    expect(area.items.has(KEYS_ITEM)).toBe(false);
    stuck.now = false;
    expect(await account.forget()).toEqual({ ok: true });
    flush();
    expect(account.phase()).toBe("connect");
    expect(deviceDisk.items.size).toBe(0);
  });
});

// The keys were renewed on another device, or the account recovered: the Secret Key kept is old
describe("an old Secret Key", () => {
  it("is replaced by entering the new one, and the device stays the same to the server", async () => {
    const { account, input, area, deviceDisk, restart } = setup();
    await account.connect(input);
    const deviceId = account.device()?.deviceId;
    await account.lock();
    for (const kept of [area, deviceDisk]) {
      const device = kept.items.get(DEVICE_ITEM) as object;
      kept.items.set(DEVICE_ITEM, { ...device, secret: new Array(16).fill(9) });
    }
    const { account: later } = restart();
    await later.restore();
    expect(await later.unlock(PASSPHRASE)).toEqual({ ok: false, error: "wrong-passphrase" });
    flush();
    expect(later.phase()).toBe("locked");
    // A mistake on the way loses nothing: the account stays known
    expect((await later.connect({ ...input, passphrase: "falsch" })).ok).toBe(false);
    expect(deviceDisk.items.has(DEVICE_ITEM)).toBe(true);
    expect(await later.connect(input)).toEqual({ ok: true });
    expect(later.device()?.deviceId).toEqual(deviceId);
    const { account: afterwards } = restart();
    await afterwards.restore();
    expect(afterwards.device()?.server).toBe(SERVER);
    expect(await afterwards.unlock(PASSPHRASE)).toEqual({ ok: true });
  });

  it("gets a new device ID for another account", async () => {
    const { account, input } = setup();
    await account.connect(input);
    const deviceId = account.device()?.deviceId;
    await account.connect({ ...input, server: "https://andere-firma.test" });
    expect(account.device()?.deviceId).not.toEqual(deviceId);
  });
});
