// Review of #196: whom the fail2ban filter of docs/verwaltung.md bans, and parts of the security
// log the pull request's own tests did not reach
import { describe, expect, it } from "bun:test";
import { AuditExport, encodeBytes, postTo, signInWithPassphrase } from "@kennwort/core";
import { createLog } from "../log.ts";
import { countedInFile, countedInJournal } from "../testing/fail2ban-filter.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { SERVER_ORIGIN } from "../testing/sign-in-setup.ts";
import { LOCKOUT } from "./limits.ts";

const CODE = "setup-code-of-weber-haustechnik";
const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const STRANGER = "203.0.113.7";
const JONAS_AT_HOME = "192.0.2.50";
type Line = Record<string, unknown>;

const weber = async (more: Parameters<typeof ownerWithKeys>[4] = {}) => {
  const lines: string[] = [];
  const log = createLog("debug", (line) => lines.push(line));
  const w = await ownerWithKeys(CODE, PASSPHRASE, true, false, { ...more, log });
  const security = () =>
    lines.map((line) => JSON.parse(line) as Line).filter((line) => line.message === "security");
  const signIn = (ip: string, passphrase: string) =>
    signInWithPassphrase(
      postTo(SERVER_ORIGIN, async (path, body) => {
        const answer = await w.setup.request(path, { body, ip });
        return { status: answer.status, json: await answer.json() };
      }),
      w.owner.accountId,
      passphrase,
      w.owner.secretKey,
      quick,
    );
  return { ...w, lines, security, signIn, accountId: encodeBytes(w.owner.accountId) };
};

describe("whom the fail2ban filter bans (#196)", () => {
  it("attack: a stranger on the same /64 locks the origin; the person's own tries then count against nobody", async () => {
    const w = await weber();
    const stranger = "2001:db8:abcd:1::7";
    const jonas = "2001:db8:abcd:1::50";
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++)
      await w.signIn(stranger, "falsch geraten");
    // Jonas on the same /64, with the right passphrase, is kept out by the origin lock
    for (let attempt = 0; attempt < 12; attempt++)
      expect(await w.signIn(jonas, PASSPHRASE)).toEqual({ ok: false, error: "locked" });
    // The operator still sees each of his tries ...
    expect(w.security().filter((line) => line.address === jonas)).toHaveLength(12);
    // ... but the lines fail2ban counts are the stranger's alone
    expect(new Set(countedInFile(w.lines))).toEqual(new Set([stranger]));
    expect(new Set(countedInJournal(w.lines))).toEqual(new Set([stranger]));
  });

  it("attack: a security line spelled out behind other text of a line counts against nobody", () => {
    const spelled =
      '{"time":"2026-12-11T10:00:00.000Z","level":"warn","message":"security","event":"sign-in-failed","address":"198.51.100.23"}';
    // The way a dependency writes a client's value on its own, as Better Auth's loggers do
    const lines = [
      `Better Auth: Invalid origin: ${spelled}`,
      `2026-12-11T10:00:00.000Z ERROR [Better Auth]: ${spelled}`,
      `unhandled ${spelled}`,
    ];
    expect(countedInFile(lines)).toEqual([]);
    expect(countedInJournal(lines)).toEqual([]);
    // The line itself is found, in a file and in the journal
    expect(countedInFile([spelled])).toEqual(["198.51.100.23"]);
    expect(countedInJournal([spelled])).toEqual(["198.51.100.23"]);
  });
});

describe("whom the fail2ban filter bans when a stranger's page sends the requests (#196)", () => {
  /** The jail of docs/verwaltung.md: maxretry = 10 in findtime = 10m */
  const MAXRETRY = 10;
  const ofJonas = (addresses: string[]) => addresses.filter((address) => address === JONAS_AT_HOME);

  it("attack: the page makes the person's browser answer the stranger's challenges; her address is not counted", async () => {
    const w = await weber();
    // The stranger asks for challenges from his own address, each for a name nobody has
    const challengeIds: string[] = [];
    for (let i = 0; i < MAXRETRY; i++) {
      const asked = await w.setup.request("/auth/login-key/challenge", {
        body: { accountId: `nobody-${i}` },
        ip: STRANGER,
      });
      challengeIds.push(((await asked.json()) as { challengeId: string }).challengeId);
    }
    // Jonas opens the stranger's page. Its script sends each challenge back with no signature:
    // fetch(url, { method: "POST", mode: "no-cors", body }) is a simple request, which a browser
    // sends across sites without asking the server first (Fetch, CORS-safelisted content type
    // text/plain), from Jonas's address and with these headers
    const fromThePage = {
      "content-type": "text/plain;charset=UTF-8",
      origin: "https://evil.example",
      referer: "https://evil.example/",
      "sec-fetch-site": "cross-site",
      "sec-fetch-mode": "no-cors",
      "sec-fetch-dest": "empty",
    };
    const signature = encodeBytes(new Uint8Array(65).fill(1));
    for (const challengeId of challengeIds) {
      const answer = await w.setup.request("/auth/login-key/verify", {
        body: { challengeId, signature, server: SERVER_ORIGIN },
        ip: JONAS_AT_HOME,
        headers: fromThePage,
      });
      expect(answer.status).toBe(400);
    }
    // Jonas typed nothing wrong: fail2ban must not find his address
    expect(ofJonas(countedInFile(w.lines))).toEqual([]);
    expect(ofJonas(countedInJournal(w.lines))).toEqual([]);
    // The challenges are still the stranger's to answer, under his own address
    const own = await w.setup.request("/auth/login-key/verify", {
      body: { challengeId: challengeIds[0], signature, server: SERVER_ORIGIN },
      ip: STRANGER,
    });
    expect(own.status).toBe(401);
    expect(countedInFile(w.lines)).toEqual([STRANGER]);
  });

  it("attack: the page loads thirty images from a sign-in route; the person's address is not counted", async () => {
    const w = await weber();
    // <img src="https://kennwort.example/auth/passkey/generate-authenticate-options?n"> thirty
    // times: Better Auth's limit of 20 a minute answers 429 from the twenty-first on
    const statuses: number[] = [];
    for (let i = 0; i < 20 + MAXRETRY; i++) {
      const answer = await w.setup.request(`/auth/passkey/generate-authenticate-options?${i}`, {
        method: "GET",
        ip: JONAS_AT_HOME,
        headers: {
          referer: "https://evil.example/",
          "sec-fetch-site": "cross-site",
          "sec-fetch-mode": "no-cors",
          "sec-fetch-dest": "image",
        },
      });
      statuses.push(answer.status);
    }
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(MAXRETRY);
    expect(ofJonas(countedInFile(w.lines))).toEqual([]);
    expect(ofJonas(countedInJournal(w.lines))).toEqual([]);
  });
});

describe("the security log beside the sign-in (#196)", () => {
  it("counts a wrong confirmation of deleting the account like a failed sign-in: lines, lock and one audit event", async () => {
    const w = await weber();
    const confirm = async () => {
      const asked = await w.setup.request("/api/account/deletion/challenge", {
        method: "POST",
        token: w.token,
        ip: JONAS_AT_HOME,
      });
      const { challengeId } = (await asked.json()) as { challengeId: string };
      const signature = encodeBytes(new Uint8Array(65).fill(1));
      const answer = await w.setup.request("/api/account", {
        method: "DELETE",
        token: w.token,
        ip: JONAS_AT_HOME,
        body: { challengeId, signature, server: SERVER_ORIGIN },
      });
      return answer.status;
    };
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++) expect(await confirm()).toBe(401);
    expect(await confirm()).toBe(423);
    const line = (event: string) => ({ event, address: JONAS_AT_HOME, account: w.accountId });
    expect(w.security()).toMatchObject([
      ...Array.from({ length: LOCKOUT.failures }, () => line("sign-in-failed")),
      line("sign-in-locked"),
      line("sign-in-while-locked"),
    ]);
    const audit = AuditExport.parse(
      await (await w.setup.request("/api/audit", { token: w.token })).json(),
    );
    const locks = audit.events.filter((event) => event.action === "sign-in-locked");
    expect(locks.map(({ actor, subject }) => ({ actor, subject }))).toEqual([
      { actor: w.accountId, subject: "delete" },
    ]);
  });

  it("leaves a path out of the line that is longer than any route's", async () => {
    const w = await weber({ rateLimit: 1 });
    const path = `/auth/pairings/${"A".repeat(300)}/poll`;
    await w.setup.request(path, { body: {}, ip: STRANGER });
    expect((await w.setup.request(path, { body: {}, ip: STRANGER })).status).toBe(429);
    expect(w.security()).toEqual([
      {
        time: expect.any(String),
        level: "warn",
        message: "security",
        event: "rate-limited",
        address: STRANGER,
      },
    ]);
  });
});
