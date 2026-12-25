// P-12: the kit was stolen, one device renewed the account's keys, and on another device that still
// remembers the Secret Key of the stolen kit the passphrase is forgotten: that one must not come back
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { encodeBytes } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { readDevice } from "./device.ts";
import { derive, fakeApi, memory, PASSPHRASE } from "./session.test-kit.ts";
import { createSession, type Session } from "./session.ts";

const NEW = "Rohr Zange Ventil Kessel";

const idle = async (copy: ReturnType<typeof createLocalCopy>) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await copy.settled();
};

/** One browser: what it remembers, its offline copy if it can keep one, and tabs over both */
const browser = (api: ReturnType<typeof fakeApi>, keepsCopy = true) => {
  const storage = memory();
  const copy = keepsCopy ? createLocalCopy(memoryKeyValue()) : undefined;
  const tab = () => createSession({ api, storage, derive, ...(copy ? { copy } : {}) });
  const kept = async (accountId: Uint8Array) => copy?.state(encodeBytes(accountId));
  return { storage, tab, kept, settled: async () => copy && idle(copy) };
};

/** Two devices of one account, both unlocked once with the Secret Key of the kit */
const twoDevices = async (keepsCopy = true) => {
  const api = fakeApi();
  const [phone, laptop] = [browser(api, keepsCopy), browser(api, keepsCopy)];
  const onPhone = phone.tab();
  const made = await onPhone.setUp("richtiger-code", PASSPHRASE);
  if (!made.ok) throw new Error(made.error);
  onPhone.lock();
  expect((await onPhone.unlock(PASSPHRASE)).ok).toBe(true);
  const onLaptop = laptop.tab();
  const { secretKey, accountId } = made.value;
  expect((await onLaptop.unlock(PASSPHRASE, secretKey, encodeBytes(accountId))).ok).toBe(true);
  // A lock overwrites AK, so what the copy keeps is written first
  await phone.settled();
  await laptop.settled();
  expect((await laptop.kept(accountId)) !== undefined).toBe(keepsCopy);
  onLaptop.lock();
  return { api, phone, laptop, onPhone, onLaptop, stolen: made.value };
};

/** What the page „Schlüssel erneuern“ does, through the real renewal */
const renewOn = async (api: ReturnType<typeof fakeApi>, session: Session) => {
  const opened = session.opened();
  const secretKey = session.device()?.secretKey;
  if (!opened || !secretKey) throw new Error("locked");
  const server = { ...api, auditAction: async () => true };
  const waits = session.renewal(opened.accountId, secretKey, derive);
  const input = { passphrase: PASSPHRASE, secretKey, rings: [], ...waits, me: undefined };
  const renewed = await renewKeys(server, opened, input);
  if (!renewed.ok) throw new Error(renewed.error);
  await session.renewed(renewed.value, opened);
  session.lock();
  return renewed.value;
};

const recovered = async (session: Session, recoveryKey: Uint8Array) => {
  const result = await session.recover(recoveryKey, NEW);
  if (!result.ok) throw new Error(result.error);
  session.lock();
  return result.value;
};

describe("recovering after another device renewed the keys (P-12)", () => {
  it.each([
    ["with an offline copy", true],
    ["without one", false],
  ])("attack: the stolen kit's Secret Key does not count again, %s", async (_, keepsCopy) => {
    const { api, laptop, onPhone, onLaptop, stolen } = await twoDevices(keepsCopy);
    const renewed = await renewOn(api, onPhone);
    const { secretKey, accountId } = await recovered(onLaptop, renewed.recoveryKey);
    expect(secretKey).not.toEqual(stolen.secretKey);
    expect(readDevice(laptop.storage)?.secretKey).toEqual(secretKey);
    expect((await onLaptop.unlock(NEW)).ok).toBe(true);
    // Who has the stolen kit and learns the new passphrase still gets nowhere
    const thief = browser(api).tab();
    expect(await thief.unlock(NEW, stolen.secretKey, encodeBytes(accountId))).toEqual({
      ok: false,
      error: "wrong-passphrase",
    });
  });

  it("keeps the renewed Secret Key on the device that renewed, and on one connected since", async () => {
    const { api, phone, laptop, onPhone, onLaptop } = await twoDevices();
    const renewed = await renewOn(api, onPhone);
    const id = encodeBytes(renewed.opened.accountId);
    expect((await onLaptop.unlock(PASSPHRASE, renewed.secretKey, id)).ok).toBe(true);
    await laptop.settled();
    onLaptop.lock();
    const first = await recovered(onLaptop, renewed.recoveryKey);
    expect(first.secretKey).toEqual(renewed.secretKey);
    expect((await onPhone.unlock(NEW)).ok).toBe(true);
    await phone.settled();
    onPhone.lock();
    expect((await recovered(onPhone, first.recoveryKey)).secretKey).toEqual(renewed.secretKey);
  });

  it("attack: a tab opened before the renewal in another one does not bring the old one back", async () => {
    const { api, phone, onPhone, stolen } = await twoDevices();
    const olderTab = phone.tab();
    const renewed = await renewOn(api, onPhone);
    await phone.settled();
    const { secretKey } = await recovered(olderTab, renewed.recoveryKey);
    expect(secretKey).not.toEqual(stolen.secretKey);
    expect(secretKey).toEqual(renewed.secretKey);
  });

  it("makes a new Secret Key after a renewal where no copy shows which one the device has", async () => {
    const { api, onPhone } = await twoDevices(false);
    const renewed = await renewOn(api, onPhone);
    const { secretKey } = await recovered(onPhone, renewed.recoveryKey);
    expect(secretKey).not.toEqual(renewed.secretKey);
    expect((await onPhone.unlock(NEW)).ok).toBe(true);
  });

  it("keeps the Secret Key while nobody renewed, also without a copy: the other device goes on", async () => {
    const { onPhone, onLaptop, stolen: kit } = await twoDevices(false);
    onPhone.lock();
    expect((await recovered(onLaptop, kit.recoveryKey)).secretKey).toEqual(kit.secretKey);
    expect((await onPhone.unlock(NEW)).ok).toBe(true);
  });
});
