// Issue #196: failed sign-ins, locks and reached limits are visible to the operator (log lines
// with the address, for fail2ban) and to owners and admins (one audit event per series), and none
// of it carries a secret or lets a stranger write someone else's address into the log.
import { describe, expect, it } from "bun:test";
import {
  AuditExport,
  encodeBytes,
  postTo,
  signInWithPassphrase,
  verifyAudit,
} from "@kennwort/core";
import { createLog } from "../log.ts";
import { failregex } from "../testing/fail2ban-filter.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { SERVER_ORIGIN } from "../testing/sign-in-setup.ts";
import { LOCKOUT } from "./limits.ts";

const CODE = "setup-code-of-weber-haustechnik";
const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const ATTACKER = "203.0.113.7";
type Line = Record<string, unknown>;

const weber = async (more: Parameters<typeof ownerWithKeys>[4] = {}) => {
  const lines: string[] = [];
  const log = createLog("debug", (line) => lines.push(line));
  const w = await ownerWithKeys(CODE, PASSPHRASE, true, false, { ...more, log });
  const security = () =>
    lines.map((line) => JSON.parse(line) as Line).filter((line) => line.message === "security");
  const from = (ip: string, headers: Record<string, string> = {}) =>
    postTo(SERVER_ORIGIN, async (path, body) => {
      const answer = await w.setup.request(path, { body, ip, headers });
      return { status: answer.status, json: await answer.json() };
    });
  const guess = (ip = ATTACKER, headers: Record<string, string> = {}) =>
    signInWithPassphrase(
      from(ip, headers),
      w.owner.accountId,
      "falsch geraten",
      w.owner.secretKey,
      quick,
    );
  const audit = async () =>
    AuditExport.parse(await (await w.setup.request("/api/audit", { token: w.token })).json());
  return { ...w, lines, security, from, guess, audit, accountId: encodeBytes(w.owner.accountId) };
};

describe("a series of failed sign-ins (#196)", () => {
  it("writes a log line with the address for each failure and one audit event when the account locks", async () => {
    const w = await weber();
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++)
      expect(await w.guess()).toEqual({ ok: false, error: "denied" });
    expect(w.security()).toMatchObject([
      ...Array.from({ length: LOCKOUT.failures }, () => ({
        level: "warn",
        event: "sign-in-failed",
        address: ATTACKER,
        account: w.accountId,
      })),
      { level: "warn", event: "sign-in-locked", address: ATTACKER, account: w.accountId },
    ]);
    const locks = (await w.audit()).events.filter((event) => event.action === "sign-in-locked");
    expect(locks.map(({ actor, subject }) => ({ actor, subject }))).toEqual([
      { actor: w.accountId, subject: "passphrase" },
    ]);
  });

  it("writes a line, but no second audit event, for each try while the account is locked", async () => {
    const w = await weber();
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++) await w.guess();
    expect(await w.guess()).toEqual({ ok: false, error: "locked" });
    expect(w.security().at(-1)).toMatchObject({
      event: "sign-in-while-locked",
      address: ATTACKER,
      account: w.accountId,
    });
    const events = (await w.audit()).events;
    expect(events.filter((event) => event.action === "sign-in-locked")).toHaveLength(1);
    // The chain still checks: the server's own events carry no signature
    expect(
      verifyAudit(events, { companyId: events[0]?.companyId ?? "", publicKeysOf: () => [] }),
    ).toMatchObject({ ok: true });
  });

  it("starts a new series, with its own audit event, once the lock has passed", async () => {
    const w = await weber();
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++) await w.guess();
    w.setup.clock.advance(LOCKOUT.windowMs);
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++) await w.guess();
    const locks = (await w.audit()).events.filter((event) => event.action === "sign-in-locked");
    expect(locks).toHaveLength(2);
  });

  it("attack: failures spread so that each one is the fifth in the window write one audit event per window, not one each", async () => {
    const w = await weber();
    // The window slides: once four failures are in it, every further one within it locks anew
    const step = LOCKOUT.windowMs / LOCKOUT.failures + 1;
    for (let attempt = 0; attempt < 15; attempt++) {
      await w.guess();
      w.setup.clock.advance(step);
    }
    const locks = (await w.audit()).events.filter((event) => event.action === "sign-in-locked");
    // 15 failures over 45 minutes: at most one event in each window of 15 minutes
    expect(locks.length).toBeGreaterThan(0);
    expect(locks.length).toBeLessThanOrEqual(3);
    for (const [index, lock] of locks.entries())
      if (index > 0)
        expect(lock.time - (locks[index - 1]?.time ?? 0)).toBeGreaterThanOrEqual(LOCKOUT.windowMs);
  });

  it("puts no address into the audit chain, which nobody can shorten later", async () => {
    const w = await weber();
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++) await w.guess();
    expect(JSON.stringify(await w.audit())).not.toContain(ATTACKER);
  });

  it("logs a failure for an account that does not exist without the name the client sent, and audits nothing", async () => {
    const w = await weber();
    const before = (await w.audit()).events.length;
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++)
      await signInWithPassphrase(
        w.from(ATTACKER),
        new TextEncoder().encode("Sommer2026!"),
        "x",
        w.owner.secretKey,
        quick,
      );
    expect(w.security().map((line) => line.event)).toEqual([
      ...Array.from({ length: LOCKOUT.failures }, () => "sign-in-failed"),
      "sign-in-locked",
    ]);
    for (const line of w.security()) expect(line).not.toHaveProperty("account");
    expect((await w.audit()).events).toHaveLength(before);
  });
});

describe("reached limits (#196)", () => {
  it("writes a line with address and path when a sign-in route answers 429", async () => {
    const w = await weber({ rateLimit: 2 });
    const challenge = () =>
      w.setup.request("/auth/login-key/challenge", { body: { accountId: "x" }, ip: ATTACKER });
    expect((await challenge()).status).toBe(200);
    expect((await challenge()).status).toBe(200);
    expect(w.security()).toEqual([]);
    expect((await challenge()).status).toBe(429);
    expect(w.security()).toMatchObject([
      {
        level: "warn",
        event: "rate-limited",
        address: ATTACKER,
        path: "/auth/login-key/challenge",
      },
    ]);
  });

  it("writes the same line for Better Auth's own limit on the passkey routes", async () => {
    const w = await weber();
    const statuses: number[] = [];
    for (let i = 0; i < 40; i++)
      statuses.push(
        (
          await w.setup.request("/auth/passkey/generate-authenticate-options", {
            method: "GET",
            ip: ATTACKER,
          })
        ).status,
      );
    const limited = statuses.filter((status) => status === 429).length;
    expect(limited).toBeGreaterThan(0);
    expect(w.security()).toHaveLength(limited);
    expect(w.security()[0]).toMatchObject({
      event: "rate-limited",
      address: ATTACKER,
      path: "/auth/passkey/generate-authenticate-options",
    });
  });

  it("keeps the fetch ID of a one-time link out of the line", async () => {
    const w = await weber({ rateLimit: 1 });
    const open = () =>
      w.setup.request("/auth/links/GpplYT0ymcqF4R5MxemI3g/open", { body: {}, ip: ATTACKER });
    await open();
    expect((await open()).status).toBe(429);
    expect(w.lines.join("\n")).not.toContain("GpplYT0ymcqF4R5MxemI3g");
    expect(w.security().at(-1)).toMatchObject({ event: "rate-limited" });
  });
});

describe("the address in the log (#196)", () => {
  it("is left out of every security line when the operator turned addresses off", async () => {
    const w = await weber({ logAddresses: false, rateLimit: 30 });
    for (let attempt = 0; attempt <= LOCKOUT.failures; attempt++) await w.guess();
    for (let i = 0; i < 40; i++)
      await w.setup.request("/auth/login-key/challenge", {
        body: { accountId: "x" },
        ip: ATTACKER,
      });
    expect(w.security().map((line) => line.event)).toContain("sign-in-failed");
    expect(w.security().map((line) => line.event)).toContain("sign-in-locked");
    expect(w.security().map((line) => line.event)).toContain("sign-in-while-locked");
    expect(w.security().map((line) => line.event)).toContain("rate-limited");
    for (const line of w.security()) expect(line).not.toHaveProperty("address");
    expect(w.lines.join("\n")).not.toContain(ATTACKER);
  });

  it("attack: is the connection's, whatever X-Forwarded-For or client header a stranger sends", async () => {
    const w = await weber();
    await w.guess(ATTACKER, {
      "x-forwarded-for": "198.51.100.23",
      "x-real-ip": "198.51.100.23",
      forwarded: "for=198.51.100.23",
      "x-kennwort-client": "198.51.100.23",
    });
    expect(w.security()).toMatchObject([{ event: "sign-in-failed", address: ATTACKER }]);
    expect(w.lines.join("\n")).not.toContain("198.51.100.23");
  });

  it("attack: behind a proxy still ignores X-Forwarded-For of a peer that is no proxy", async () => {
    const w = await weber({ behindProxy: true });
    await w.guess(ATTACKER, { "x-forwarded-for": "198.51.100.23" });
    expect(w.security()).toMatchObject([{ event: "sign-in-failed", address: ATTACKER }]);
    expect(w.lines.join("\n")).not.toContain("198.51.100.23");
  });

  it("behind a proxy is the one the proxy appended, not what the client wrote before it", async () => {
    const w = await weber({ behindProxy: true });
    await w.guess("127.0.0.1", { "x-forwarded-for": `198.51.100.23, ${ATTACKER}` });
    expect(w.security()).toMatchObject([{ event: "sign-in-failed", address: ATTACKER }]);
    expect(w.lines.join("\n")).not.toContain("198.51.100.23");
  });

  it("attack: a forwarded value that is no address never reaches the log", async () => {
    const w = await weber({ behindProxy: true });
    await w.guess("127.0.0.1", { "x-forwarded-for": '198.51.100.23","event":"x' });
    expect(w.lines.join("\n")).not.toContain("198.51.100.23");
    for (const line of w.security()) expect(line).not.toHaveProperty("address");
  });
});

describe("attack: forged log lines (#196)", () => {
  const FORGED = `x"}\n{"time":"2026-12-11T10:00:00.000Z","level":"warn","message":"security","event":"sign-in-failed","address":"198.51.100.23"}`;

  it("an account name with a line break and a forged line stays out of the log", async () => {
    const w = await weber();
    const asked = await w.setup.request("/auth/login-key/challenge", {
      body: { accountId: FORGED.slice(0, 64) },
      ip: ATTACKER,
    });
    const { challengeId } = (await asked.json()) as { challengeId: string };
    await w.setup.request("/auth/login-key/verify", {
      body: {
        challengeId,
        signature: encodeBytes(new Uint8Array(65).fill(1)),
        server: SERVER_ORIGIN,
      },
      ip: ATTACKER,
    });
    expect(w.security()).toMatchObject([{ event: "sign-in-failed", address: ATTACKER }]);
    for (const line of w.lines) expect(line).not.toMatch(/[\n\r\u0085\u2028\u2029]/);
    expect(w.lines.join("\n")).not.toContain("198.51.100.23");
  });

  it("a path with an encoded line break and a forged line bans nobody", async () => {
    const w = await weber({ rateLimit: 1 });
    const path = `/auth/pairings/${encodeURIComponent(FORGED)}/poll`;
    await w.setup.request(path, { body: {}, ip: ATTACKER });
    expect((await w.setup.request(path, { body: {}, ip: ATTACKER })).status).toBe(429);
    // The limit's own line is there, with the sender's address; the filter no longer counts it
    expect(w.security()).toMatchObject([{ event: "rate-limited", address: ATTACKER }]);
    const banned = w.lines.map((line) => failregex().exec(line)?.groups?.addr).filter(Boolean);
    expect(banned).toEqual([]);
    for (const line of w.lines) expect(line).not.toMatch(/[\n\r\u0085\u2028\u2029]/);
  });
});

describe("the fail2ban filter of docs/verwaltung.md (#196)", () => {
  it("finds the address of each failed sign-in, and of nothing else", async () => {
    const w = await weber({ rateLimit: 30 });
    for (let attempt = 0; attempt <= LOCKOUT.failures; attempt++) await w.guess();
    for (let i = 0; i < 40; i++)
      await w.setup.request("/auth/login-key/challenge", {
        body: { accountId: "x" },
        ip: ATTACKER,
      });
    const matched = w.lines
      .filter((line) => failregex().test(line))
      .map((line) => JSON.parse(line));
    // Not a try on a locked account or a reached limit: an uninvolved person writes those lines
    // too, kept out by a stranger's failures or sent here by a stranger's page (review of #196)
    for (const event of ["sign-in-while-locked", "rate-limited"])
      expect(w.security().map((line) => line.event)).toContain(event);
    expect(new Set(matched.map((line: Line) => line.event))).toEqual(new Set(["sign-in-failed"]));
    expect(new Set(matched.map((line: Line) => line.address))).toEqual(new Set([ATTACKER]));
    // The owner's own requests from another address are in the log, and match nothing
    expect(w.lines.some((line) => line.includes('"message":"request"'))).toBe(true);
  });

  it("finds an IPv6 address as well", async () => {
    const w = await weber();
    await w.guess("2001:db8::7");
    const found = w.lines.map((line) => failregex().exec(line)?.groups?.addr).filter(Boolean);
    expect(found).toEqual(["2001:db8::7"]);
  });
});

describe("no secret in a log line (#196)", () => {
  it("a whole sign-in, right and wrong, leaves no token, key, signature, challenge or code in the log", async () => {
    const w = await weber();
    const seen: string[] = [];
    const recording = postTo(SERVER_ORIGIN, async (path: string, body: unknown) => {
      const answer = await w.setup.request(path, { body, ip: ATTACKER });
      const json = await answer.json();
      seen.push(...Object.values({ ...(body as object), ...(json as object) }).map(String));
      return { status: answer.status, json };
    });
    await signInWithPassphrase(recording, w.owner.accountId, "falsch", w.owner.secretKey, quick);
    const good = await signInWithPassphrase(
      recording,
      w.owner.accountId,
      PASSPHRASE,
      w.owner.secretKey,
      quick,
    );
    expect(good.ok).toBe(true);
    const written = w.lines.join("\n");
    // The account's ID is no secret and is meant to be there; everything else that went over
    // the wire is not
    const secrets = seen.filter((value) => value !== w.accountId && value.length >= 8);
    expect(secrets.length).toBeGreaterThanOrEqual(8);
    for (const secret of secrets) expect(written).not.toContain(secret);
    for (const secret of [
      CODE,
      PASSPHRASE,
      w.token,
      encodeBytes(w.owner.secretKey),
      encodeBytes(w.owner.upload.loginPublicKey),
    ])
      expect(written).not.toContain(secret);
  });

  it("a security line has only the fields the filter and the operator need", async () => {
    const w = await weber({ rateLimit: 30 });
    for (let attempt = 0; attempt <= LOCKOUT.failures; attempt++) await w.guess();
    for (let i = 0; i < 40; i++)
      await w.setup.request("/auth/login-key/challenge", {
        body: { accountId: "x" },
        ip: ATTACKER,
      });
    const allowed = new Set(["time", "level", "message", "event", "address", "account", "path"]);
    for (const line of w.security())
      for (const name of Object.keys(line)) expect(allowed.has(name)).toBe(true);
  });
});
