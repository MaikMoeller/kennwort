// P-12: the server may take the new keys while its answer never comes. The new Secret Key waits on
// the device from before the request; the next unlock shows which one counts
import { renewKeys } from "@kennwort/client/account/renewal.ts";
import { type AccountUpload, encodeBytes } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { device, OTHER, unlocksAgain } from "./renewed.test-kit.ts";
import { derive, PASSPHRASE } from "./session.test-kit.ts";
import { breaks, cut, keyOf, type Lost, unlock, WAITING } from "./waiting-key.test-kit.ts";
import { UNDER_WAY_MS, waitingFor } from "./waiting-key.ts";

describe("a renewal without an answer", () => {
  it.each([
    ["the same page", false],
    ["the page loaded anew", true],
  ])("the server took the new keys: %s unlocks with the passphrase", async (_, reloaded) => {
    const d = await device();
    const { renewed, old } = await breaks(d, "answer");
    expect(renewed).toEqual({ ok: false, error: "unclear" });
    const session = reloaded ? d.tab() : d.session;
    expect(await unlock(d, PASSPHRASE, session)).toBe(true);
    expect(keyOf(d)).not.toEqual(old);
    expect(d.storage.getItem(WAITING)).toBeNull();
    // The page that renews keys asks for one more renewal: this kit was never shown
    expect(cut(d, session)).toBe(true);
    const key = session.opened()?.keyBlock.ed.publicKey as Uint8Array;
    session.lock();
    await unlocksAgain({ ...d, session }, key);
  });

  it("the server never had them: the old Secret Key stays, the new one goes", async () => {
    const d = await device();
    const { renewed, old } = await breaks(d, "request");
    expect(renewed).toEqual({ ok: false, error: "unclear" });
    expect(await unlock(d)).toBe(true);
    expect(keyOf(d)).toEqual(old);
    expect(cut(d)).toBe(true);
    // One just sent might still arrive; later it is over
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
    d.session.lock();
    d.clock.now += UNDER_WAY_MS;
    expect(await unlock(d)).toBe(true);
    expect(d.storage.getItem(WAITING)).toBeNull();
    expect(keyOf(d)).toEqual(old);
  });

  it("the offline copy shows nothing about the server: both stay", async () => {
    const d = await device();
    await breaks(d, "answer");
    d.clock.now += UNDER_WAY_MS;
    d.net.down = true;
    expect(await unlock(d)).toBe(true);
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
    d.session.lock();
    d.net.down = false;
    expect(await unlock(d)).toBe(true);
    expect(d.storage.getItem(WAITING)).toBeNull();
  });

  it("a wrong passphrase decides nothing and is tried only once at the server", async () => {
    const d = await device();
    const { old } = await breaks(d, "answer");
    d.clock.now += UNDER_WAY_MS;
    expect(await unlock(d, "Vertippt")).toBe("wrong-passphrase");
    expect(keyOf(d)).toEqual(old);
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
    expect(await unlock(d)).toBe(true);
  });

  it("attack: a server that names a salt of its own gets no key to count", async () => {
    const d = await device();
    const { old } = await breaks(d, "answer");
    d.clock.now += UNDER_WAY_MS;
    const signIn = d.net.signIn;
    d.net.signIn = async (id, passphrase, key, made = derive) => {
      made(passphrase, new Uint8Array(16).fill(9), key, id);
      return { ok: false, error: "denied" };
    };
    expect(await unlock(d)).toBe("wrong-passphrase");
    expect(keyOf(d)).toEqual(old);
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
    d.net.signIn = signIn;
    expect(await unlock(d)).toBe(true);
  });

  it.each<[Lost, Lost]>([
    ["request", "request"],
    ["request", "answer"],
    ["answer", "request"],
  ])("twice in a row, first the %s lost, then the %s", async (first, second) => {
    const d = await device();
    await breaks(d, first);
    expect(await unlock(d)).toBe(true);
    await breaks(d, second);
    expect(await unlock(d)).toBe(true);
    d.session.lock();
    d.clock.now += UNDER_WAY_MS;
    expect(await unlock(d)).toBe(true);
    expect(d.storage.getItem(WAITING)).toBeNull();
  });

  it("trying again and again keeps only the keys that may still arrive", async () => {
    const d = await device();
    for (let i = 0; i < 4; i++) {
      await breaks(d, "request");
      expect(waitingFor(d.storage, d.id)).toHaveLength(1);
      d.clock.now += UNDER_WAY_MS;
      // Without a word from the server an unlock clears nothing away
      d.net.down = true;
      expect(await unlock(d)).toBe(true);
      d.net.down = false;
      expect(waitingFor(d.storage, d.id)).toHaveLength(1);
      expect(await d.session.reconnect()).toBe(true);
      flush();
    }
  });

  it("again without unlocking: the server has the first new keys, nothing more is sent", async () => {
    const d = await device();
    const from = d.session.opened();
    const secretKey = d.session.device()?.secretKey;
    if (!from || !secretKey) throw new Error("locked");
    const upload = async (answer: "unreachable" | "ok") => {
      const waits = d.session.renewal(from.accountId, secretKey, derive);
      const input = { passphrase: PASSPHRASE, secretKey, rings: [], ...waits, me: undefined };
      const sent: unknown[] = [];
      const server = {
        ...d.base,
        // The first check after the lost answer fails as well
        keys: async (t: string) => (sent.length > 0 ? undefined : d.base.keys(t)),
        auditAction: async () => true,
        rekey: async (...a: Parameters<typeof d.base.rekey>) => {
          sent.push(a);
          await d.base.rekey(...a);
          return answer;
        },
      };
      return { result: await renewKeys(server, from, input), sent };
    };
    await upload("unreachable");
    const again = await upload("ok");
    expect(again).toEqual({ result: { ok: false, error: "unclear" }, sent: [] });
    d.session.lock();
    expect(await unlock(d)).toBe(true);
  });

  it("the old Recovery Key in between: it opens, so the old keys count", async () => {
    const d = await device();
    const { old } = await breaks(d, "request");
    const result = await d.session.recover(d.made.recoveryKey, OTHER);
    expect(result.ok && result.value.secretKey).toEqual(old);
    await d.settled();
    expect(d.storage.getItem(WAITING)).toBeNull();
    d.session.lock();
    expect(await unlock(d, OTHER)).toBe(true);
  });

  it("attack: the old Recovery Key after the server took the new keys changes nothing", async () => {
    const d = await device();
    await breaks(d, "answer");
    expect((await d.session.recover(d.made.recoveryKey, OTHER)).ok).toBe(false);
    expect(await unlock(d)).toBe(true);
  });

  it("nonsense in the storage counts as none waiting", async () => {
    const d = await device();
    d.session.lock();
    for (const text of ["{", "3", "[null, 3, {}]", '[{"accountId":"x","at":1}]']) {
      d.storage.setItem(WAITING, text);
      expect(await unlock(d, PASSPHRASE, d.tab())).toBe(true);
    }
  });
});

describe("a storage that takes nothing more", () => {
  it.each([
    ["throws", true],
    ["drops it silently", false],
  ])("%s: the new Secret Key is not kept, the old one stays", async (_, throws) => {
    const d = await device();
    const from = d.session.opened();
    const old = keyOf(d);
    if (!from || !old) throw new Error("locked");
    const { setItem } = d.storage;
    d.storage.setItem = () => {
      if (throws) throw new Error("full");
    };
    const made = { secretKey: new Uint8Array(16).fill(1), accountSalt: new Uint8Array(16).fill(2) };
    expect(d.session.renewal(from.accountId, old).keep(made)).toBe(false);
    d.storage.setItem = setItem;
    expect(d.storage.getItem(WAITING)).toBeNull();
    expect(keyOf(d)).toEqual(old);
  });

  it("full once the server took the new keys: the new one waits until the storage takes it", async () => {
    const d = await device();
    const { setItem } = d.storage;
    const full = () => {
      throw new Error("full");
    };
    const { newSecretKey } = await d.renew(() => {
      d.session.lock();
      d.storage.setItem = full;
    });
    d.storage.setItem = setItem;
    expect(await unlock(d)).toBe(true);
    expect(keyOf(d)).toEqual(newSecretKey);
    expect(d.storage.getItem(WAITING)).toBeNull();
  });
});

describe("another account on the device while a new Secret Key waits", () => {
  const otherOpen = async (lost?: Lost) => {
    const d = await device();
    const other: { secretKey: Uint8Array; id: string } = { secretKey: new Uint8Array(), id: "" };
    const setUp = async () => {
      d.session.lock();
      const made = await d.session.setUp("richtiger-code", OTHER);
      if (!made.ok) throw new Error(made.error);
      other.secretKey = made.value.secretKey;
      other.id = encodeBytes((d.uploads[1] as AccountUpload).accountId);
      await d.settled();
    };
    if (lost) {
      await breaks(d, lost);
      await setUp();
      return { d, other };
    }
    const { newSecretKey } = await d.renew(setUp);
    return { d, other, newSecretKey };
  };

  it("signing out the other one keeps the renewed Secret Key", async () => {
    const { d, newSecretKey } = await otherOpen();
    d.session.forget();
    flush();
    expect(d.session.device()).toEqual({ accountId: d.id, secretKey: newSecretKey });
    expect(keyOf(d)).toEqual(newSecretKey);
    expect(await unlock(d)).toBe(true);
    expect(cut(d)).toBe(true);
  });

  it("the other one stays on the lock screen and unlocks with its passphrase", async () => {
    const { d, other } = await otherOpen();
    d.session.lock();
    flush();
    for (const session of [d.session, d.tab()]) {
      expect(session.device()).toEqual({ accountId: other.id, secretKey: other.secretKey });
      expect(await unlock(d, OTHER, session)).toBe(true);
      session.lock();
      flush();
    }
    expect(waitingFor(d.storage, d.id)).toHaveLength(1);
  });

  it.each<[string, Lost | undefined]>([
    ["the answer came", undefined],
    ["the answer was lost", "answer"],
    ["the request was lost", "request"],
  ])("the account ID and the old kit's Secret Key lead in when %s", async (_, lost) => {
    const { d } = await otherOpen(lost);
    d.session.lock();
    flush();
    expect(await d.session.unlock(PASSPHRASE, d.made.secretKey, d.id)).toEqual({
      ok: true,
      value: true,
    });
    await d.settled();
    expect(d.session.device()?.accountId).toBe(d.id);
    expect(d.session.kitMissing()).toBe(true);
    d.session.lock();
    flush();
    expect(await unlock(d)).toBe(true);
  });

  it("waits however long it takes: after 400 days the old kit still leads in", async () => {
    const { d, other } = await otherOpen();
    d.clock.now += 400 * 24 * 60 * 60_000;
    d.session.lock();
    flush();
    expect(d.session.device()?.accountId).toBe(other.id);
    const session = d.tab();
    expect((await session.unlock(PASSPHRASE, d.made.secretKey, d.id)).ok).toBe(true);
    await d.settled();
    expect(d.storage.getItem(WAITING)).toBeNull();
    expect(session.kitMissing()).toBe(true);
  });
});
