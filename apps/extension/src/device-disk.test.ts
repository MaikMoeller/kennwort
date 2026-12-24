import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryArea } from "./account/popup.test-kit.ts";
import { browserDeviceDisk, DATABASE, onlyDeviceItem } from "./device-disk.ts";
import { createSessionKeys, DEVICE_ITEM } from "./session-keys.ts";

// #269: server, account ID, Secret Key and device ID stay over a restart of the browser. The area
// takes exactly these, so neither AK nor a token nor a passphrase can get next to them.
const id = (byte: number) => new Array<number>(16).fill(byte);
const text = (value: string) => Array.from(new TextEncoder().encode(value));
const DEVICE = {
  server: text("https://kennwort.weber-haustechnik.test"),
  account: id(1),
  secret: id(2),
  device: id(3),
};

afterEach(() => vi.unstubAllGlobals());

describe("what the remembered account may be", () => {
  it("stores, reads and removes exactly the account of this device", async () => {
    const backing = memoryArea();
    const disk = onlyDeviceItem(backing);
    await disk.set({ [DEVICE_ITEM]: DEVICE });
    expect(await disk.get(DEVICE_ITEM)).toEqual({ [DEVICE_ITEM]: DEVICE });
    await disk.remove(DEVICE_ITEM);
    expect(backing.items.size).toBe(0);
  });

  it.each([
    ["the unlocked keys", { "kennwort-keys": { "account-key": id(1), token: id(2) } }],
    ["a second item next to it", { [DEVICE_ITEM]: DEVICE, "kennwort-keys": DEVICE }],
    ["a key next to the account", { [DEVICE_ITEM]: { ...DEVICE, "account-key": id(7) } }],
    ["an account without its device ID", { [DEVICE_ITEM]: { ...DEVICE, device: undefined } }],
    [
      "AK in place of the Secret Key",
      { [DEVICE_ITEM]: { ...DEVICE, secret: [...id(1), ...id(2)] } },
    ],
    ["a text that is no server", { [DEVICE_ITEM]: { ...DEVICE, server: text("Pumpe Kessel") } }],
    [
      "more than the server's origin",
      { [DEVICE_ITEM]: { ...DEVICE, server: text("https://a.test/?t=1") } },
    ],
    ["a server without HTTPS", { [DEVICE_ITEM]: { ...DEVICE, server: text("http://a.test") } }],
    ["bytes that are none", { [DEVICE_ITEM]: { ...DEVICE, secret: "K1-ABC" } }],
    ["no object", { [DEVICE_ITEM]: null }],
    ["no item at all", {}],
  ])("refuses to store %s", async (_name, items) => {
    const backing = memoryArea();
    await expect(onlyDeviceItem(backing).set(items)).rejects.toThrow();
    expect(backing.items.size).toBe(0);
  });

  it("refuses to read or remove any other item", async () => {
    const disk = onlyDeviceItem(memoryArea());
    await expect(disk.get("kennwort-keys")).rejects.toThrow();
    await expect(disk.remove("kennwort-keys")).rejects.toThrow();
  });

  it("reads a damaged item as none", async () => {
    const backing = memoryArea();
    backing.items.set(DEVICE_ITEM, { ...DEVICE, server: text("http://evil.test") });
    expect(await onlyDeviceItem(backing).get(DEVICE_ITEM)).toEqual({});
  });
});

describe("the browser's database behind it", () => {
  const keys = { ...DEVICE } as Record<string, number[]>;
  const bytes = Object.fromEntries(
    Object.entries(keys).map(([name, value]) => [name, Uint8Array.from(value)]),
  );
  /** As the popup uses it, over the browser's database */
  const remembered = () => createSessionKeys(browserDeviceDisk(), DEVICE_ITEM);

  it("is there again for a page that opens later, and gone once removed", async () => {
    vi.stubGlobal("indexedDB", new IDBFactory());
    expect(await remembered().read()).toEqual({ ok: true, value: undefined });
    expect((await remembered().store(bytes)).ok).toBe(true);
    expect(await remembered().read()).toEqual({ ok: true, value: bytes });
    expect((await remembered().clear()).ok).toBe(true);
    expect(await remembered().read()).toEqual({ ok: true, value: undefined });
  });

  it("hands out the database only narrowed to the one item", async () => {
    const factory = new IDBFactory();
    vi.stubGlobal("indexedDB", factory);
    const unlocked = createSessionKeys(browserDeviceDisk());
    expect(await unlocked.store({ "account-key": new Uint8Array(32) })).toEqual({
      ok: false,
      error: "storage-failed",
    });
    expect(await factory.databases()).toEqual([]);
  });

  it("is none where the browser has no database", async () => {
    vi.stubGlobal("indexedDB", undefined);
    expect(browserDeviceDisk()).toBeUndefined();
  });

  // Review of #269: no error of these says that nothing was remembered before, so none counts as deleted
  it.each(["SecurityError", "InvalidStateError", "UnknownError"])(
    "keeps nothing on %s, and does not call it deleted",
    async (name) => {
      const failing = () => {
        const request = { error: new DOMException("no", name), onerror: () => {} };
        queueMicrotask(() => request.onerror());
        return request;
      };
      const throwing = () => {
        throw new DOMException("denied", name);
      };
      for (const answer of [failing, throwing]) {
        vi.stubGlobal("indexedDB", { open: answer, deleteDatabase: answer });
        expect((await remembered().read()).ok).toBe(false);
        expect((await remembered().store(bytes)).ok).toBe(false);
        expect((await remembered().clear()).ok).toBe(false);
      }
    },
  );

  const silent = () => ({});
  const openWithout = () => {
    const transaction = () => ({ objectStore: () => ({ get: silent, put: silent }) });
    const request = { result: { close: () => {}, transaction }, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  };
  it.each([
    ["a database that never opens", silent],
    ["a transaction that never ends", openWithout],
  ])("gives up on %s, and does not call it deleted", async (_name, open) => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("indexedDB", { open, deleteDatabase: silent });
      const calls = [remembered().read(), remembered().store(bytes), remembered().clear()];
      await vi.advanceTimersByTimeAsync(5_000);
      expect((await Promise.all(calls)).map(({ ok }) => ok)).toEqual([false, false, false]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gets rid of a database without its store, and remembers again afterwards", async () => {
    const factory = new IDBFactory();
    vi.stubGlobal("indexedDB", factory);
    await new Promise<void>((resolve) => {
      const request = factory.open(DATABASE, 1);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });
    expect((await remembered().store(bytes)).ok).toBe(false);
    expect((await remembered().clear()).ok).toBe(true);
    expect((await remembered().store(bytes)).ok).toBe(true);
  });

  it("uses one database of its own", async () => {
    const factory = new IDBFactory();
    vi.stubGlobal("indexedDB", factory);
    await remembered().store(bytes);
    expect((await factory.databases()).map(({ name }) => name)).toEqual([DATABASE]);
  });
});
