/**
 * The unlocked accounts in memory and the automatic lock (P-03), split from session.ts: locking
 * overwrites every account key it holds, so nothing usable lingers once the references are gone. A
 * save under way keeps its signing key for a moment (closing.ts in packages/client).
 */
import { closeAccount } from "@kennwort/client/session/closing.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { LOCK_AFTER_MS } from "@kennwort/client/session/unlock.ts";
import { encodeBytes } from "@kennwort/core";
import { createSignal } from "solid-js";

type LockDeps = {
  lockAfterMs?: number | undefined;
  schedule?: ((run: () => void, ms: number) => unknown) | undefined;
  cancel?: ((timer: unknown) => void) | undefined;
  now?: (() => number) | undefined;
};

/**
 * Where an account under its renewed keys is now: on screen, behind another company's, nowhere as it
 * is locked, or nowhere as another account is open
 */
export type RenewedPlace = "on-screen" | "behind" | "locked" | "other-open";

/** Whether two open accounts are the same account */
const sameAccount = (a: Opened, b: Opened) => encodeBytes(a.accountId) === encodeBytes(b.accountId);

/**
 * The open account in memory and the automatic lock (P-03). The lock keeps its own copy of what is
 * open: a signal read right after its write still gives the old value until the next flush, and
 * the timer must start the moment an account opens (review of K-304). Besides the account on
 * screen it keeps the home account, the one unlocked with the passphrase: with several companies
 * (K-605, P-27) the account on screen may be another company's, and the way back is the home's.
 * `onLock` runs whenever the open account is dropped, `onLocked` only if no other one follows.
 */
export const createLock = (
  deps: LockDeps,
  onLock: () => void = () => {},
  onLocked: () => void = () => {},
) => {
  const [opened, setOpenedSignal] = createSignal<Opened>();
  const [home, setHomeSignal] = createSignal<Opened>();
  const schedule = deps.schedule ?? ((run, ms) => setTimeout(run, ms));
  const cancel = deps.cancel ?? ((timer) => clearTimeout(timer as number));
  const now = deps.now ?? Date.now;
  /** Overwrites an account's keys in memory (P-03) */
  const wipe = (value: Opened | undefined) => closeAccount(value, { schedule, cancel, now });
  let timer: unknown;
  let lastUse = 0;
  let current: Opened | undefined;
  let homeNow: Opened | undefined;
  let lockAfter = deps.lockAfterMs ?? LOCK_AFTER_MS;
  // For the pages that say it; the timer takes the value above (see the signal of the account)
  const [shownLockAfter, setShownLockAfter] = createSignal(lockAfter);
  const setHome = (value: Opened | undefined) => {
    homeNow = value;
    setHomeSignal(value);
  };
  /** The account on screen; a newer state of the home account is the home's too */
  const setOpened = (value: Opened | undefined) => {
    current = value;
    setOpenedSignal(value);
    if (value && homeNow && sameAccount(value, homeNow)) setHome(value);
  };
  const drop = () => {
    cancel(timer);
    wipe(current);
    wipe(homeNow);
    setHome(undefined);
    setOpened(undefined);
    onLock();
  };
  const lock = () => {
    drop();
    onLocked();
  };
  // Clamped to the lock time: Date.now follows the wall clock, and one set back would otherwise
  // put the last use in the future and keep the account open longer
  const scheduleLock = () => {
    cancel(timer);
    timer = schedule(lock, Math.min(lockAfter, Math.max(0, lastUse + lockAfter - now())));
  };
  /** Any use of the app pushes the automatic lock back */
  const touch = () => {
    if (!current) return;
    lastUse = now();
    scheduleLock();
  };
  /**
   * The company policy's lock time (K-304). It counts from the last use: the policy arrives a
   * moment after unlocking, and its arrival is no use of the app (a slow server would otherwise
   * keep an idle account open longer); an account idle for longer than the new time locks at once
   */
  const setLockAfter = (ms: number) => {
    lockAfter = ms;
    setShownLockAfter(ms);
    if (current) scheduleLock();
  };
  // Another account opened while one is unlocked (setup or invitation) drops the first one properly
  const open = (value: Opened) => {
    drop();
    setHome(value);
    setOpened(value);
    touch();
  };
  /**
   * Another company of the home account on screen (K-605): the company's account that was on
   * screen is wiped, the home stays open in memory
   */
  const switchTo = (value: Opened) => {
    if (current && homeNow && !sameAccount(current, homeNow)) wipe(current);
    setOpened(value);
    touch();
  };
  /**
   * The account under its renewed keys (P-12), only in place of the one the renewal began with,
   * known by its AK: locked meanwhile, it stays locked. Unlocked again since with the old keys, it
   * is locked too: they open nothing on the server any more
   */
  const renew = (from: Opened, next: Opened): RenewedPlace => {
    if (homeNow?.accountKey !== from.accountKey) {
      if (homeNow && !sameAccount(homeNow, next)) return "other-open";
      if (homeNow) lock();
      return "locked";
    }
    if (current && sameAccount(current, next)) {
      open(next);
      return "on-screen";
    }
    wipe(homeNow);
    setHome(next);
    return "behind";
  };
  return {
    opened,
    home,
    renew,
    setOpened,
    lock,
    touch,
    open,
    switchTo,
    setLockAfter,
    lockAfter: shownLockAfter,
  };
};
