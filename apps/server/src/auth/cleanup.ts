/**
 * Sweeps the sign-in tables (#181): challenges nobody can answer any more and failed sign-ins that
 * no longer count for the lockout. Anyone can ask for a challenge without an account, so without
 * the sweep both tables grow for as long as the server runs.
 */
import { lte } from "drizzle-orm";
import type { Db } from "../db/database.ts";
import { loginChallenges, loginFailures } from "../db/schema.ts";
import { realTimers, type Timers } from "../updates/update-check.ts";
import { LOCKOUT } from "./limits.ts";

/** Well within a day: an expired row is gone an hour after it expired at the latest */
export const SWEEP_EVERY_MS = 60 * 60 * 1000;

/** One sweep; how many rows of each table it deleted */
export const sweepSignIn = (db: Db, now: number) => ({
  // Answering takes a challenge that expires after `now` (login-key.ts, deletion.ts)
  challenges: db
    .delete(loginChallenges)
    .where(lte(loginChallenges.expiresAt, now))
    .returning({ id: loginChallenges.id })
    .all().length,
  // The lockout counts failures after now - windowMs (limits.ts)
  failures: db
    .delete(loginFailures)
    .where(lte(loginFailures.at, now - LOCKOUT.windowMs))
    .returning({ id: loginFailures.id })
    .all().length,
});

/** Sweeps at the start, for what a stopped server left, and then every hour */
export const startSignInSweep = (
  deps: { db: Db; now: () => number },
  timers: Timers = realTimers,
) => {
  const sweep = () => void sweepSignIn(deps.db, deps.now());
  sweep();
  timers.every(SWEEP_EVERY_MS, sweep);
};
