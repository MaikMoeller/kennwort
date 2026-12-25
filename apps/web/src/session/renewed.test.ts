// P-12, P-03: the renewal asks the server; whatever was locked or opened meanwhile, no account opens
// by itself afterwards, and this device unlocks with the passphrase under the new Secret Key
import { type AccountUpload, encodeBytes } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { readDevice } from "./device.ts";
import { device, gone, INVITATION, OTHER, unlocksAgain } from "./renewed.test-kit.ts";
import { PASSPHRASE } from "./session.test-kit.ts";
import { stateServer } from "./state-server.test-kit.ts";

describe("the keys renewed while something else happens on the device", () => {
  it("opens the account under its new keys while it is still open", async () => {
    const d = await device();
    const { from, next, onScreen } = await d.renew(() => {});
    expect(onScreen).toBe(true);
    expect(d.session.opened()?.accountKey).toBe(next.accountKey);
    expect([gone(from), gone(next)]).toEqual([true, false]);
    d.session.lock();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("stays locked, overwrites the new keys and unlocks with the passphrase", async () => {
    const d = await device();
    const { next, onScreen, newSecretKey } = await d.renew(() => d.session.lock());
    expect(d.session.opened()).toBeUndefined();
    expect(onScreen).toBe(false);
    expect(gone(next)).toBe(true);
    expect(readDevice(d.storage)?.secretKey).toEqual(newSecretKey);
    expect(d.session.device()?.secretKey).toEqual(newSecretKey);
    expect(await d.copy.state(d.id)).toBeDefined();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("locks an account unlocked anew from the offline copy with the old keys", async () => {
    const d = await device();
    const again: (typeof d.session.opened extends () => infer O ? O : never)[] = [];
    const { next, onScreen } = await d.renew(async () => {
      d.session.lock();
      d.net.down = true;
      expect((await d.session.unlock(PASSPHRASE)).ok).toBe(true);
      flush();
      again.push(d.session.opened());
    });
    expect(onScreen).toBe(false);
    expect(d.session.opened()).toBeUndefined();
    expect(again[0] && gone(again[0])).toBe(true);
    expect(gone(next)).toBe(true);
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("keeps the new Secret Key when an unlock with the old one ends after the renewal", async () => {
    const d = await device();
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let unlocking: Promise<unknown> = Promise.resolve();
    // The new unlock has the old ciphertexts already when the server takes the new keys
    const { next, newSecretKey } = await d.renew(async () => {
      d.session.lock();
      flush();
      d.net.down = true;
      const kept = d.copy.keys;
      d.copy.keys = async (id) => {
        const stored = await kept(id);
        await waiting;
        return stored;
      };
      unlocking = d.session.unlock(PASSPHRASE);
      await new Promise((resolve) => setTimeout(resolve, 0));
      d.copy.keys = kept;
    });
    d.net.down = false;
    answer();
    expect(await unlocking).toEqual({ ok: true, value: true });
    await d.settled();
    expect(readDevice(d.storage)?.secretKey).toEqual(newSecretKey);
    expect(d.session.opened()?.keyBlock.ed.publicKey).toEqual(next.keyBlock.ed.publicKey);
    d.session.lock();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("leaves another account open; the renewed one opens with its old kit and the passphrase", async () => {
    const d = await device();
    const { next, onScreen, newSecretKey } = await d.renew(async () => {
      d.session.lock();
      expect((await d.session.setUp("richtiger-code", OTHER)).ok).toBe(true);
      await d.settled();
    });
    const other = encodeBytes((d.uploads[1] as AccountUpload).accountId);
    expect(onScreen).toBe(false);
    expect(gone(next)).toBe(true);
    expect(d.session.accountIdText()).toBe(other);
    // Pairing a device takes both: the open account never goes with the other one's Secret Key
    expect(d.session.device()?.accountId).toBe(other);
    expect(await d.copy.keys(d.id)).toBeUndefined();
    d.session.lock();
    flush();
    // The remembered account is never replaced: nobody told its person to keep the kit at hand
    expect(d.session.device()?.accountId).toBe(other);
    const oldKit = [d.made.secretKey, d.id] as const;
    expect((await d.session.unlock(PASSPHRASE, ...oldKit)).ok).toBe(true);
    expect(readDevice(d.storage)).toEqual({ accountId: d.id, secretKey: newSecretKey });
    await d.settled();
    d.session.lock();
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });

  it("stays on another company's screen; the home behind it has the new keys", async () => {
    const d = await device();
    const server = stateServer(d.uploads[0] as AccountUpload);
    expect((await d.session.companies.join(server.deps, "Müller", INVITATION)).ok).toBe(true);
    flush();
    const mueller = encodeBytes((d.uploads[1] as AccountUpload).accountId);
    const { from, next, onScreen } = await d.renew(async () => {
      expect((await d.session.companies.switchTo(mueller)).ok).toBe(true);
    });
    expect(onScreen).toBe(false);
    expect(d.session.companies.activeId()).toBe(mueller);
    expect(d.session.opened() && gone(d.session.opened() as never)).toBe(false);
    expect([gone(from), gone(next)]).toEqual([true, false]);
    expect((await d.session.companies.switchTo(d.id)).ok).toBe(true);
    flush();
    expect(d.session.opened()?.accountKey).toBe(next.accountKey);
    d.session.lock();
    expect(gone(next)).toBe(true);
    await unlocksAgain(d, next.keyBlock.ed.publicKey);
  });
});
