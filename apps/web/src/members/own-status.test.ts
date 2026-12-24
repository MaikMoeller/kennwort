import type { MemberView } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VaultsShown } from "../vaults/vault-store.ts";
import { CONFIRM_POLL_MS, createOwnStatus, isOwner, waitingOf } from "./own-status.ts";

// #179: what the list says to the account on screen: an owner's first steps, and to someone who
// accepted an invitation who still has to confirm them (P-08)
const id = (seed: number) => new Uint8Array(16).fill(seed);
const view = (seed: number, extra: Partial<MemberView> = {}): MemberView => ({
  accountId: id(seed),
  name: null,
  role: "member",
  status: "certified",
  ...extra,
});
const jonas = view(1, { role: "owner" });
const anna = view(2, { name: "Anna", role: "admin" });

describe("waitingOf", () => {
  it("names who invited the account while it has no certificate", () => {
    const max = view(3, { name: "Max", status: "waiting", invitedBy: id(2) });
    expect(waitingOf([jonas, anna, max], id(3))).toEqual({ name: "Anna" });
  });

  // #190: a name the company's root did not sign is the server's word and says so
  it("marks the inviter's name when only the server gives it", () => {
    setLocale("de", { reload: false });
    const unsigned = view(2, { name: null, unconfirmedName: "Anna", role: "admin" });
    const max = view(3, { status: "waiting", invitedBy: id(2) });
    expect(waitingOf([jonas, unsigned, max], id(3))).toEqual({ name: "Anna (Name unbestätigt)" });
  });

  it("knows no name when the inviter has none, is not listed, has left or is not told", () => {
    const by = (invitedBy: Uint8Array | null | undefined, people: MemberView[] = [jonas, anna]) =>
      waitingOf(
        [
          ...people,
          view(3, { status: "waiting", ...(invitedBy === undefined ? {} : { invitedBy }) }),
        ],
        id(3),
      );
    expect(by(id(1))).toEqual({ name: undefined });
    expect(by(id(9))).toEqual({ name: undefined });
    expect(by(id(2), [jonas, { ...anna, leftAt: 1_800_000_000_000 }])).toEqual({ name: undefined });
    expect(by(null)).toEqual({ name: undefined });
    expect(by(undefined)).toEqual({ name: undefined });
  });

  it("waits for nobody once the account is confirmed, and for an account not in the list", () => {
    expect(waitingOf([jonas, view(3, { invitedBy: id(1) })], id(3))).toBeUndefined();
    expect(waitingOf([jonas], id(3))).toBeUndefined();
    // Other accounts that wait are not this one
    expect(waitingOf([jonas, view(3, { status: "waiting" })], id(1))).toBeUndefined();
  });
});

describe("isOwner", () => {
  it("is true only for a confirmed owner", () => {
    expect(isOwner([jonas, anna], id(1))).toBe(true);
    expect(isOwner([jonas, anna], id(2))).toBe(false);
    expect(isOwner([{ ...jonas, status: "invalid" }], id(1))).toBe(false);
    expect(isOwner([], id(1))).toBe(false);
  });
});

describe("createOwnStatus", () => {
  /** The tab in the background or in front, as the browser tells the page */
  const tab = (hidden: boolean) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  };
  afterEach(() => {
    vi.useRealTimers();
    tab(false);
  });

  it("asks no more often than every ten seconds", () => {
    expect(CONFIRM_POLL_MS).toBeGreaterThanOrEqual(10_000);
  });

  it("does not ask while the tab is hidden, and asks at once when it is back", () => {
    vi.useFakeTimers();
    const [shown] = createSignal<VaultsShown>(ready([jonas, anna, max]));
    const reload = vi.fn();
    const dispose = createRoot((d) => {
      createOwnStatus(
        { shown, reload },
        () => id(3),
        () => true,
      );
      return d;
    });
    flush();
    tab(true);
    vi.advanceTimersByTime(3 * CONFIRM_POLL_MS);
    expect(reload).not.toHaveBeenCalled();
    tab(false);
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(CONFIRM_POLL_MS);
    expect(reload).toHaveBeenCalledTimes(2);
    // Gone with the frame: the tab coming back asks nothing
    dispose();
    tab(true);
    tab(false);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  const ready = (people: MemberView[]): VaultsShown => ({
    state: "ready",
    vaults: [],
    refused: [],
    deleted: [],
    people,
    trust: {} as never,
    left: new Set(),
  });
  const max = view(3, { status: "waiting", invitedBy: id(2) });

  // #178: the own name for the rail and the settings
  it("knows the own row and name, marked unless signed, and keeps them while a load fails", () => {
    setLocale("de", { reload: false });
    const [shown, setShown] = createSignal<VaultsShown>({ state: "loading" });
    let dispose = () => {};
    const status = createRoot((d) => {
      dispose = d;
      return createOwnStatus(
        { shown, reload: () => {} },
        () => id(2),
        () => true,
      );
    });
    expect(status.name()).toBeUndefined();
    setShown(ready([jonas, anna]));
    flush();
    expect(status.me()).toEqual(anna);
    expect(status.name()).toBe("Anna");
    setShown({ state: "failed", error: "unreachable" });
    flush();
    expect(status.name()).toBe("Anna");
    setShown(ready([jonas, view(2, { unconfirmedName: "Anna" })]));
    flush();
    expect(status.name()).toBe("Anna (Name unbestätigt)");
    dispose();
  });

  it("loads the vaults anew every few seconds while the account waits, and stops once confirmed", () => {
    vi.useFakeTimers();
    const [shown, setShown] = createSignal<VaultsShown>({ state: "loading" });
    const reload = vi.fn();
    let dispose = () => {};
    const status = createRoot((d) => {
      dispose = d;
      return createOwnStatus(
        { shown, reload },
        () => id(3),
        () => true,
      );
    });
    flush();
    vi.advanceTimersByTime(CONFIRM_POLL_MS);
    expect(reload).not.toHaveBeenCalled();
    expect(status.waiting()).toBeUndefined();

    setShown(ready([jonas, anna, max]));
    flush();
    expect(status.waiting()).toEqual({ name: "Anna" });
    expect(status.firstSteps()).toBe(false);
    vi.advanceTimersByTime(CONFIRM_POLL_MS);
    expect(reload).toHaveBeenCalledTimes(1);

    // A load that failed says nothing about the confirmation: the notice stays, the asking goes on
    setShown({ state: "failed", error: "unreachable" });
    flush();
    expect(status.waiting()).toEqual({ name: "Anna" });
    vi.advanceTimersByTime(CONFIRM_POLL_MS);
    expect(reload).toHaveBeenCalledTimes(2);

    setShown(ready([jonas, anna, { ...max, status: "certified" }]));
    flush();
    expect(status.waiting()).toBeUndefined();
    vi.advanceTimersByTime(3 * CONFIRM_POLL_MS);
    expect(reload).toHaveBeenCalledTimes(2);
    dispose();
  });

  it("stops asking with the frame, at the lock", () => {
    vi.useFakeTimers();
    const [shown] = createSignal<VaultsShown>(ready([jonas, anna, max]));
    const reload = vi.fn();
    const dispose = createRoot((d) => {
      createOwnStatus(
        { shown, reload },
        () => id(3),
        () => true,
      );
      return d;
    });
    flush();
    dispose();
    vi.advanceTimersByTime(3 * CONFIRM_POLL_MS);
    expect(reload).not.toHaveBeenCalled();
  });

  it("offers an owner the first steps only once the entries loaded: empty until then says nothing", () => {
    const [shown] = createSignal<VaultsShown>(ready([jonas, anna]));
    const [loaded, setLoaded] = createSignal(false);
    const store = { shown, reload: () => {} };
    let dispose = () => {};
    const [owner, admin] = createRoot((d) => {
      dispose = d;
      return [id(1), id(2)].map((account) => createOwnStatus(store, () => account, loaded));
    });
    expect(owner?.firstSteps()).toBe(false);
    setLoaded(true);
    flush();
    expect(owner?.firstSteps()).toBe(true);
    expect(owner?.waiting()).toBeUndefined();
    expect(admin?.firstSteps()).toBe(false);
    dispose();
  });
});
