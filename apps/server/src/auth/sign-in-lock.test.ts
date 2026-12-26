// Issue #180: failed sign-ins count per account and origin (address, known device or session), so
// someone who only knows an account ID cannot lock its owner out, while guessing stays braked.
// Weber Haustechnik: Jonas works in the office (198.51.100.7), a stranger tries from elsewhere.
import { describe, expect, it } from "bun:test";
import { encodeBytes, postTo, signInWithPassphrase, signInWithRecoveryKey } from "@kennwort/core";
import { count, eq } from "drizzle-orm";
import { loginFailures, notifications } from "../db/schema.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { SERVER_ORIGIN } from "../testing/sign-in-setup.ts";
import { DEVICE_HEADER, DEVICE_NAME_HEADER } from "./devices.ts";
import { clearFailures, isLocked, LOCKOUT, recordFailure } from "./limits.ts";

const CODE = "setup-code-of-weber-haustechnik";
const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const OFFICE = "198.51.100.7";
const STRANGER = "203.0.113.66";
const LAPTOP = "AAAAAAAAAAAAAAAAAAAAAA";
type Owner = Awaited<ReturnType<typeof ownerWithKeys>>;
type From = { ip?: string; headers?: Record<string, string>; token?: string };

const device = (id: string) => ({
  [DEVICE_HEADER]: id,
  [DEVICE_NAME_HEADER]: encodeURIComponent("Firefox · Linux"),
});

const signIn = (o: Owner, from: From, passphrase = PASSPHRASE) =>
  signInWithPassphrase(
    postTo(SERVER_ORIGIN, async (path, body) => {
      const answer = await o.setup.request(path, { body, ...from });
      return { status: answer.status, json: await answer.json() };
    }),
    o.owner.accountId,
    passphrase,
    o.owner.secretKey,
    quick,
  );
const fails = async (o: Owner, from: From, times: number = LOCKOUT.failures) => {
  const results: string[] = [];
  for (let attempt = 0; attempt < times; attempt++) {
    const result = await signIn(o, from, "falsch");
    results.push(result.ok ? "ok" : result.error);
  }
  return results;
};
const outcome = async (o: Owner, from: From) => {
  const result = await signIn(o, from);
  return result.ok ? "ok" : result.error;
};
const weber = (more: Parameters<typeof ownerWithKeys>[4] = {}) =>
  ownerWithKeys(CODE, PASSPHRASE, true, false, more);
const accountId = (o: Owner) => encodeBytes(o.owner.accountId);
const notes = (o: Owner) =>
  o.setup.db
    .select()
    .from(notifications)
    .all()
    .map(({ accountId, kind, subject, actor }) => ({ accountId, kind, subject, actor }));

describe("sign-in lock per account and origin (#180)", () => {
  it("attack: failures from a stranger's address do not lock the sign-in from another address", async () => {
    const o = await weber();
    expect(await fails(o, { ip: STRANGER }, LOCKOUT.failures + 1)).toEqual([
      ...Array(LOCKOUT.failures).fill("denied"),
      "locked",
    ]);
    expect(await outcome(o, { ip: OFFICE })).toBe("ok");
  });

  it("attack: a stranger's failures do not keep the person from signing in with the Recovery Key", async () => {
    const o = await weber();
    const recover = async (from: From, key: Uint8Array) => {
      const result = await signInWithRecoveryKey(
        postTo(SERVER_ORIGIN, async (path, body) => {
          const answer = await o.setup.request(path, { body, ...from });
          return { status: answer.status, json: await answer.json() };
        }),
        o.owner.accountId,
        key,
      );
      return result.ok ? "ok" : result.error;
    };
    const wrong = new Uint8Array(o.owner.recoveryKey.length).fill(9);
    const tries: string[] = [];
    for (let attempt = 0; attempt <= LOCKOUT.failures; attempt++)
      tries.push(await recover({ ip: STRANGER }, wrong));
    expect(tries).toEqual([...Array(LOCKOUT.failures).fill("denied"), "locked"]);
    // Passphrase and Recovery Key share the stranger's count, and the person has their own
    expect(await outcome(o, { ip: STRANGER })).toBe("locked");
    expect(await recover({ ip: OFFICE }, o.owner.recoveryKey)).toBe("ok");
  });

  it("brakes guessing per address: after five failures even the right passphrase waits for the window", async () => {
    const o = await weber();
    await fails(o, { ip: STRANGER });
    expect(await outcome(o, { ip: STRANGER })).toBe("locked");
    o.setup.clock.advance(LOCKOUT.windowMs - 1);
    expect(await outcome(o, { ip: STRANGER })).toBe("locked");
    o.setup.clock.advance(1);
    expect(await outcome(o, { ip: STRANGER })).toBe("ok");
  });

  it("attack: a steady pace gets no more than five answers checked in any 15 minutes", async () => {
    const o = await weber();
    const checkedAt: number[] = [];
    // One attempt a minute for an hour; the sliding window lets a guess through as one leaves it
    for (let minute = 0; minute < 60; minute++) {
      if ((await fails(o, { ip: STRANGER }, 1))[0] === "denied") checkedAt.push(minute);
      o.setup.clock.advance(60_000);
    }
    expect(checkedAt).toEqual([
      0, 1, 2, 3, 4, 15, 16, 17, 18, 19, 30, 31, 32, 33, 34, 45, 46, 47, 48, 49,
    ]);
    // One every three minutes is the same rate: the sixth waits as well
    const slow = await weber();
    const paced: string[] = [];
    for (let attempt = 0; attempt < 5; attempt++) {
      paced.push(...(await fails(slow, { ip: STRANGER }, 1)));
      slow.setup.clock.advance(3 * 60_000);
    }
    slow.setup.clock.advance(-60_000);
    expect([...paced, await outcome(slow, { ip: STRANGER })]).toEqual([
      ...Array(LOCKOUT.failures).fill("denied"),
      "locked",
    ]);
    expect(notes(slow)).toHaveLength(1);
  });

  it("attack: a signed-in owner elsewhere does not reset the stranger's count", async () => {
    const o = await weber();
    await fails(o, { ip: STRANGER }, LOCKOUT.failures - 1);
    expect(await outcome(o, { ip: OFFICE })).toBe("ok");
    expect(await fails(o, { ip: STRANGER }, 2)).toEqual(["denied", "locked"]);
  });

  it("attack: fresh IPv6 addresses out of one /64 share one count, another /64 has its own", async () => {
    const o = await weber();
    for (let host = 1; host <= LOCKOUT.failures; host++)
      expect(await fails(o, { ip: `2001:db8:1:2::${host}` }, 1)).toEqual(["denied"]);
    expect(await outcome(o, { ip: "2001:db8:1:2:ffff:ffff:ffff:ffff" })).toBe("locked");
    expect(await outcome(o, { ip: "2001:db8:1:3::1" })).toBe("ok");
  });

  it("attack: a forged X-Forwarded-For neither locks the named address out nor escapes the brake", async () => {
    const o = await weber();
    // The stranger names the office, then a fresh address per attempt
    expect(
      await fails(o, { ip: STRANGER, headers: { "x-forwarded-for": OFFICE } }, LOCKOUT.failures),
    ).toEqual(Array(LOCKOUT.failures).fill("denied"));
    expect(await outcome(o, { ip: OFFICE })).toBe("ok");
    expect(await outcome(o, { ip: STRANGER, headers: { "x-forwarded-for": "192.0.2.200" } })).toBe(
      "locked",
    );
  });

  it("attack: behind the proxy only the address the proxy appended counts, not what was sent before it", async () => {
    const o = await weber({ behindProxy: true });
    const viaProxy = (chain: string): From => ({
      ip: "127.0.0.1",
      headers: { "x-forwarded-for": chain },
    });
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++)
      await fails(o, viaProxy(`${OFFICE}, ${STRANGER}`), 1);
    expect(await outcome(o, viaProxy(`192.0.2.200, ${STRANGER}`))).toBe("locked");
    expect(await outcome(o, viaProxy(OFFICE))).toBe("ok");
    // Straight to the server, past the proxy: the header of a public peer never counts
    await fails(o, { ip: STRANGER, headers: { "x-forwarded-for": OFFICE } });
    expect(await outcome(o, viaProxy(OFFICE))).toBe("ok");
  });

  it("keeps a device the account knows able to sign in when its address is locked", async () => {
    const o = await weber();
    expect(await outcome(o, { ip: OFFICE, headers: device(LAPTOP) })).toBe("ok");
    // Someone in the same network (NAT, one proxy for all) uses the address up
    await fails(o, { ip: OFFICE });
    expect(await outcome(o, { ip: OFFICE })).toBe("locked");
    expect(await outcome(o, { ip: OFFICE, headers: device(LAPTOP) })).toBe("ok");
  });

  it("keeps a device with a valid session of the account able to sign in when its address is locked", async () => {
    const o = await weber();
    await fails(o, { ip: OFFICE });
    expect(await outcome(o, { ip: OFFICE })).toBe("locked");
    expect(await outcome(o, { ip: OFFICE, token: o.token })).toBe("ok");
  });

  it("attack: a made-up device ID or a colleague's session opens no new count", async () => {
    const o = await weber();
    const other = await o.setup.member(encodeBytes(o.company.companyId), "member");
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++)
      await fails(
        o,
        {
          ip: STRANGER,
          token: other.token,
          headers: device(`${"B".repeat(21)}${"ABCDE"[attempt]}`),
        },
        1,
      );
    expect(
      await outcome(o, { ip: STRANGER, token: other.token, headers: device("C".repeat(22)) }),
    ).toBe("locked");
  });

  it("brakes guessing from a known device as well, without locking the address", async () => {
    const o = await weber();
    expect(await outcome(o, { ip: OFFICE, headers: device(LAPTOP) })).toBe("ok");
    await fails(o, { ip: OFFICE, headers: device(LAPTOP) });
    expect(await outcome(o, { ip: OFFICE, headers: device(LAPTOP) })).toBe("locked");
    expect(await outcome(o, { ip: OFFICE })).toBe("ok");
  });

  it("answers an unknown account like a known one: five denials, then locked", async () => {
    const o = await weber();
    const attempt = async () => {
      const challenge = (await (
        await o.setup.request("/auth/login-key/challenge", {
          body: { accountId: "niemand" },
          ip: STRANGER,
        })
      ).json()) as { challengeId: string };
      const answer = await o.setup.request("/auth/login-key/verify", {
        body: {
          challengeId: challenge.challengeId,
          signature: "A".repeat(87),
          server: SERVER_ORIGIN,
        },
        ip: STRANGER,
      });
      return answer.status;
    };
    const statuses: number[] = [];
    for (let i = 0; i <= LOCKOUT.failures; i++) statuses.push(await attempt());
    expect(statuses).toEqual([...Array(LOCKOUT.failures).fill(401), 423]);
    expect(notes(o)).toEqual([]);
  });
});

describe("notification about failed sign-ins (#180)", () => {
  it("tells the account once an origin reached the limit, with IDs only", async () => {
    const o = await weber();
    await fails(o, { ip: STRANGER }, LOCKOUT.failures - 1);
    expect(notes(o)).toEqual([]);
    await fails(o, { ip: STRANGER }, 1);
    expect(notes(o)).toEqual([
      { accountId: accountId(o), kind: "sign-in-failed", subject: null, actor: null },
    ]);
    const listed = (await (
      await o.setup.request("/api/notifications", { token: o.token })
    ).json()) as { notifications: { kind: string; read: boolean }[]; unread: number };
    expect(listed.notifications.map((note) => note.kind)).toEqual(["sign-in-failed"]);
    expect(listed.unread).toBe(1);
  });

  it("attack: many addresses do not flood the list: none is added while one is unread", async () => {
    const o = await weber();
    for (let host = 1; host <= 4; host++) await fails(o, { ip: `203.0.113.${host}` });
    expect(notes(o)).toHaveLength(1);
    await o.setup.request("/api/notifications/read", { token: o.token, body: {} });
    await fails(o, { ip: "203.0.113.5" });
    expect(notes(o)).toHaveLength(2);
  });
});

describe("failure counters stay bounded (#180)", () => {
  const rows = (o: Owner) => o.setup.db.select({ n: count() }).from(loginFailures).get()?.n ?? 0;

  it("writes no more rows for an origin that is locked", async () => {
    const o = await weber();
    await fails(o, { ip: STRANGER }, LOCKOUT.failures + 5);
    expect(rows(o)).toBe(LOCKOUT.failures);
  });

  it("keeps no address: a stranger's origin is a keyed hash", async () => {
    const o = await weber();
    await fails(o, { ip: STRANGER }, 2);
    const origins = o.setup.db
      .select({ origin: loginFailures.origin })
      .from(loginFailures)
      .all()
      .map((row) => row.origin);
    expect(origins).toHaveLength(2);
    expect(new Set(origins).size).toBe(1);
    expect(origins[0]).toMatch(/^address:[A-Za-z0-9_-]{22}$/);
  });

  it("drops rows older than the window when the next failure is written", async () => {
    const o = await weber();
    await fails(o, { ip: STRANGER }, 3);
    o.setup.clock.advance(LOCKOUT.windowMs);
    await fails(o, { ip: OFFICE }, 1);
    expect(rows(o)).toBe(1);
  });

  it("keeps at most the given number of rows, the oldest go first", async () => {
    const o = await weber();
    const db = o.setup.db;
    for (let i = 0; i < 12; i++) recordFailure(db, `konto-${i}`, "address:192.0.2.1", 1000 + i, 10);
    expect(rows(o)).toBe(10);
    const left = (account: string) =>
      db
        .select({ n: count() })
        .from(loginFailures)
        .where(eq(loginFailures.accountId, account))
        .get()?.n;
    expect([left("konto-0"), left("konto-1"), left("konto-2"), left("konto-11")]).toEqual([
      0, 0, 1, 1,
    ]);
  });

  it("counts, locks and clears one origin of one account only", async () => {
    const o = await weber();
    const db = o.setup.db;
    const reached: boolean[] = [];
    for (let i = 0; i < LOCKOUT.failures; i++)
      reached.push(recordFailure(db, "anna", "address:192.0.2.1", 1000));
    expect(reached).toEqual([false, false, false, false, true]);
    expect(isLocked(db, "anna", "address:192.0.2.1", 1000)).toBe(true);
    expect(isLocked(db, "anna", "address:192.0.2.2", 1000)).toBe(false);
    expect(isLocked(db, "jonas", "address:192.0.2.1", 1000)).toBe(false);
    recordFailure(db, "anna", "address:192.0.2.2", 1000);
    clearFailures(db, "anna", "address:192.0.2.2");
    expect(isLocked(db, "anna", "address:192.0.2.1", 1000)).toBe(true);
    expect(isLocked(db, "anna", "address:192.0.2.1", 1000 + LOCKOUT.windowMs)).toBe(false);
  });
});
