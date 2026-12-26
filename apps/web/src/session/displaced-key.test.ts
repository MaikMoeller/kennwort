// P-12: until the new recovery kit is saved, the renewed Secret Key exists only on this device.
// Another account, here or in another tab, must not make it disappear
import { type AccountUpload, encodeBytes, type Stored } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { changeOwnPassphrase } from "../account/passphrase-change.ts";
import { readDevice } from "./device.ts";
import { type Device, device, OTHER } from "./renewed.test-kit.ts";
import { derive, PASSPHRASE } from "./session.test-kit.ts";
import { breaks, keyOf, unlock, WAITING } from "./waiting-key.test-kit.ts";
import { UNDER_WAY_MS, waitingFor } from "./waiting-key.ts";

const NEXT = "Kelle Mörtel Fuge Lot";
type B = { secretKey: Uint8Array; id: string };
/** B's account set up in this session or another tab */
const setUpB = async (d: Device, session = d.session): Promise<B> => {
  const made = await session.setUp("richtiger-code", OTHER);
  if (!made.ok) throw new Error(made.error);
  await d.settled();
  const { accountId } = d.uploads.at(-1) as AccountUpload;
  return { secretKey: made.value.secretKey.slice(), id: encodeBytes(accountId) };
};
/** B's account made in another browser: this device knows nothing of it */
const bElsewhere = async (d: Device) => {
  const before = d.storage.getItem("kennwort-device") as string;
  const b = await setUpB(d, d.tab());
  d.storage.setItem("kennwort-device", before);
  return b;
};
const locked = (d: Device, session = d.session) => {
  session.lock();
  flush();
};
const unlockB = async (d: Device, b: B) => {
  const result = await d.session.unlock(OTHER, b.secretKey, b.id);
  await d.settled();
  return result.ok;
};
/** With the account ID, the passphrase and the Secret Key of the kit from before the renewal */
const oldKitLeadsIn = async (d: Device, passphrase = PASSPHRASE) => {
  const result = await d.session.unlock(passphrase, d.made.secretKey, d.id);
  await d.settled();
  return result.ok;
};

describe("another account opens here while the new recovery kit is missing", () => {
  it.each<[string, (d: Device) => Promise<unknown>]>([
    ["the answer came", (d) => d.renew(() => d.session.lock())],
    [
      "the answer was lost and an unlock settled it",
      async (d) => {
        await breaks(d, "answer");
        expect(await unlock(d)).toBe(true);
        locked(d);
      },
    ],
    ["the answer is still open", (d) => breaks(d, "answer")],
  ])("%s: the old kit leads in, and then the passphrase alone", async (_, renew) => {
    const d = await device();
    const b = await bElsewhere(d);
    await renew(d);
    expect(await unlockB(d, b)).toBe(true);
    locked(d);
    expect(d.session.device()?.accountId).toBe(b.id);
    expect(await oldKitLeadsIn(d)).toBe(true);
    expect(d.session.kitMissing()).toBe(true);
    locked(d);
    expect(await unlock(d)).toBe(true);
  });

  it("also when the other one was set up here, and again and again", async () => {
    const d = await device();
    await d.renew(() => d.session.lock());
    for (let i = 0; i < 2; i++) {
      await setUpB(d);
      locked(d);
      expect(await oldKitLeadsIn(d)).toBe(true);
      locked(d);
    }
  });

  it("the old kit also leads in while the account is still the remembered one, on- and offline", async () => {
    const d = await device();
    const { newSecretKey } = await d.renew(() => d.session.lock());
    for (const down of [false, true, false]) {
      d.net.down = down;
      expect(await oldKitLeadsIn(d)).toBe(true);
      expect(keyOf(d)).toEqual(newSecretKey);
      expect(d.session.kitMissing()).toBe(true);
      locked(d);
    }
  });

  it("the other one signs out: the account is back and unlocks with the passphrase", async () => {
    const d = await device();
    const b = await bElsewhere(d);
    await d.renew(() => d.session.lock());
    await unlockB(d, b);
    d.session.forget();
    flush();
    expect(d.session.device()?.accountId).toBe(d.id);
    expect(await unlock(d)).toBe(true);
  });

  it("once the new kit is saved, nothing is put aside any more", async () => {
    const d = await device();
    const { newSecretKey } = await d.renew(() => {});
    d.session.kitSaved();
    locked(d);
    await setUpB(d);
    expect(d.storage.getItem(WAITING)).toBeNull();
    locked(d);
    expect(await oldKitLeadsIn(d)).toBe(false);
    expect((await d.session.unlock(PASSPHRASE, newSecretKey, d.id)).ok).toBe(true);
  });

  /** The server takes the new passphrase and with it a new salt; its answer comes, or never does */
  const newPassphrase = async (d: Device, answer: boolean) => {
    const net = { down: false };
    const api = {
      ...d.base,
      auditAction: async () => true,
      keys: async (token: string) => (net.down ? undefined : d.base.keys(token)),
      changePassphrase: async (...a: Parameters<typeof d.base.changePassphrase>) => {
        const said = await d.base.changePassphrase(...a);
        net.down = !answer;
        return answer ? said : ("unreachable" as const);
      },
    } as never;
    const words = { current: PASSPHRASE, next: NEXT };
    return (await changeOwnPassphrase(api, d.session, words, derive)).ok;
  };

  it("a new passphrase after the key was put aside in another tab", async () => {
    const d = await device();
    const tab = d.tab();
    await d.renew(() => {});
    await setUpB(d, tab);
    expect(await newPassphrase(d, true)).toBe(true);
    locked(d);
    expect(await oldKitLeadsIn(d, NEXT)).toBe(true);
    expect(d.session.kitMissing()).toBe(true);
    locked(d);
    expect(await unlock(d, NEXT)).toBe(true);
  });

  it("a new passphrase whose answer was lost", async () => {
    const d = await device();
    await d.renew(() => {});
    expect(await newPassphrase(d, false)).toBe(false);
    locked(d);
    await setUpB(d);
    locked(d);
    expect(await oldKitLeadsIn(d, NEXT)).toBe(true);
  });

  it.each([
    ["the salt names the key: once", false, 1],
    ["the salt names none: once more per key that waits", true, 2],
  ])("a wrong passphrase, %s, and no key goes", async (_, renamed, times) => {
    const d = await device();
    await d.renew(() => {});
    await setUpB(d, d.tab());
    if (renamed) await newPassphrase(d, true);
    locked(d);
    const tried: string[] = [];
    const { signIn } = d.net;
    d.net.signIn = (...a) => {
      tried.push(encodeBytes(a[2]));
      return signIn(...a);
    };
    const before = waitingFor(d.storage, d.id);
    expect(await oldKitLeadsIn(d, "Vertippt")).toBe(false);
    expect(tried).toHaveLength(times);
    expect(waitingFor(d.storage, d.id)).toEqual(before);
  });

  it("no room to put it aside: the other one opens, but the account here stays", async () => {
    const d = await device();
    const b = await bElsewhere(d);
    await d.renew(() => d.session.lock());
    const { setItem } = d.storage;
    d.storage.setItem = (key, value) => {
      if (key === WAITING) throw new Error("full");
      setItem.call(d.storage, key, value);
    };
    expect(await unlockB(d, b)).toBe(true);
    // The app says so by this, and nothing takes the other's Secret Key for this account's
    expect(d.session.device()).toBeUndefined();
    expect(d.session.kitMissing()).toBe(false);
    d.session.forget();
    flush();
    expect(d.session.device()?.accountId).toBe(d.id);
    expect(await unlock(d)).toBe(true);
  });
});

describe("a tab that still shows the account another tab replaced", () => {
  it("leaves the other one remembered when its renewal ends", async () => {
    const d = await device();
    const tab = d.tab();
    const b = { id: "" };
    await d.renew(async () => {
      b.id = (await setUpB(d, tab)).id;
      d.session.lock();
    });
    expect(readDevice(d.storage)?.accountId).toBe(b.id);
    locked(d);
    expect(await oldKitLeadsIn(d)).toBe(true);
  });

  it("lets its waiting key go once its new kit is saved", async () => {
    const d = await device();
    await d.renew(() => setUpB(d, d.tab()));
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
    const other = readDevice(d.storage);
    d.session.kitSaved();
    expect(d.storage.getItem(WAITING)).toBeNull();
    expect(readDevice(d.storage)).toEqual(other);
  });

  it("does not sign the other one out", async () => {
    const d = await device();
    const tab = d.tab();
    const b = await setUpB(d, tab);
    locked(d, tab);
    expect(await unlock(d, OTHER, tab)).toBe(true);
    expect(await d.copy.keys(b.id)).toBeDefined();
    d.session.forget();
    await d.settled();
    expect(readDevice(d.storage)?.accountId).toBe(b.id);
    expect(await d.copy.keys(b.id)).toBeDefined();
  });

  it("takes everything of its own along", async () => {
    const d = await device();
    const tab = d.tab();
    await breaks(d, "answer");
    tab.forget();
    flush();
    expect(d.storage.getItem(WAITING)).toBeNull();
    expect(d.tab().device()).toBeUndefined();
  });
});

describe("the new kit is no longer missing", () => {
  it("when the Secret Key of a later renewal elsewhere is typed here", async () => {
    const d = await device();
    await d.renew(() => d.session.lock());
    const here = d.storage.getItem("kennwort-device") as string;
    expect(await unlock(d)).toBe(true);
    const { newSecretKey: later } = await d.renew(() => {});
    locked(d);
    d.storage.setItem("kennwort-device", here);
    const session = d.tab();
    expect(session.kitMissing()).toBe(true);
    expect((await session.unlock(PASSPHRASE, later, d.id)).ok).toBe(true);
    await d.settled();
    expect(session.kitMissing()).toBe(false);
  });
});

describe("signed out during the request", () => {
  it("nothing of the account stays, also with another one set up since", async () => {
    const d = await device();
    await d.renew(async () => {
      d.session.forget();
      flush();
      await setUpB(d);
    });
    expect(d.storage.getItem(WAITING)).toBeNull();
  });

  it("in another tab: this one still shows the account and its new kit", async () => {
    const d = await device();
    const tab = d.tab();
    const { onScreen } = await d.renew(() => tab.forget());
    expect(onScreen).toBe(true);
    expect(readDevice(d.storage)).toBeUndefined();
  });
});

describe("an open renewal", () => {
  it("is decided by the server only, however often the device unlocks offline", async () => {
    const d = await device();
    await breaks(d, "answer");
    d.clock.now += 5 * UNDER_WAY_MS;
    d.net.down = true;
    for (let i = 0; i < 3; i++) {
      expect(await unlock(d)).toBe(true);
      locked(d);
    }
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
    d.net.down = false;
    expect(await unlock(d, PASSPHRASE, d.tab())).toBe(true);
  });

  it("survives a full storage while the unlock settles it", async () => {
    const d = await device();
    await breaks(d, "answer");
    const { setItem } = d.storage;
    d.storage.setItem = () => {
      throw new Error("full");
    };
    expect(await unlock(d)).toBe(true);
    locked(d);
    expect(await unlock(d, PASSPHRASE, d.tab())).toBe(true);
    d.storage.setItem = setItem;
    expect(await unlock(d, PASSPHRASE, d.tab())).toBe(true);
    expect(d.storage.getItem(WAITING)).toBeNull();
  });

  it("attack: the new salt at sign-in and the old boxes after it lose no key", async () => {
    const d = await device();
    // The stand-in hands out the upload itself, with what signs it, which no clone takes
    const {
      keyBlock,
      state,
      unlock: boxes,
      ...held
    } = (await d.base.keys("signed-in-0")) as Stored;
    const old = { ...held, ...structuredClone({ keyBlock, state, unlock: boxes }) };
    await breaks(d, "answer");
    const session = d.tab();
    const { keys } = d.base;
    d.base.keys = async () => old;
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
    d.base.keys = keys;
    locked(d, session);
    expect(await unlock(d, PASSPHRASE, d.tab())).toBe(true);
  });
});
