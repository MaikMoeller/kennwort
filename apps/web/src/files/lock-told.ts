/**
 * What an export or an import with files tells about the automatic lock (P-03, #195): the lock stays
 * as it is and ends them, so the page says after how long before and during the work, and afterwards
 * what the lock cut short.
 */
import { encodeBytes } from "@kennwort/core";
import { onCleanup, untrack } from "solid-js";
import type { Cut } from "../session/cut-short.ts";
import type { Session } from "../session/session.ts";

export type LockTold = {
  /** The lock time that holds now, by the setting or the company's policy */
  minutes: () => number;
  /** What the lock cut short last, until the page that said it is left or starts anew */
  cut: (kind: Cut["kind"]) => Cut | undefined;
  clear: () => void;
  locked: () => boolean;
  keep: (cut: Cut) => void;
};

export const lockTold = (session: Pick<Session, "opened" | "lockAfter" | "cutShort">): LockTold => {
  const accountOf = () => {
    const id = session.opened()?.accountId;
    return id && encodeBytes(id);
  };
  // Whose work it is: read once, as the frame is built anew for every account on screen
  const own = untrack(accountOf) ?? "";
  return {
    minutes: () => Math.round(session.lockAfter() / 60_000),
    cut: (kind) => session.cutShort.of(own, kind),
    clear: () => session.cutShort.clear(own),
    locked: () => untrack(accountOf) === undefined,
    keep: (cut) => session.cutShort.keep(own, cut),
  };
};

/**
 * For the page of one kind of work: `busy` gives how far it is while it runs. If the lock takes the
 * page away meanwhile, that is kept; `later` corrects it once the work itself has ended.
 */
export const watchLock = (
  told: () => LockTold | undefined,
  kind: Cut["kind"],
  busy: () => Omit<Cut, "kind"> | undefined,
) => {
  const lock = untrack(told);
  const cut = { short: false };
  onCleanup(() => {
    const now = untrack(busy);
    if (!lock?.locked()) return lock?.clear();
    if (!now) return;
    cut.short = true;
    lock.keep({ kind, ...now });
  });
  return {
    later: (finished: number, total: number) => {
      if (cut.short && lock?.cut(kind)) lock.keep({ kind, finished, total });
    },
  };
};
