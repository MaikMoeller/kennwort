/**
 * Closing an account while one of its writes is under way (docs/sicherheitsdesign.md, P-03): what
 * the person saved just before the lock may still reach the server. AK and the sign-in key are
 * overwritten at once, no write needs them. The signing key goes with the last write under way, at
 * the latest after two seconds, which end the writes first; without one it goes at once.
 */
import type { Opened } from "./open-account.ts";

/** So long a write under way may go on after its account was closed */
export const WRITE_GRACE_MS = 2000;

export type Timers = {
  schedule?: ((run: () => void, ms: number) => unknown) | undefined;
  cancel?: ((timer: unknown) => void) | undefined;
  now?: (() => number) | undefined;
};

/** What a write asks for: whether it has to end, and the signal its requests end with */
export type Writing = { ended: () => boolean; signal: AbortSignal };

type Underway = {
  writes: Set<AbortController>;
  /** Once the account is closed: ends every write and overwrites the key; `late` when it is time */
  closing?: { end: () => void; late: () => boolean };
};

/** By the signing key itself: the same account unlocked anew has another copy of it */
const underway = new WeakMap<Uint8Array, Underway>();

const signingKey = (opened: Opened) => opened.keyBlock.ed.secretKey;

/** Runs a write of the open account, which may go on for a moment once the account is closed */
export const writing = async <T>(
  opened: Opened,
  run: (writing: Writing) => Promise<T>,
): Promise<T> => {
  const key = signingKey(opened);
  const held: Underway = underway.get(key) ?? { writes: new Set() };
  underway.set(key, held);
  const stop = new AbortController();
  held.writes.add(stop);
  const ended = () => {
    // A browser holds timers back while the page is in the background, or freezes it
    if (held.closing?.late()) held.closing.end();
    return stop.signal.aborted;
  };
  try {
    return await run({ ended, signal: stop.signal });
  } finally {
    held.writes.delete(stop);
    if (held.writes.size === 0) {
      underway.delete(key);
      held.closing?.end();
    }
  }
};

/** Overwrites the account's keys in memory, the signing key once no write needs it any more */
export const closeAccount = (opened: Opened | undefined, timers: Timers = {}) => {
  if (!opened) return;
  opened.accountKey.fill(0);
  opened.loginKey?.fill(0);
  const key = signingKey(opened);
  const held = underway.get(key);
  if (!held) return void key.fill(0);
  // The account on screen and the home account are often the same one
  if (held.closing) return;
  const schedule = timers.schedule ?? ((run, ms) => setTimeout(run, ms));
  const cancel = timers.cancel ?? ((timer) => clearTimeout(timer as number));
  const now = timers.now ?? Date.now;
  const until = now() + WRITE_GRACE_MS;
  const gone = new AbortController();
  const end = () => {
    cancel(timer);
    gone.abort();
    for (const write of held.writes) write.abort();
    key.fill(0);
  };
  const timer = schedule(end, WRITE_GRACE_MS);
  held.closing = { end, late: () => now() >= until };
  // A page that is left may be kept frozen, with its memory
  globalThis.addEventListener?.("pagehide", end, { signal: gone.signal });
};
