// Regression (review of K-203): the rate limit keys on the client-supplied X-Forwarded-For header (login-key.ts
// clientKey), so a client that changes the header per request is never limited
import { describe, expect, it } from "vitest";
import { SERVER_ORIGIN, signInSetup } from "../testing/sign-in-setup.ts";

describe("rate limit", () => {
  it("cannot be escaped by sending a different X-Forwarded-For on every request", async () => {
    const setup = await signInSetup({ rateLimit: 2 });
    const statuses: number[] = [];
    for (let i = 0; i < 10; i++)
      statuses.push(
        (
          await setup.request("/auth/login-key/challenge", {
            body: { accountId: "x" },
            headers: { "x-forwarded-for": `198.51.100.${i}` },
          })
        ).status,
      );
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(0);
  });

  it("behind a proxy counts the address the proxy appended, not what the client sent before it", async () => {
    const setup = await signInSetup({ rateLimit: 2, behindProxy: true });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (
          await setup.request("/auth/login-key/challenge", {
            body: { accountId: "x" },
            ip: "127.0.0.1",
            headers: { "x-forwarded-for": `198.51.100.${i}, 203.0.113.9` },
          })
        ).status,
      );
    expect(statuses).toEqual([200, 200, 429, 429]);
    // A second client behind the same proxy has its own bucket
    const other = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "127.0.0.1",
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    expect(other.status).toBe(200);
  });

  it("attack: ignores X-Forwarded-For from an untrusted public peer even when behindProxy is true", async () => {
    const setup = await signInSetup({ rateLimit: 2, behindProxy: true });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (
          await setup.request("/auth/login-key/challenge", {
            body: { accountId: "x" },
            ip: "198.51.100.5",
            headers: { "x-forwarded-for": `203.0.113.${i}` },
          })
        ).status,
      );
    expect(statuses).toEqual([200, 200, 429, 429]);
  });

  it("attack: stops after one proxy hop so a LAN client cannot spoof X-Forwarded-For", async () => {
    const setup = await signInSetup({ rateLimit: 2, behindProxy: true });
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push(
        (
          await setup.request("/auth/login-key/challenge", {
            body: { accountId: "x" },
            ip: "127.0.0.1",
            headers: { "x-forwarded-for": `198.51.100.${i}, 192.168.1.20` },
          })
        ).status,
      );
    expect(statuses).toEqual([200, 200, 429, 429]);
  });

  it("attack: canonicalizes IPv4-mapped IPv6 and IPv6 notations into one rate-limit bucket", async () => {
    const setup = await signInSetup({ rateLimit: 2 });
    const first = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "203.0.113.7",
    });
    const second = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "::ffff:203.0.113.7",
    });
    const third = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "::ffff:cb00:7107",
    });
    expect([first.status, second.status, third.status]).toEqual([200, 200, 429]);

    const v6a = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "2001:0db8:0000:0000:0000:0000:0000:0001",
    });
    const v6b = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "2001:db8::1",
    });
    const v6c = await setup.request("/auth/login-key/challenge", {
      body: { accountId: "x" },
      ip: "2001:DB8::1",
    });
    expect([v6a.status, v6b.status, v6c.status]).toEqual([200, 200, 429]);
  });

  it("attack: fresh IPv6 addresses out of one /64 share one rate-limit bucket (#180)", async () => {
    const setup = await signInSetup({ rateLimit: 2 });
    const statuses: number[] = [];
    for (const ip of [
      "2001:db8:1:2::1",
      "2001:db8:1:2::2",
      "2001:db8:1:2:a:b:c:d",
      "2001:db8:1:3::1",
    ])
      statuses.push(
        (await setup.request("/auth/login-key/challenge", { body: { accountId: "x" }, ip })).status,
      );
    expect(statuses).toEqual([200, 200, 429, 200]);
    const answers: number[] = [];
    for (const ip of ["2001:db8:9:9::1", "2001:db8:9:9::2", "2001:db8:9:9::3"])
      answers.push(
        (
          await setup.request("/auth/login-key/verify", {
            body: { challengeId: "nichts", signature: "A".repeat(87), server: SERVER_ORIGIN },
            ip,
          })
        ).status,
      );
    expect(answers).toEqual([401, 401, 429]);
  });

  it("limits accepting invitations as well", async () => {
    const setup = await signInSetup({ rateLimit: 2 });
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++)
      statuses.push((await setup.request("/auth/invitations/x/accept", { body: {} })).status);
    expect(statuses).toEqual([400, 400, 429]);
  });
});
