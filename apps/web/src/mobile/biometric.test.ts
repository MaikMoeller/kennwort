// #277, P-30: every rule of unlocking with fingerprint or face, with a phone and a Keystore in memory
import { bytes, encodeBytes, retiredBoxId, type Stored, sealState } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { changeOwnPassphrase } from "../account/passphrase-change.ts";
import { derive, PASSPHRASE } from "../session/session.test-kit.ts";
import { HOUR, held, jonasPhone, RECORD } from "./biometric.test-kit.ts";

const NEW = "Rohr Zange Ventil Kessel";
const needed = { ok: false, error: "passphrase-needed" };
const zeros = (value: Uint8Array | undefined) => value?.every((byte) => byte === 0);

describe("turning on", () => {
  it("needs the open account and its passphrase", async () => {
    const { biometric, phone, lock, storage } = await jonasPhone();
    expect(biometric.state()).toEqual({ state: "off" });
    expect(await biometric.turnOn("falsch")).toEqual({ ok: false, error: "wrong-passphrase" });
    lock();
    expect(await biometric.turnOn(PASSPHRASE)).toEqual({ ok: false, error: "locked" });
    expect(phone.asked).toEqual([]);
    expect(storage.getItem(RECORD)).toBeNull();
  });

  it("then unlocks with the finger alone, with the same AK and session", async () => {
    const { session, biometric, turnedOn, phone, idle } = await jonasPhone();
    const token = session.opened()?.token;
    const key = Uint8Array.from(session.opened()?.accountKey ?? []);
    await turnedOn();
    expect(session.opened()).toBeUndefined();
    expect(await biometric.refresh()).toEqual({ state: "ready" });
    expect(await biometric.unlock()).toEqual({ ok: true });
    flush();
    expect(session.opened()?.accountKey).toEqual(key);
    expect(session.opened()?.token).toBe(token);
    expect(phone.asked).toEqual(["seal", "open"]);
    await idle();
  });

  it("keeps nothing when Android's dialog is cancelled, or without an enrolled finger", async () => {
    const { biometric, phone, storage } = await jonasPhone();
    phone.refuses = "cancelled";
    expect(await biometric.turnOn(PASSPHRASE)).toEqual({ ok: false, error: "cancelled" });
    expect(phone.keys.size).toBe(0);
    phone.usable = "none";
    expect(await biometric.turnOn(PASSPHRASE)).toEqual({ ok: false, error: "unavailable" });
    expect(storage.getItem(RECORD)).toBeNull();
  });

  it("needs the server, whose ciphertext the passphrase is checked against", async () => {
    const { biometric, net, phone } = await jonasPhone();
    net.online = false;
    expect(await biometric.turnOn(PASSPHRASE)).toEqual({ ok: false, error: "unreachable" });
    expect(phone.asked).toEqual([]);
  });

  it("seals nothing for an account locked while the dialog was up", async () => {
    const { biometric, phone, lock, storage } = await jonasPhone();
    phone.during = lock;
    expect(await biometric.turnOn(PASSPHRASE)).toEqual({ ok: false, error: "locked" });
    expect(storage.getItem(RECORD)).toBeNull();
    expect(phone.keys.size).toBe(0);
  });

  it("turning off deletes key and box", async () => {
    const { biometric, phone, turnedOn, storage } = await jonasPhone();
    await turnedOn();
    await biometric.turnOff();
    expect(phone.keys.size).toBe(0);
    expect(storage.getItem(RECORD)).toBeNull();
    expect(biometric.state()).toEqual({ state: "off" });
    expect(await biometric.unlock()).toEqual(needed);
  });
});

describe("what stays where", () => {
  it("keeps AK and token only sealed, and overwrites every array they passed through", async () => {
    const { session, biometric, phone, turnedOn, storage, lock } = await jonasPhone();
    const { accountKey, token } = session.opened() ?? {};
    const secret = encodeBytes(accountKey ?? new Uint8Array());
    await turnedOn();
    await biometric.unlock();
    flush();
    expect(phone.plain).toHaveLength(2);
    expect(phone.plain.every(zeros)).toBe(true);
    const kept = storage.getItem(RECORD) ?? "";
    expect(kept).not.toContain(secret);
    expect(kept).not.toContain(token);
    const opened = session.opened()?.accountKey;
    expect(zeros(opened)).toBe(false);
    lock();
    expect(zeros(opened)).toBe(true);
  });

  it("tells the server nothing: only the read every unlock makes", async () => {
    const { biometric, turnedOn, requests } = await jonasPhone();
    await turnedOn();
    await biometric.unlock();
    const read = JSON.stringify(["GET", "/api/account/keys", null, "signed-in-0"]);
    expect(requests).toEqual([read, read]);
  });
});

describe("the passphrase is needed again", () => {
  it("after a restart, and the box is gone then", async () => {
    const { session, biometric, phone, turnedOn, record, idle, lock } = await jonasPhone();
    await turnedOn();
    phone.restart();
    expect(await biometric.unlock()).toEqual(needed);
    flush();
    expect(biometric.state()).toEqual({ state: "waiting", reason: "restart" });
    expect(record().box).toBeUndefined();
    expect(phone.asked).toEqual(["seal"]);
    // After the passphrase Android asks for the finger once, and it unlocks again
    expect((await session.unlock(PASSPHRASE)).ok).toBe(true);
    await idle();
    expect(phone.asked).toEqual(["seal", "seal"]);
    lock();
    expect(await biometric.unlock()).toEqual({ ok: true });
  });

  it("after a restart even if the phone has run longer than before", async () => {
    const { biometric, phone, turnedOn } = await jonasPhone();
    await turnedOn();
    phone.boot += 1;
    phone.elapsed += 1;
    expect(await biometric.refresh()).toEqual({ state: "waiting", reason: "restart" });
  });

  it("after a restart even if someone set the boot counter back", async () => {
    const { biometric, phone, turnedOn } = await jonasPhone();
    await turnedOn();
    phone.elapsed = HOUR;
    expect(await biometric.refresh()).toEqual({ state: "waiting", reason: "restart" });
  });

  it("seven days after it was typed, not after the last finger", async () => {
    const { biometric, phone, turnedOn, lock } = await jonasPhone();
    await turnedOn();
    phone.elapsed += 7 * 24 * HOUR - 1;
    expect(await biometric.unlock()).toEqual({ ok: true });
    lock();
    phone.elapsed += 1;
    expect(await biometric.unlock()).toEqual(needed);
    flush();
    expect(biometric.state()).toEqual({ state: "waiting", reason: "expired" });
  });

  it("typing it starts the seven days anew", async () => {
    const { session, biometric, phone, turnedOn, idle, lock } = await jonasPhone();
    await turnedOn();
    phone.elapsed += 5 * 24 * HOUR;
    await session.unlock(PASSPHRASE);
    await idle();
    lock();
    phone.elapsed += 5 * 24 * HOUR;
    expect(await biometric.unlock()).toEqual({ ok: true });
  });

  it("no edited time helps: the box is bound to it", async () => {
    const { session, biometric, phone, turnedOn, tamper } = await jonasPhone();
    await turnedOn();
    phone.elapsed += 7 * 24 * HOUR;
    tamper({ typed: phone.elapsed });
    expect(await biometric.refresh()).toEqual({ state: "ready" });
    expect(await biometric.unlock()).toEqual({ ok: false, error: "failed" });
    phone.restart();
    tamper({ typed: phone.elapsed, boot: phone.boot });
    expect(await biometric.unlock()).toEqual({ ok: false, error: "failed" });
    expect(session.opened()).toBeUndefined();
  });

  it("after a passphrase whose finger was cancelled, until the next one", async () => {
    const { session, biometric, phone, turnedOn, idle, lock } = await jonasPhone();
    await turnedOn();
    phone.refuses = "cancelled";
    await session.unlock(PASSPHRASE);
    await idle();
    lock();
    phone.refuses = undefined;
    // The old box held a session the server has ended
    expect(await biometric.unlock()).toEqual(needed);
    expect(await biometric.refresh()).toEqual({ state: "waiting", reason: "unconfirmed" });
    await session.unlock(PASSPHRASE);
    await idle();
    expect(biometric.state()).toEqual({ state: "ready" });
  });

  it("after unlocking offline with the passphrase, which has no session to seal", async () => {
    const { session, biometric, phone, turnedOn, net, idle } = await jonasPhone();
    await turnedOn();
    net.online = false;
    expect((await session.unlock(PASSPHRASE)).ok).toBe(true);
    await idle();
    expect(phone.asked).toEqual(["seal"]);
    expect(biometric.state()).toEqual({ state: "waiting", reason: "unconfirmed" });
  });
});

describe("what turns it off", () => {
  const off = (reason: string) => ({ state: "off", reason });

  it("a newly enrolled finger", async () => {
    const { session, biometric, phone, turnedOn, idle, record } = await jonasPhone();
    await turnedOn();
    phone.enrolFinger();
    expect(await biometric.unlock()).toEqual(needed);
    flush();
    expect(biometric.state()).toEqual(off("biometrics-changed"));
    expect(record().box).toBeUndefined();
    expect(phone.keys.size).toBe(0);
    // It stays off after the passphrase: turned on again only on purpose
    await session.unlock(PASSPHRASE);
    await idle();
    expect(phone.asked.filter((what) => what === "seal")).toHaveLength(1);
    expect(biometric.state()).toEqual({ state: "off" });
  });

  it("a finger enrolled between the restart and the passphrase", async () => {
    const { session, biometric, phone, turnedOn, idle } = await jonasPhone();
    await turnedOn();
    phone.restart();
    await biometric.refresh();
    phone.enrolFinger();
    await session.unlock(PASSPHRASE);
    await idle();
    expect(phone.asked).toEqual(["seal", "drop"]);
    expect(biometric.state()).toEqual(off("biometrics-changed"));
  });

  it("all fingers removed, and a key destroyed just before it is used", async () => {
    const first = await jonasPhone();
    await first.turnedOn();
    first.phone.usable = "none";
    expect(await first.biometric.refresh()).toEqual(off("biometrics-changed"));
    const second = await jonasPhone();
    await second.turnedOn();
    second.phone.refuses = "invalidated";
    expect(await second.biometric.unlock()).toEqual(needed);
    flush();
    expect(second.biometric.state()).toEqual(off("biometrics-changed"));
  });

  it("signing this device out", async () => {
    const { session, phone, turnedOn, storage, idle } = await jonasPhone();
    await turnedOn();
    session.forget();
    await idle();
    expect(phone.keys.size).toBe(0);
    expect(storage.getItem(RECORD)).toBeNull();
  });

  it("signing this device out while the plugin is asked for the status", async () => {
    const { session, biometric, phone, turnedOn, storage, idle } = await jonasPhone();
    await turnedOn();
    phone.restart();
    const asked = biometric.refresh();
    session.forget();
    await asked;
    await idle();
    expect(storage.getItem(RECORD)).toBeNull();
    expect(biometric.state()).toEqual({ state: "off" });
  });

  it("signing out or turning off while the status after a typed passphrase is awaited", async () => {
    for (const how of ["forget", "turnOff"] as const) {
      const { session, biometric, phone, turnedOn, storage, idle } = await jonasPhone();
      await turnedOn();
      const status = held();
      phone.statusAfter = status.wait;
      await session.unlock(PASSPHRASE);
      if (how === "forget") session.forget();
      else await biometric.turnOff();
      status.go();
      await idle();
      expect(phone.asked.filter((what) => what === "seal")).toHaveLength(1);
      expect(phone.keys.size).toBe(0);
      expect(storage.getItem(RECORD)).toBeNull();
      expect(biometric.state()).toEqual({ state: "off" });
    }
  });

  it("turning off while the dialog after a typed passphrase is up", async () => {
    const { session, biometric, phone, turnedOn, storage, idle } = await jonasPhone();
    await turnedOn();
    phone.during = () => void biometric.turnOff();
    await session.unlock(PASSPHRASE);
    await idle();
    expect(phone.keys.size).toBe(0);
    expect(storage.getItem(RECORD)).toBeNull();
  });

  it("signing this device out while the dialog is up", async () => {
    const { session, biometric, phone, storage, idle } = await jonasPhone();
    phone.during = () => {
      session.forget();
      flush();
    };
    expect(await biometric.turnOn(PASSPHRASE)).toEqual({ ok: false, error: "locked" });
    await idle();
    expect(phone.keys.size).toBe(0);
    expect(storage.getItem(RECORD)).toBeNull();
  });

  it("signing it out from another device, once the server says so", async () => {
    const { session, biometric, phone, turnedOn, net } = await jonasPhone();
    await turnedOn();
    net.signedOut = true;
    expect(await biometric.unlock()).toEqual(needed);
    flush();
    expect(biometric.state()).toEqual(off("signed-out"));
    expect(phone.keys.size).toBe(0);
    expect(phone.plain.every(zeros)).toBe(true);
    expect(session.opened()).toBeUndefined();
  });

  it("a new passphrase on this device", async () => {
    const { session, biometric, phone, turnedOn, api, idle } = await jonasPhone();
    await turnedOn();
    await biometric.unlock();
    flush();
    const passphrases = { current: PASSPHRASE, next: NEW };
    expect(await changeOwnPassphrase(api, session, passphrases, derive)).toEqual({ ok: true });
    await idle();
    expect(phone.keys.size).toBe(0);
    expect(biometric.state()).toEqual(off("passphrase-changed"));
  });

  it("a new passphrase on another device, also when old box and old server state come back", async () => {
    const { session, biometric, phone, turnedOn, api, net, server, idle, storage, accountId } =
      await jonasPhone();
    await turnedOn();
    const served = (await server.keys("signed-in-0")) as Stored;
    const box = storage.getItem(RECORD) ?? "";
    const key = phone.keys.get(accountId);
    if (!key) throw new Error("no key");
    await biometric.unlock();
    flush();
    // Another device: this one's rules hear nothing of the change
    const elsewhere = { ...session, passphraseChanged: async () => {} };
    const passphrases = { current: PASSPHRASE, next: NEW };
    expect(await changeOwnPassphrase(api, elsewhere, passphrases, derive)).toEqual({ ok: true });
    session.lock();
    flush();
    expect(await biometric.unlock()).toEqual(needed);
    flush();
    expect(biometric.state()).toEqual(off("passphrase-changed"));
    // Unlocked with the new one, the state this device keeps names the old wrapped AK (E-07)
    expect((await session.unlock(NEW)).ok).toBe(true);
    await idle();
    session.lock();
    flush();
    storage.setItem(RECORD, box);
    phone.keys.set(accountId, key);
    net.lie = served;
    expect(await biometric.unlock()).toEqual(needed);
    expect(session.opened()).toBeUndefined();
  });

  it("the Recovery Key with its new passphrase, and renewed keys", async () => {
    const first = await jonasPhone();
    await first.turnedOn();
    expect((await first.session.recover(first.made.recoveryKey, NEW)).ok).toBe(true);
    await first.idle();
    expect(first.phone.keys.size).toBe(0);
    expect(first.biometric.state()).toEqual(off("passphrase-changed"));
    const second = await jonasPhone();
    await second.turnedOn();
    await second.biometric.unlock();
    flush();
    const opened = second.session.opened();
    const stored = await second.server.keys("signed-in-0");
    if (!opened || !stored) throw new Error("not open");
    const renewed = {
      opened: { ...opened, accountKey: Uint8Array.from(opened.accountKey) },
      stored,
      secretKey: second.made.secretKey,
      recoveryKey: second.made.recoveryKey,
    };
    await second.session.renewed(renewed, opened);
    await second.idle();
    expect(second.phone.keys.size).toBe(0);
    expect(second.biometric.state()).toEqual(off("renewed"));
  });

  it("renewed keys while the finger's unlock is under way: the old ones open nothing", async () => {
    const { session, biometric, server, copy, made, turnedOn, idle } = await jonasPhone();
    await turnedOn();
    await biometric.unlock();
    flush();
    const opened = session.opened();
    const stored = await server.keys("signed-in-0");
    if (!opened || !stored) throw new Error("not open");
    const renewed = {
      opened: { ...opened, accountKey: Uint8Array.from(opened.accountKey) },
      stored,
      secretKey: made.secretKey,
      recoveryKey: made.recoveryKey,
    };
    session.lock();
    flush();
    const { state } = copy;
    copy.state = async (id) => {
      copy.state = state;
      await session.renewed(renewed, opened);
      return state(id);
    };
    expect(await biometric.unlock()).toEqual(needed);
    await idle();
    expect(session.opened()).toBeUndefined();
  });

  it("another account opened on the phone; only the key of its own account opens a box", async () => {
    const { session, phone, turnedOn, storage, idle, accountId } = await jonasPhone();
    await turnedOn();
    phone.keys.set("someone-else", { key: new Uint8Array(32), valid: true });
    expect((await session.setUp("richtiger-code", NEW)).ok).toBe(true);
    await idle();
    expect([...phone.keys.keys()]).toEqual(["someone-else"]);
    expect(phone.keys.has(accountId)).toBe(false);
    expect(storage.getItem(RECORD)).toBeNull();
  });
});

describe("opened with the finger while the server was away", () => {
  const offline = async () => {
    const phone = await jonasPhone();
    await phone.turnedOn();
    phone.net.online = false;
    expect(await phone.biometric.unlock()).toEqual({ ok: true });
    flush();
    return phone;
  };

  it("counts as offline until the server took the session, then merges its state", async () => {
    const { session, net, server, requests } = await offline();
    // Another device changed the account state meanwhile
    const other = session.opened();
    const stored = await server.keys("signed-in-0");
    if (!other || !stored) throw new Error("not open");
    expect(await session.reconnect()).toBe(false);
    expect(session.opened()?.token).toBe("");
    const elsewhere = retiredBoxId(new Uint8Array(72));
    const merged = { ...other.state, retiredUnlock: [elsewhere] };
    const counter = stored.stateCounter + 1;
    const state = sealState(other.accountKey, other.accountId, counter, merged);
    net.lie = { ...stored, state, stateCounter: counter };
    net.online = true;
    const before = requests.length;
    expect(await session.reconnect()).toBe(true);
    flush();
    expect(requests.length).toBe(before + 1);
    expect(session.opened()?.token).toBe("signed-in-0");
    expect(session.opened()?.state.retiredUnlock).toContain(elsewhere);
    // Online now: nothing more to ask
    expect(await session.reconnect()).toBe(true);
    expect(requests.length).toBe(before + 1);
  });

  it("signed out elsewhere: locks, and key and box go", async () => {
    const { session, biometric, net, phone, record, idle } = await offline();
    const key = session.opened()?.accountKey;
    net.online = true;
    net.signedOut = true;
    expect(await session.reconnect()).toBe(false);
    await idle();
    expect(session.opened()).toBeUndefined();
    expect(zeros(key)).toBe(true);
    expect(record().box).toBeUndefined();
    expect(phone.keys.size).toBe(0);
    expect(biometric.state()).toEqual({ state: "off", reason: "signed-out" });
  });

  it("an error of the server changes nothing, and the next try goes on", async () => {
    const { session, net, record } = await offline();
    net.online = true;
    net.broken = true;
    expect(await session.reconnect()).toBe(false);
    flush();
    expect(session.opened()?.token).toBe("");
    expect(record().box).toBeDefined();
    net.broken = false;
    expect(await session.reconnect()).toBe(true);
  });

  it("a new passphrase elsewhere: locks and turns off", async () => {
    const { session, biometric, net, server, idle } = await offline();
    const stored = (await server.keys("signed-in-0")) as Stored;
    const passphrase = Uint8Array.from(stored.unlock.passphrase, (byte) => byte ^ 1);
    net.lie = { ...stored, unlock: { ...stored.unlock, passphrase } };
    net.online = true;
    expect(await session.reconnect()).toBe(false);
    await idle();
    expect(session.opened()).toBeUndefined();
    expect(biometric.state()).toEqual({ state: "off", reason: "passphrase-changed" });
  });
});

describe("a box that is not the one sealed", () => {
  it("changed, cut or of another version opens nothing", async () => {
    const { session, biometric, turnedOn, record, tamper } = await jonasPhone();
    await turnedOn();
    const box = bytes().parse(record().box);
    const changed = Uint8Array.from(box);
    changed.set([(box[20] ?? 0) ^ 1], 20);
    for (const other of [changed, box.slice(0, -1), Uint8Array.of(2, ...box.slice(1))]) {
      tamper({ box: encodeBytes(other) });
      expect(await biometric.unlock()).toEqual({ ok: false, error: "failed" });
    }
    expect(session.opened()).toBeUndefined();
    tamper({ box: encodeBytes(box) });
    expect(await biometric.unlock()).toEqual({ ok: true });
  });

  it("of another account opens nothing, even under this account's name and key", async () => {
    const anna = await jonasPhone();
    await anna.turnedOn();
    const jonas = await jonasPhone();
    await jonas.turnedOn();
    const foreign = anna.phone.keys.get(anna.accountId);
    if (!foreign) throw new Error("no key");
    jonas.phone.keys.set(jonas.accountId, foreign);
    jonas.storage.setItem(RECORD, JSON.stringify({ ...anna.record(), accountId: jonas.accountId }));
    expect(await jonas.biometric.unlock()).toEqual({ ok: false, error: "failed" });
    // Left under Anna's name it is not this phone's account at all
    jonas.storage.setItem(RECORD, JSON.stringify(anna.record()));
    expect(await jonas.biometric.refresh()).toEqual({ state: "off" });
    expect(jonas.session.opened()).toBeUndefined();
  });

  it("of another device does not open here", async () => {
    const { start, turnedOn } = await jonasPhone();
    await turnedOn();
    const moved = start("BBBBBBBBBBBBBBBBBBBBBB");
    expect(await moved.biometric.unlock()).toEqual({ ok: false, error: "failed" });
  });

  it("nonsense in the storage counts as off", async () => {
    const { start, storage } = await jonasPhone();
    for (const text of ["{", "1", '{"accountId":1}', '{"accountId":"a","box":"!"}']) {
      storage.setItem(RECORD, text);
      expect(start().biometric.state()).toEqual({ state: "off" });
    }
  });
});

describe("when it does not work this time", () => {
  it.each(["cancelled", "locked-out", "failed"] as const)(
    "%s keeps the box, and the passphrase works",
    async (error) => {
      const { session, biometric, phone, turnedOn } = await jonasPhone();
      await turnedOn();
      phone.refuses = error;
      expect(await biometric.unlock()).toEqual({ ok: false, error });
      expect(session.opened()).toBeUndefined();
      phone.refuses = undefined;
      expect(await biometric.refresh()).toEqual({ state: "ready" });
      expect((await session.unlock(PASSPHRASE)).ok).toBe(true);
    },
  );

  it("says so while the sensor is not there, without turning off", async () => {
    const { biometric, phone, turnedOn } = await jonasPhone();
    await turnedOn();
    phone.usable = "busy";
    expect(await biometric.refresh()).toEqual({ state: "waiting", reason: "unavailable" });
    phone.usable = "ready";
    expect(await biometric.refresh()).toEqual({ state: "ready" });
  });

  it("a server that answers with an error opens nothing and turns nothing off", async () => {
    const { session, biometric, phone, turnedOn, net } = await jonasPhone();
    await turnedOn();
    net.broken = true;
    expect(await biometric.unlock()).toEqual({ ok: false, error: "failed" });
    expect(session.opened()).toBeUndefined();
    expect(phone.plain.every(zeros)).toBe(true);
    net.broken = false;
    expect(await biometric.unlock()).toEqual({ ok: true });
  });

  it("a late refusal of the old session leaves the box sealed after the passphrase", async () => {
    const { session, biometric, phone, turnedOn, net, idle, record } = await jonasPhone();
    await turnedOn();
    const answer = held();
    net.signedOut = true;
    net.answerAfter = answer.wait;
    const finger = biometric.unlock();
    await new Promise((resolve) => setTimeout(resolve, 20));
    phone.elapsed += HOUR;
    await session.unlock(PASSPHRASE);
    await idle();
    expect(biometric.state()).toEqual({ state: "ready" });
    const { box } = record();
    answer.go();
    expect((await finger).ok).toBe(false);
    await idle();
    expect(record().box).toBe(box);
    expect(phone.keys.size).toBe(1);
    expect(biometric.state()).toEqual({ state: "ready" });
  });

  it("without the server the finger opens the offline copy", async () => {
    const { session, biometric, turnedOn, net, copy } = await jonasPhone();
    await turnedOn();
    net.online = false;
    expect(await biometric.unlock()).toEqual({ ok: true });
    flush();
    expect(session.opened()?.token).toBe("");
    session.lock();
    flush();
    await copy.forget();
    expect(await biometric.unlock()).toEqual({ ok: false, error: "unreachable" });
  });
});
