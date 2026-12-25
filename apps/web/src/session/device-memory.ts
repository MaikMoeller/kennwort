/**
 * What the session does with what the device remembers (device.ts) and with the new Secret Keys that
 * wait for the server's word (waiting-key.ts)
 */
import type { NewSecretKey } from "@kennwort/client/account/renewal.ts";
import { bytes, type Derive, encodeBytes, type Stored } from "@kennwort/core";
import { constantTimeEqual } from "@kennwort/crypto";
import { createSignal } from "solid-js";
import type { CutShort } from "./cut-short.ts";
import {
  type DeviceAccount,
  forgetDevice,
  readDevice,
  rememberDevice,
  renewedSalt,
  sameDevice,
} from "./device.ts";
import type { SessionDeps } from "./session.ts";
import {
  addWaiting,
  dropWaiting,
  giveBack,
  isTaken,
  moreKeys,
  newKeysOf,
  setAside,
  underWay,
  waitingFor,
  withWaiting,
} from "./waiting-key.ts";

/** What the session offers the page that renews keys, and signing out */
const forRenewal = (
  storage: SessionDeps["storage"],
  now: () => number,
  device: () => DeviceAccount | undefined,
) => ({
  /** For one renewal: where the new Secret Key waits, and which one a salt belongs to */
  renewal: (accountId: Uint8Array, known: Uint8Array, derive?: Derive) => {
    const id = encodeBytes(accountId);
    return {
      keep: (made: NewSecretKey) => {
        // The server has just shown that it still has the keys this renewal replaces, so earlier
        // ones it did not take go, and trying again and again does not fill the storage
        dropWaiting(
          storage,
          id,
          (w) => underWay(w, now()) || constantTimeEqual(w.secretKey, known),
        );
        return addWaiting(storage, {
          accountId: id,
          secretKey: made.secretKey,
          salt: made.accountSalt,
          known,
          at: now(),
        });
      },
      derive: withWaiting(waitingFor(storage, id), derive),
    };
  },
  /** Whether a renewal may have made a new recovery kit that nobody saved yet */
  kitMissing: () => {
    const id = device()?.accountId;
    return (
      id !== undefined &&
      (waitingFor(storage, id).length > 0 || renewedSalt(storage, id) !== undefined)
    );
  },
  kitSaved: () => {
    const own = device()?.accountId;
    // One the server took, waiting as another tab opened another account: it is on the kit now
    if (own) dropWaiting(storage, own, (w) => !isTaken(w));
    const saved = readDevice(storage);
    const id = bytes(16).safeParse(saved?.accountId);
    // Another tab may have opened another account, whose kit this is not
    if (saved && id.success && saved.accountId === own)
      rememberDevice(storage, id.data, saved.secretKey);
  },
});

export const deviceMemory = (
  { storage, copy, now = Date.now }: SessionDeps,
  cutShort: Pick<CutShort, "keep" | "clear">,
) => {
  /** A renewal of this account ended without its new recovery kit on screen */
  const onCut = (accountId: string) =>
    cutShort.keep(accountId, { kind: "kit", finished: 0, total: 1 });
  giveBack(storage);
  const [device, setDevice] = createSignal<DeviceAccount | undefined>(readDevice(storage));
  const read = () => void setDevice(readDevice(storage));
  const remembersOther = (accountId: string) => {
    const stored = readDevice(storage);
    return stored !== undefined && stored.accountId !== accountId;
  };
  /** This account is open now; the copy of another account goes first */
  const show = (id: string) => {
    setDevice(remembersOther(id) ? undefined : readDevice(storage));
    void copy?.useAccount(id);
  };
  /**
   * If the storage cannot take this account, or not the
   * Secret Key of the one it would replace (setAside), it is open but not remembered: `device` is
   * then undefined until the lock
   */
  const keep = (accountId: Uint8Array, secretKey: Uint8Array, kitMissing?: Uint8Array) => {
    const id = encodeBytes(accountId);
    if (setAside(storage, id, now())) rememberDevice(storage, accountId, secretKey, kitMissing);
    show(id);
  };
  /**
   * The Secret Key that counts: none waits any more, once the storage has this one. `kitMissing`:
   * it is a renewed one with this salt, and nobody saved the new recovery kit yet
   */
  const remember = (accountId: Uint8Array, secretKey: Uint8Array, kitMissing?: Uint8Array) => {
    keep(accountId, secretKey, kitMissing);
    const id = encodeBytes(accountId);
    if (sameDevice(readDevice(storage), { accountId: id, secretKey })) dropWaiting(storage, id);
  };
  const waits = (accountId: string) => waitingFor(storage, accountId).length > 0;
  const knows = (accountId: string) =>
    readDevice(storage)?.accountId === accountId || waits(accountId);
  return {
    device,
    forRenewal: forRenewal(storage, now, device),
    read,
    remember,
    remembersOther,
    /** False once this device was signed out: then it keeps nothing of the account any more */
    knows,
    /**
     * This device is signed out, or the account deleted: all of it goes, the waiting keys too.
     * Another account the device remembers by now, opened in another tab, stays: then false
     */
    signOut: () => {
      const id = device()?.accountId;
      if (id) dropWaiting(storage, id);
      if (id) cutShort.clear(id);
      const stored = readDevice(storage);
      const own = stored === undefined || stored.accountId === id;
      if (own) forgetDevice(storage);
      return own;
    },
    /** What the storage holds now: another tab may have renewed the keys since this one opened */
    current: () => {
      const [shown, stored] = [device(), readDevice(storage)];
      return stored?.accountId === shown?.accountId ? stored : shown;
    },
    /** Locked or signed out: a device that knows no account gets a waiting one back */
    locked: () => {
      giveBack(storage);
      read();
    },
    /**
     * An account renewed while another one is open (renewed.ts): its new Secret Key waits, now the
     * only one. The device goes on remembering the open account
     */
    keepWaiting: (accountId: Uint8Array, secretKey: Uint8Array, salt: Uint8Array) => {
      const id = encodeBytes(accountId);
      const waiting = { accountId: id, secretKey, salt, known: secretKey, at: now() };
      if (addWaiting(storage, waiting)) dropWaiting(storage, id, (w) => isTaken(w));
    },
    /**
     * Unlocked with the passphrase and this Secret Key; true if it is one that waited. A Secret Key
     * goes from the device only here, once another one opened AK with the server, or where the
     * person says so (kitSaved, signOut), never because of a salt alone. The offline copy shows
     * nothing about the server: then every key stays
     */
    unlocked: (accountId: Uint8Array, secretKey: Uint8Array, stored: Stored | undefined) => {
      const id = encodeBytes(accountId);
      const isThis = (key: { secretKey: Uint8Array }) =>
        constantTimeEqual(key.secretKey, secretKey);
      if (!stored && readDevice(storage)?.accountId === id) {
        show(id);
        return false;
      }
      const waiting = waitingFor(storage, id);
      const own = newKeysOf(storage, id).find(isThis);
      keep(accountId, secretKey, own && (stored?.accountSalt ?? own.salt));
      if (!stored || waiting.length === 0) return false;
      const kept = sameDevice(readDevice(storage), { accountId: id, secretKey });
      // A request just sent may yet reach the server: its key waits on
      dropWaiting(storage, id, (w) => (isThis(w) ? !kept : underWay(w, now())));
      onCut(id);
      return waiting.some(isThis);
    },
    moreKeys: (given: Uint8Array, id: string) => moreKeys(given, storage, id),
    /** The account's Secret Keys that its old recovery kit does not have (waiting-key.ts) */
    newKeysOf: (accountId: string) => newKeysOf(storage, accountId),
  };
};

export type DeviceMemory = ReturnType<typeof deviceMemory>;
