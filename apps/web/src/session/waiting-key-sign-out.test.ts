// P-12: signing out around a renewal, the new kit still missing, and other ways in after it
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { type Device, device, OTHER, unlocksAgain } from "./renewed.test-kit.ts";
import { derive, PASSPHRASE } from "./session.test-kit.ts";
import { breaks, keyOf, unlock, WAITING } from "./waiting-key.test-kit.ts";
import { UNDER_WAY_MS, waitingFor } from "./waiting-key.ts";

/** Nothing of the account is left on the device, now or after a new start */
const leftNothing = async (d: Device) => {
  flush();
  await d.settled();
  expect(d.session.opened()).toBeUndefined();
  expect(d.session.device()).toBeUndefined();
  expect(d.tab().device()).toBeUndefined();
  for (const key of ["kennwort-device", WAITING]) expect(d.storage.getItem(key)).toBeNull();
  expect(await d.copy.keys(d.id)).toBeUndefined();
};

describe("signing this device out around a renewal", () => {
  it("takes the waiting key along", async () => {
    const d = await device();
    await breaks(d, "answer");
    expect(d.session.kitMissing()).toBe(true);
    d.session.forget();
    await leftNothing(d);
    expect(d.session.kitMissing()).toBe(false);
  });

  it("keeps nothing of an answer that comes later", async () => {
    const d = await device();
    const { next, onScreen } = await d.renew(() => {
      expect(d.session.kitMissing()).toBe(true);
      d.session.forget();
    });
    expect(onScreen).toBe(false);
    expect(next.accountKey.every((byte) => byte === 0)).toBe(true);
    await leftNothing(d);
  });

  it("nor when another tab signed out", async () => {
    const d = await device();
    const tab = d.tab();
    const { onScreen } = await d.renew(() => {
      tab.forget();
      d.session.lock();
    });
    expect(onScreen).toBe(false);
    await leftNothing(d);
  });
});

describe("the new kit still missing", () => {
  it("from the request until it is saved, also over a new start", async () => {
    const d = await device();
    expect(d.session.kitMissing()).toBe(false);
    await d.renew(() => {});
    expect(d.session.kitMissing()).toBe(true);
    d.session.lock();
    const session = d.tab();
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
    expect(session.kitMissing()).toBe(true);
    session.kitSaved();
    expect(session.kitMissing()).toBe(false);
    session.lock();
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
    expect(session.kitMissing()).toBe(false);
  });

  it("not any more once the server turned out to have the old keys, or with another new kit", async () => {
    const d = await device();
    await breaks(d, "request");
    d.clock.now += UNDER_WAY_MS;
    expect(await unlock(d)).toBe(true);
    expect(d.session.kitMissing()).toBe(false);
    await breaks(d, "request");
    expect((await d.session.recover(d.made.recoveryKey, OTHER)).ok).toBe(true);
    expect(d.session.kitMissing()).toBe(false);
  });
});

describe("other ways in after a renewal", () => {
  it("a second tab open since before unlocks with the passphrase", async () => {
    const d = await device();
    const tab = d.tab();
    const { newSecretKey } = await d.renew(() => d.session.lock());
    expect(await unlock(d, PASSPHRASE, tab)).toBe(true);
    expect(keyOf(d)).toEqual(newSecretKey);
  });

  /** Unlocking with the passkey fetched the old boxes; its answer reaches the page only later */
  const slowPasskey = async () => {
    const d = await device();
    const passkey = { accountId: d.id, credentialId: "AAAA", salt: "AAAA" };
    d.storage.setItem("kennwort-passkey", JSON.stringify(passkey));
    const session = d.tab();
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
    const old = session.opened();
    const stored = await d.base.keys("signed-in-0");
    if (!old || !stored) throw new Error("locked");
    const opened = {
      ...old,
      accountKey: old.accountKey.slice(),
      state: { ...old.state, passkeys: { AAAA: { salt: new Uint8Array(3) } } },
    };
    const gate = { open: () => {} };
    const wait = new Promise<void>((resolve) => {
      gate.open = resolve;
    });
    d.pass.unlock = async () => {
      await wait;
      return { ok: true, value: { opened, stored } };
    };
    return { d, session, opened, gate };
  };

  it("a passkey unlock under way does not open the old keys after the renewal", async () => {
    const { d, session, opened, gate } = await slowPasskey();
    const own = { ...d, session };
    const from = session.opened();
    const secretKey = session.device()?.secretKey;
    if (!from || !secretKey) throw new Error("locked");
    const waits = session.renewal(from.accountId, secretKey, derive);
    const input = { passphrase: PASSPHRASE, secretKey, rings: [], ...waits, me: undefined };
    const renewed = await renewKeys({ ...d.base, auditAction: async () => true }, from, input);
    if (!renewed.ok) throw new Error(renewed.error);
    const key = renewed.value.opened.keyBlock.ed.publicKey;
    const unlocking = session.passkey.unlock();
    session.lock();
    await session.renewed(renewed.value, from);
    gate.open();
    expect(await unlocking).toEqual({ ok: false, error: "passkey-removed" });
    await d.settled();
    expect(session.opened()).toBeUndefined();
    expect(opened.accountKey.every((byte) => byte === 0)).toBe(true);
    await unlocksAgain(own, key);
  });

  it("attack: a server that names the waiting salt at a passkey unlock deletes no key", async () => {
    const { d, session, opened, gate } = await slowPasskey();
    const old = await d.base.keys("signed-in-0");
    await breaks(d, "request", session);
    const accountSalt = waitingFor(d.storage, d.id)[0]?.salt;
    d.pass.unlock = async () => ({ ok: true, value: { opened, stored: { ...old, accountSalt } } });
    gate.open();
    expect((await session.passkey.unlock()).ok).toBe(true);
    session.lock();
    flush();
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
  });

  it("a passkey made with the new keys keeps the only Secret Key there is", async () => {
    const { d, session, opened, gate } = await slowPasskey();
    const passkey = d.storage.getItem("kennwort-passkey") as string;
    const { newSecretKey, next } = await d.renew(() => {});
    const stored = await d.base.keys("signed-in-0");
    const renewed = { ...opened, accountKey: next.accountKey.slice(), keyBlock: next.keyBlock };
    d.session.lock();
    expect((await d.session.setUp("richtiger-code", OTHER)).ok).toBe(true);
    d.session.forget();
    d.storage.setItem("kennwort-passkey", passkey);
    d.clock.now += UNDER_WAY_MS;
    session.lock();
    const tab = d.tab();
    d.pass.unlock = async () => ({ ok: true, value: { opened: renewed, stored } });
    gate.open();
    expect(await tab.passkey.unlock()).toEqual({ ok: true, value: true });
    expect(keyOf(d)).toEqual(newSecretKey);
    expect(tab.kitMissing()).toBe(true);
  });

  it("nor does it drop the new Secret Key when the renewal's answer was lost", async () => {
    const { d, session, gate } = await slowPasskey();
    const unlocking = session.passkey.unlock();
    await breaks(d, "answer", session);
    gate.open();
    await unlocking;
    await d.settled();
    session.lock();
    flush();
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
    expect(d.storage.getItem(WAITING)).toBeNull();
  });
});
