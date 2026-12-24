import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryArea } from "./account/popup.test-kit.ts";
import { browserDiskState, onlyStateItem, STATE_ITEM } from "./disk-state.ts";
import { createSessionKeys } from "./session-keys.ts";

// #189: the one thing the extension keeps in the local area is the account state sealed under AK.
// The area it gets takes that item and nothing else, so no later code can put a key next to it; the
// device's account is elsewhere (device-disk.ts, #269).
const KEPT = { counter: [49, 50], sealed: [1, 2, 3] };

describe("the disk area for the kept account state", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stores, reads and removes the sealed account state", async () => {
    const local = memoryArea();
    const disk = onlyStateItem(local);
    await disk?.set({ [STATE_ITEM]: KEPT });
    expect(local.items.get(STATE_ITEM)).toEqual(KEPT);
    expect(await disk?.get(STATE_ITEM)).toEqual({ [STATE_ITEM]: KEPT });
    await disk?.remove(STATE_ITEM);
    expect(local.items.size).toBe(0);
  });

  it.each([
    ["another item", { "kennwort-keys": KEPT }],
    ["a second item next to it", { [STATE_ITEM]: KEPT, "kennwort-device": KEPT }],
    ["a key next to the ciphertext", { [STATE_ITEM]: { ...KEPT, "account-key": [7] } }],
    ["an item without its counter", { [STATE_ITEM]: { sealed: [1] } }],
    ["bytes that are none", { [STATE_ITEM]: { counter: "12", sealed: [1] } }],
    ["no item at all", {}],
  ])("refuses to store %s", async (_name, items) => {
    const local = memoryArea();
    await expect(onlyStateItem(local)?.set(items)).rejects.toThrow();
    expect(local.items.size).toBe(0);
  });

  it("refuses to read or remove any other item", async () => {
    const local = memoryArea();
    local.items.set("kennwort-keys", KEPT);
    const disk = onlyStateItem(local);
    await expect(disk?.get("kennwort-keys")).rejects.toThrow();
    await expect(disk?.remove("kennwort-keys")).rejects.toThrow();
    expect(local.items.has("kennwort-keys")).toBe(true);
  });

  it("answers the store built on it with an error instead of keeping unlocked keys", async () => {
    const local = memoryArea();
    const keys = createSessionKeys(onlyStateItem(local));
    expect(await keys.store({ "account-key": new Uint8Array(32) })).toEqual({
      ok: false,
      error: "storage-failed",
    });
    expect(local.items.size).toBe(0);
  });

  it("closes the area to content scripts where the browser can", async () => {
    const setAccessLevel = vi.fn(async () => {});
    await onlyStateItem({ ...memoryArea(), setAccessLevel })?.setAccessLevel?.({
      accessLevel: "TRUSTED_CONTEXTS",
    });
    expect(setAccessLevel).toHaveBeenCalledWith({ accessLevel: "TRUSTED_CONTEXTS" });
    expect(onlyStateItem(memoryArea())?.setAccessLevel).toBeUndefined();
  });

  it("is the browser's local area, and none where there is no browser", async () => {
    expect(browserDiskState()).toBeUndefined();
    const local = memoryArea();
    const session = memoryArea();
    vi.stubGlobal("chrome", { storage: { local, session } });
    await browserDiskState()?.set({ [STATE_ITEM]: KEPT });
    expect([...local.items.keys()]).toEqual([STATE_ITEM]);
    expect(session.items.size).toBe(0);
  });

  // Review of #189: the pages of the extension get the area from here, so it is this function
  // that must narrow it; handing out the browser's own area would open the disk to every item
  it("hands out the browser's local area only narrowed to the one item", async () => {
    const local = memoryArea();
    local.items.set("kennwort-keys", KEPT);
    vi.stubGlobal("chrome", { storage: { local } });
    const disk = browserDiskState();
    await expect(disk?.set({ "kennwort-device": KEPT })).rejects.toThrow();
    await expect(disk?.set({ [STATE_ITEM]: { ...KEPT, "account-key": [7] } })).rejects.toThrow();
    await expect(disk?.get("kennwort-keys")).rejects.toThrow();
    await expect(disk?.remove("kennwort-keys")).rejects.toThrow();
    expect([...local.items]).toEqual([["kennwort-keys", KEPT]]);
  });
});
