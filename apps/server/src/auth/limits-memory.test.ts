// #181: the rate limiter in memory forgets addresses that stopped calling; before, one key per
// address ever seen stayed for the life of the process
import { describe, expect, it } from "bun:test";
import { rateLimiter } from "./limits.ts";

describe("rateLimiter's memory (#181)", () => {
  it("attack: a million addresses that call once are not kept past the window", () => {
    let time = 0;
    const allow = rateLimiter(20, 60_000, () => time);
    for (let i = 0; i < 5000; i++) allow(`challenge:198.51.${i >> 8}.${i & 0xff}`);
    expect(allow.size()).toBe(5000);
    time += 60_001;
    allow("challenge:192.0.2.1");
    expect(allow.size()).toBe(1);
  });

  it("still counts a key that keeps calling across a sweep", () => {
    let time = 0;
    const allow = rateLimiter(2, 60_000, () => time);
    expect(allow("a")).toBe(true);
    time = 59_000;
    expect(allow("a")).toBe(true);
    time = 60_500;
    // The call at 0 has left the window, the one at 59 000 has not
    expect(allow("b")).toBe(true);
    expect(allow("a")).toBe(true);
    expect(allow("a")).toBe(false);
    expect(allow.size()).toBe(2);
  });

  it("attack: a key that is refused over and over does not keep others in memory", () => {
    let time = 0;
    const allow = rateLimiter(1, 60_000, () => time);
    expect(allow("angreifer")).toBe(true);
    const allowedAt: number[] = [];
    for (let i = 0; i < 100; i++) {
      time += 1000;
      allow(`einmal-${i}`);
      if (allow("angreifer")) allowedAt.push(time);
    }
    // Once per window, however often it asks: the call at 0 leaves the window at 60 000
    expect(allowedAt).toEqual([60_000]);
    // 100 s later: only the calls of the last window are left
    expect(allow.size()).toBeLessThanOrEqual(62);
  });

  it("limits each key on its own, as before", () => {
    let time = 0;
    const allow = rateLimiter(2, 1000, () => time);
    expect([allow("a"), allow("a"), allow("a"), allow("b")]).toEqual([true, true, false, true]);
    time = 1001;
    expect([allow("a"), allow("a"), allow("a")]).toEqual([true, true, false]);
  });
});
