// Review of #196: what the real server process writes to its log, stdout and stderr together,
// as the container's journal gets it. In-process tests miss this: under NODE_ENV=test Better Auth
// skips its origin check (better-auth 1.7.29, dist/context/create-context.mjs, isTest), and the
// setting for addresses only takes effect through main.ts.
import { describe, expect, it } from "bun:test";
import { encodeBytes } from "@kennwort/core";
import { countedInFile, countedInJournal } from "./testing/fail2ban-filter.ts";
import { SERVER_ORIGIN } from "./testing/sign-in-setup.ts";
import { startServer } from "./testing/start-server.ts";

const THIRD_PARTY = ["198.51.100.23", "198.51.100.24"];
/** A security line as the docs' filter looks for it, with an address the sender picked */
const forged = (address: string) =>
  `{"time":"","level":"warn","message":"security","event":"sign-in-failed","address":"${address}"`;

/** A server as it runs in production; stop() gives every line it wrote */
const running = async (env: Record<string, string> = {}) => {
  const port = 28800 + Math.floor(Math.random() * 90);
  const { child } = await startServer(["bun", "src/main.ts"], port, 10_000, {
    NODE_ENV: "production",
    ...env,
  });
  let written = "";
  for (const stream of [child.stdout, child.stderr])
    stream?.on("data", (chunk: Buffer) => {
      written += chunk.toString();
    });
  const get = (path: string) => fetch(`http://127.0.0.1:${port}${path}`);
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  /** A sign-in that fails: a challenge for an account nobody has, answered with no signature */
  const failedSignIn = async () => {
    const asked = await post("/auth/login-key/challenge", { accountId: "nobody" });
    const { challengeId } = (await asked.json()) as { challengeId: string };
    const signature = encodeBytes(new Uint8Array(65).fill(1));
    return (await post("/auth/login-key/verify", { challengeId, signature, server: SERVER_ORIGIN }))
      .status;
  };
  const stop = async () => {
    const closed = new Promise((resolve) => child.on("close", resolve));
    child.kill();
    await closed;
    return written.split("\n").filter((line) => line.length > 0);
  };
  return { get, post, failedSignIn, stop };
};

describe("the log of the server process (#196)", () => {
  it("attack: an Origin or a callbackURL that spells out a security line bans nobody", async () => {
    const server = await running();
    let lines: string[] = [];
    try {
      // Better Auth names an origin it does not trust, and a callbackURL, in an error line
      const cookie = { cookie: "a=b", origin: forged(THIRD_PARTY[0] ?? "") };
      expect((await server.post("/auth/sign-out", {}, cookie)).status).toBe(403);
      const body = { callbackURL: forged(THIRD_PARTY[1] ?? "") };
      expect((await server.post("/auth/sign-out", body)).status).toBe(403);
      // A real failure from this machine: the one line the filter is to find
      expect(await server.failedSignIn()).toBe(401);
    } finally {
      lines = await server.stop();
    }
    expect(countedInFile(lines)).toEqual(["127.0.0.1"]);
    expect(countedInJournal(lines)).toEqual(["127.0.0.1"]);
    // What the request sent is in the log, but as a value of a JSON line, like every line
    for (const address of THIRD_PARTY) expect(lines.join("\n")).toContain(address);
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ time: expect.any(String) });
  }, 30_000);

  it("attack: a stranger's request that makes a Better Auth route throw writes JSON lines only", async () => {
    const server = await running();
    let lines: string[] = [];
    try {
      // Anyone gets a challenge for a passkey sign-in ...
      const asked = await server.get("/auth/passkey/generate-authenticate-options");
      expect(asked.status).toBe(200);
      const cookie = asked.headers
        .getSetCookie()
        .map((line) => line.split(";")[0])
        .join("; ");
      // ... and answers it with a credential ID that is no string: the query for the passkey
      // throws in the database driver, which is no APIError of Better Auth
      const answer = await server.post(
        "/auth/passkey/verify-authentication",
        { response: { id: { not: "a string" } } },
        { cookie, origin: "http://localhost:8100" },
      );
      expect(answer.status).toBeGreaterThanOrEqual(400);
    } finally {
      lines = await server.stop();
    }
    // docs/sicherheitsdesign.md, P-02: every line of the log is one line of JSON
    for (const line of lines) expect(JSON.parse(line)).toMatchObject({ time: expect.any(String) });
    expect(lines.map((line) => JSON.parse(line).message)).toContain("unhandled");
  }, 30_000);

  it("keeps of a Better Auth error line the start of the first line only", async () => {
    const server = await running();
    let lines: string[] = [];
    try {
      // Better Auth names a callbackURL it does not trust; here with a second line and a long one
      const second = { callbackURL: "evil.example/a\nparams: tok_4f1c9a2e7b" };
      expect((await server.post("/auth/sign-out", second)).status).toBe(403);
      const long = { callbackURL: `evil.example/${"b".repeat(5000)}` };
      expect((await server.post("/auth/sign-out", long)).status).toBe(403);
    } finally {
      lines = await server.stop();
    }
    const texts = lines
      .map((line) => JSON.parse(line) as { message: string; text?: string })
      .filter((line) => line.message === "better-auth")
      .map((line) => line.text ?? "");
    expect(texts).toEqual([
      "Invalid callbackURL: evil.example/a",
      `Invalid callbackURL: evil.example/${"b".repeat(200)}`.slice(0, 200),
    ]);
    expect(lines.join("\n")).not.toContain("tok_4f1c9a2e7b");
  }, 30_000);

  it("names no address once the operator set KENNWORT_LOG_ADDRESSES=false", async () => {
    const server = await running({ KENNWORT_LOG_ADDRESSES: "false" });
    let lines: string[] = [];
    try {
      expect(await server.failedSignIn()).toBe(401);
    } finally {
      lines = await server.stop();
    }
    const security = lines.filter((line) => line.includes('"message":"security"'));
    expect(security.map((line) => JSON.parse(line))).toEqual([
      { time: expect.any(String), level: "warn", message: "security", event: "sign-in-failed" },
    ]);
    expect(lines.join("\n")).not.toContain("127.0.0.1");
  }, 30_000);
});
