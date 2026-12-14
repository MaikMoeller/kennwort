// #181: the sign-in tables do not grow for ever. Anyone can ask for challenges without an account,
// and every failed sign-in leaves a row.
import { describe, expect, it } from "bun:test";
import { loginChallenges, loginFailures } from "../db/schema.ts";
import { signInSetup } from "../testing/sign-in-setup.ts";
import type { Timers } from "../updates/update-check.ts";
import { SWEEP_EVERY_MS, startSignInSweep, sweepSignIn } from "./cleanup.ts";
import { isLocked, LOCKOUT, recordFailure } from "./limits.ts";

const DAY = 24 * 60 * 60 * 1000;

/** Timers the test runs by hand, on the setup's clock */
const handTimers = (clock: { now: () => number; advance: (ms: number) => number }) => {
  const jobs: { every: number; next: number; run: () => void }[] = [];
  const timers: Timers = {
    after: (ms, run) => void jobs.push({ every: 0, next: clock.now() + ms, run }),
    every: (ms, run) => void jobs.push({ every: ms, next: clock.now() + ms, run }),
  };
  /** Moves the clock in steps of a minute and runs what is due */
  const pass = (ms: number) => {
    for (let passed = 0; passed < ms; passed += 60_000) {
      clock.advance(60_000);
      for (const job of jobs.filter((j) => j.next <= clock.now())) {
        job.run();
        job.next = job.every ? job.next + job.every : Number.POSITIVE_INFINITY;
      }
    }
  };
  return { timers, pass };
};

describe("sweeping the sign-in tables (#181)", () => {
  it("after a day neither table holds an expired row", async () => {
    const setup = await signInSetup();
    const { timers, pass } = handTimers(setup.clock);
    startSignInSweep({ db: setup.db, now: setup.clock.now }, timers);
    // An attacker without an account asks for challenges and never answers; someone guesses
    for (let i = 0; i < 30; i++)
      expect(
        (await setup.request("/auth/login-key/challenge", { body: { accountId: `konto-${i}` } }))
          .status,
      ).toBe(200);
    for (let i = 0; i < 30; i++)
      recordFailure(setup.db, `konto-${i % 3}`, "address:test", setup.clock.now());
    expect(setup.db.select().from(loginChallenges).all()).toHaveLength(30);
    expect(setup.db.select().from(loginFailures).all()).toHaveLength(30);
    pass(DAY);
    expect(setup.db.select().from(loginChallenges).all()).toEqual([]);
    expect(setup.db.select().from(loginFailures).all()).toEqual([]);
  });

  it("runs again and again, not only once", async () => {
    const setup = await signInSetup();
    const { timers, pass } = handTimers(setup.clock);
    startSignInSweep({ db: setup.db, now: setup.clock.now }, timers);
    for (const day of [1, 2, 3]) {
      await setup.request("/auth/login-key/challenge", { body: { accountId: `tag-${day}` } });
      recordFailure(setup.db, "anna", "address:test", setup.clock.now());
      pass(DAY);
      expect(setup.db.select().from(loginChallenges).all()).toEqual([]);
      expect(setup.db.select().from(loginFailures).all()).toEqual([]);
    }
    expect(SWEEP_EVERY_MS).toBeLessThan(DAY);
  });

  it("keeps a challenge that can still be answered and failures that still lock", async () => {
    const setup = await signInSetup();
    const asked = await setup.request("/auth/login-key/challenge", { body: { accountId: "anna" } });
    const { challengeId } = (await asked.json()) as { challengeId: string };
    for (let i = 0; i < LOCKOUT.failures; i++)
      recordFailure(setup.db, "anna", "address:test", setup.clock.now());
    setup.clock.advance(60_000);
    expect(sweepSignIn(setup.db, setup.clock.now())).toEqual({ challenges: 0, failures: 0 });
    expect(
      setup.db
        .select()
        .from(loginChallenges)
        .all()
        .map((c) => c.id),
    ).toEqual([challengeId]);
    expect(isLocked(setup.db, "anna", "address:test", setup.clock.now())).toBe(true);
    // Once the lockout window has passed the rows no longer count, and go
    setup.clock.advance(LOCKOUT.windowMs);
    expect(isLocked(setup.db, "anna", "address:test", setup.clock.now())).toBe(false);
    expect(sweepSignIn(setup.db, setup.clock.now())).toEqual({
      challenges: 1,
      failures: LOCKOUT.failures,
    });
  });
});
