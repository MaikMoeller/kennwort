import { withWebLocks } from "@kennwort/client/session/web-locks.test-kit.ts";
import { retiredBoxId } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { STATE_ITEM } from "../disk-state.ts";
import { ALERT_ITEM, DEVICE_ITEM, KEYS_ITEM, type SessionArea } from "../session-keys.ts";
import { LOCK_ALARM } from "./auto-lock.ts";
import {
  accountServer,
  memoryArea,
  PASSPHRASE,
  SERVER,
  popupSetup as setup,
  stored,
} from "./popup.test-kit.ts";
import { createPopupAccount } from "./popup-account.ts";

// K-402: unlocking in the popup with the web app's flow; keys only in chrome.storage.session

describe("connecting and unlocking", () => {
  it("connects with server, account ID, Secret Key and passphrase and opens the account", async () => {
    const { account, input, apiFor } = setup();
    await account.restore();
    flush();
    expect(account.phase()).toBe("connect");
    expect(await account.connect(input)).toEqual({ ok: true });
    flush();
    expect(account.phase()).toBe("open");
    expect(account.opened()?.keyBlock.ed.secretKey).toHaveLength(32);
    expect(apiFor.mock.calls[0]?.[0]).toMatchObject({ server: SERVER });
  });

  it("puts AK and token into the session area only, never the passphrase", async () => {
    const { account, input, area, disk, deviceDisk } = setup();
    await account.connect(input);
    expect([...area.items.keys()].sort()).toEqual([DEVICE_ITEM, KEYS_ITEM]);
    // The device as well on the disk, in a database of its own (device-disk.ts, #269)
    expect([...deviceDisk.items.keys()]).toEqual([DEVICE_ITEM]);
    expect(stored(deviceDisk)).not.toContain(PASSPHRASE);
    // In the local area: the account state only, sealed under AK (unlocked-store.ts, #189)
    expect([...disk.items.keys()]).toEqual([STATE_ITEM]);
    expect(Object.keys(disk.items.get(STATE_ITEM) as object).sort()).toEqual(["counter", "sealed"]);
    expect(stored(area)).not.toContain(PASSPHRASE);
    expect(stored(disk)).not.toContain(PASSPHRASE);
    const keys = area.items.get(KEYS_ITEM) as Record<string, number[]>;
    expect(Object.keys(keys).sort()).toEqual(["account-key", "token"]);
    expect(keys["account-key"]).toHaveLength(32);
  });

  it("closes the session area to content scripts before it stores a key", async () => {
    const base = memoryArea();
    const order: string[] = [];
    const area: SessionArea = {
      ...base,
      set: async (values) => {
        order.push("set");
        await base.set(values);
      },
      setAccessLevel: async () => void order.push("restrict"),
    };
    const { account, input } = setup({ area });
    await account.connect(input);
    expect(order[0]).toBe("restrict");
  });

  it("closes the disk area to content scripts as well, and keeps the state where it cannot", async () => {
    const order: string[] = [];
    const base = memoryArea();
    const disk: SessionArea = {
      ...base,
      set: async (values) => {
        order.push("set");
        await base.set(values);
      },
      setAccessLevel: async () => void order.push("restrict"),
    };
    const first = setup({ disk });
    await first.account.connect(first.input);
    expect(order).toEqual(["restrict", "set"]);
    // Firefox has no such call, and one that fails changes nothing: it is a ciphertext
    const failing = memoryArea();
    const made = setup({
      disk: { ...failing, setAccessLevel: async () => Promise.reject(new Error()) },
    });
    expect(await made.account.connect(made.input)).toEqual({ ok: true });
    expect([...failing.items.keys()]).toEqual([STATE_ITEM]);
  });

  it("stores nothing and stays locked when the area cannot be closed to content scripts", async () => {
    const base = memoryArea();
    const area: SessionArea = { ...base, setAccessLevel: async () => Promise.reject(new Error()) };
    const { account, input, disk } = setup({ area });
    expect(await account.connect(input)).toEqual({ ok: false, error: "storage-failed" });
    flush();
    expect(account.phase()).not.toBe("open");
    expect(base.items.size).toBe(0);
    expect(disk.items.size).toBe(0);
  });

  it("refuses a wrong passphrase, server or account and stores nothing", async () => {
    const { account, input, area, disk } = setup();
    expect(await account.connect({ ...input, passphrase: "falsch" })).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
    expect(await account.connect({ ...input, server: "http://kennwort.test" })).toEqual({
      ok: false,
      error: "insecure-server",
    });
    expect(await account.connect({ ...input, accountId: "kurz" })).toEqual({
      ok: false,
      error: "invalid-account",
    });
    expect(await account.connect({ ...input, secretKey: "A3-XXXX" })).toEqual({
      ok: false,
      error: "invalid-account",
    });
    expect(area.items.size).toBe(0);
    expect(disk.items.size).toBe(0);
  });

  it("says the server cannot be reached, with no offline copy to fall back on", async () => {
    const server = accountServer();
    const unreachable = {
      ...server.api,
      signIn: async () => ({ ok: false as const, error: "unreachable" as const }),
    };
    const { account, input, area } = setup({ apiFor: () => unreachable });
    expect(await account.connect(input)).toEqual({ ok: false, error: "unreachable" });
    expect(area.items.size).toBe(0);
  });

  it("sets the lock alarm to the lock time the account state remembers", async () => {
    const { account, input, alarms } = setup();
    await account.connect(input);
    expect(alarms.alarms.get(LOCK_ALARM)).toBe(1_000_000 + 10 * 60_000);
    flush();
    expect(account.lockMinutes()).toBe(10);
  });
});

describe("locking", () => {
  it("clears AK, the token and the alert list from the area and the memory, and keeps the device", async () => {
    const { account, input, area, disk, alarms } = setup();
    await account.connect(input);
    // K-405: the tags of the saved passwords go with the keys
    await area.set({ [ALERT_ITEM]: { salt: "00".repeat(16), records: [] } });
    const accountKey = account.opened()?.accountKey as Uint8Array;
    await account.lock();
    flush();
    expect(account.phase()).toBe("locked");
    expect(account.opened()).toBeUndefined();
    expect([...area.items.keys()]).toEqual([DEVICE_ITEM]);
    expect([...disk.items.keys()]).toEqual([STATE_ITEM]);
    expect(accountKey.every((byte) => byte === 0)).toBe(true);
    expect(alarms.alarms.has(LOCK_ALARM)).toBe(false);
  });

  it("unlocks again with the passphrase alone once the device is known", async () => {
    const { account, input } = setup();
    await account.connect(input);
    await account.lock();
    expect(await account.unlock("falsch")).toEqual({ ok: false, error: "wrong-passphrase" });
    expect(await account.unlock(PASSPHRASE)).toEqual({ ok: true });
  });

  it("locks by itself after the lock time while the popup is open", async () => {
    let run: (() => void) | undefined;
    let waited = 0;
    const { account, input, area } = setup({
      schedule: (next, ms) => {
        run = next;
        waited = ms;
        return 1;
      },
    });
    await account.connect(input);
    expect(waited).toBe(10 * 60_000);
    run?.();
    await vi.waitFor(() => expect(area.items.has(KEYS_ITEM)).toBe(false));
  });

  it("takes the company's lock time and counts it from then on", async () => {
    const { account, input, alarms, advance } = setup();
    await account.connect(input);
    advance(60_000);
    account.setLockAfter(2 * 60_000);
    flush();
    expect(account.lockMinutes()).toBe(2);
    expect(alarms.alarms.get(LOCK_ALARM)).toBe(1_000_000 + 60_000 + 2 * 60_000);
  });

  it("forgets the device for another account", async () => {
    const { account, input, area, disk } = setup();
    await account.connect(input);
    await account.forget();
    flush();
    expect(account.phase()).toBe("connect");
    expect(area.items.size).toBe(0);
    expect(disk.items.size).toBe(0);
  });
});

describe("opening the popup again", () => {
  it("is still unlocked while the lock alarm has not rung", async () => {
    const { account, input, reopen, advance } = setup();
    await account.connect(input);
    advance(5 * 60_000);
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("open");
    expect(again.opened()?.keyBlock.ed.secretKey).toEqual(account.opened()?.keyBlock.ed.secretKey);
  });

  it("is locked once the lock time ran out, and the keys are gone", async () => {
    const { account, input, reopen, advance, area } = setup();
    await account.connect(input);
    advance(10 * 60_000);
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("locked");
    expect(area.items.has(KEYS_ITEM)).toBe(false);
  });

  it("is locked when the alarm is gone (the service worker cleared the keys or the alarm)", async () => {
    const { account, input, reopen, alarms } = setup();
    await account.connect(input);
    alarms.alarms.clear();
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("locked");
  });

  it("is locked when the server no longer knows the token", async () => {
    const { account, input, reopen, server, area } = setup();
    await account.connect(input);
    server.expire();
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("locked");
    expect(area.items.has(KEYS_ITEM)).toBe(false);
  });

  it("keeps the account state it wrote when the server plays back an older one (review of K-402)", async () => {
    // The server takes the write but serves the account state it had before: a popup that opened
    // the state anew from the server alone would forget the policy, the logs and the versions this
    // device checked, as the web app does not while it stays unlocked
    const { account, input, reopen, server } = setup();
    await account.connect(input);
    const rollingBack = {
      keys: server.api.keys,
      writeState: async () => ({ ok: true as const }),
    };
    const written = await account.updateState(rollingBack, (state) => ({
      ...state,
      policy: 7,
      policyLock: 3,
    }));
    expect(written.ok).toBe(true);
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("open");
    expect(again.opened()?.state.policy).toBe(7);
    expect(again.opened()?.state.policyLock).toBe(3);
  });

  it("keeps that state over a lock and an unlock with the passphrase", async () => {
    const { account, input, server } = setup();
    await account.connect(input);
    await account.updateState(
      { keys: server.api.keys, writeState: async () => ({ ok: true as const }) },
      (state) => ({ ...state, policy: 4, policyLock: 5 }),
    );
    await account.lock();
    expect(await account.unlock(PASSPHRASE)).toEqual({ ok: true });
    flush();
    expect(account.opened()?.state.policy).toBe(4);
    expect(account.lockMinutes()).toBe(5);
  });

  it("stays locked when the server plays back a box of AK a new passphrase replaced (issue #185)", async () => {
    // The state this device kept names the box as replaced; the server serves the box, its old
    // state and accepts the old passphrase again
    const { account, input, server, area } = setup();
    await account.connect(input);
    const served = await server.api.keys(account.opened()?.token ?? "");
    if (!served) throw new Error("no keys");
    const written = await account.updateState(
      { keys: server.api.keys, writeState: async () => ({ ok: true as const }) },
      (state) => ({ ...state, retiredUnlock: [retiredBoxId(served.unlock.passphrase)] }),
    );
    expect(written.ok).toBe(true);
    await account.lock();
    expect(await account.unlock(PASSPHRASE)).toEqual({ ok: false, error: "rolled-back" });
    flush();
    expect(account.opened()).toBeUndefined();
    expect(account.phase()).toBe("locked");
    expect(area.items.has(KEYS_ITEM)).toBe(false);
  });

  it("asks to connect when the session area holds no device or a damaged one", async () => {
    const { reopen, area } = setup();
    area.items.set(DEVICE_ITEM, { server: [1, 2] });
    const again = reopen();
    await again.restore();
    flush();
    expect(again.phase()).toBe("connect");
  });
});

// K-403: the inline menu opens what the popup unlocked, but a page can focus a login field as
// often as it likes, so the menu never moves the lock time and never locks
describe("opening the account in the inline menu", () => {
  it("opens without setting or moving the lock alarm", async () => {
    const { account, input, deps, alarms, advance } = setup();
    await account.connect(input);
    const before = alarms.alarms.get(LOCK_ALARM);
    advance(5 * 60_000);
    const menu = createPopupAccount({ ...deps, movesLock: false });
    await menu.restore();
    flush();
    expect(menu.phase()).toBe("open");
    menu.touch();
    menu.setLockAfter(60 * 60_000);
    expect(alarms.alarms.get(LOCK_ALARM)).toBe(before);
  });

  it("shows locked without clearing anything when the account does not open", async () => {
    const { account, input, deps, area, server } = setup();
    await account.connect(input);
    server.expire();
    const menu = createPopupAccount({ ...deps, movesLock: false });
    const before = stored(area);
    await menu.restore();
    flush();
    expect(menu.phase()).toBe("locked");
    expect(stored(area)).toBe(before);
  });
});

// The popup, the inline menu and the bar keep one account state on the disk: what one of them
// writes there must not take back what another one saw first (E-07, E-13)
describe("keeping the account state from more than one page", () => {
  const accepting = (server: ReturnType<typeof setup>["server"]) => ({
    keys: server.api.keys,
    writeState: async () => ({ ok: true as const }),
  });

  it("merges the popup's write with what the menu kept meanwhile", async () => {
    const { account, input, deps, server, restart } = setup();
    await account.connect(input);
    // The menu sees a newer state of the server (policy 9) and keeps it
    const menu = createPopupAccount({ ...deps, movesLock: false });
    await menu.restore();
    expect((await menu.updateState(server.api, (state) => ({ ...state, policy: 9 }))).ok).toBe(
      true,
    );
    // The server serves the popup its older state again and takes the popup's write
    server.rollBack();
    const written = await account.updateState(accepting(server), (state) => ({
      ...state,
      neverSave: ["popup.example"],
    }));
    expect(written.ok).toBe(true);
    // After the browser restarted the server still plays back the old state
    const { account: again } = restart();
    expect(await again.connect(input)).toEqual({ ok: true });
    flush();
    expect(again.opened()?.state.policy).toBe(9);
    expect(again.opened()?.state.neverSave).toEqual(["popup.example"]);
  });

  it("keeps what the menu kept when the popup locks before the server answered its write", async () => {
    const { account, input, deps, server, restart } = setup();
    await account.connect(input);
    const menu = createPopupAccount({ ...deps, movesLock: false });
    await menu.restore();
    expect((await menu.updateState(server.api, (state) => ({ ...state, policy: 9 }))).ok).toBe(
      true,
    );
    server.rollBack();
    // The server holds its answer back until the popup has locked (P-03: AK overwritten)
    const slow = {
      keys: server.api.keys,
      writeState: async () => {
        await account.lock();
        return { ok: true as const };
      },
    };
    await account.updateState(slow, (state) => ({ ...state, neverSave: ["popup.example"] }));
    const { account: again } = restart();
    expect(await again.connect(input)).toEqual({ ok: true });
    flush();
    expect(again.opened()?.state.policy).toBe(9);
  });

  it("keeps nothing of an account that was forgotten before the server answered its write", async () => {
    const { account, input, disk, server } = setup();
    await account.connect(input);
    // "Anderes Konto" while the server holds its answer back: locked, the kept state gone
    const slow = {
      keys: server.api.keys,
      writeState: async () => {
        await account.forget();
        return { ok: true as const };
      },
    };
    await account.updateState(slow, (state) => ({ ...state, neverSave: ["popup.example"] }));
    expect(disk.items.size).toBe(0);
  });

  it("loses neither of two writes that keep at the same time", async () => {
    await withWebLocks(async () => {
      const { account, input, deps, server, restart } = setup();
      await account.connect(input);
      const menu = createPopupAccount({ ...deps, movesLock: false });
      await menu.restore();
      server.rollBack();
      const both = await Promise.all([
        account.updateState(accepting(server), (state) => ({ ...state, neverSave: ["a.test"] })),
        menu.updateState(accepting(server), (state) => ({ ...state, policy: 9 })),
      ]);
      expect(both.every((result) => result.ok)).toBe(true);
      const { account: again } = restart();
      expect(await again.connect(input)).toEqual({ ok: true });
      flush();
      expect(again.opened()?.state.policy).toBe(9);
      expect(again.opened()?.state.neverSave).toEqual(["a.test"]);
    });
  });
});
