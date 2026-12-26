// A foreign server that passes a sign-in on (P-02, P-12, P-28): Jonas's device is connected to it,
// it fetches the challenge from the genuine server and hands his answer in there. Two servers on
// real sockets; what it gains must be nothing. Before the signature named the server, it got a
// session of the account: all ciphertexts and member data to read, the account state to overwrite,
// invitations, a passkey of its own, and with his confirmation the whole company deleted.
import { afterAll, describe, expect, it } from "bun:test";
import {
  answerChallenge,
  bytes,
  createCompany,
  encodeBytes,
  loginKeyPair,
  type Post,
  postTo,
  signInWithPassphrase,
  signInWithRecoveryKey,
} from "@kennwort/core";
import { sign } from "@kennwort/crypto";
import { count } from "drizzle-orm";
import { createApi } from "../../../../packages/client/src/session/api.ts";
import { serverFetch } from "../../../../packages/client/src/session/server-fetch.ts";
import { LOCKOUT } from "../auth/limits.ts";
import { accounts, authSession, loginFailures } from "../db/schema.ts";
import { createLog } from "../log.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";
import { invitationBody } from "../testing/sign-in-setup.ts";

const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const CODE = "setup-code-of-weber-haustechnik";
type Json = Record<string, unknown>;
type Owner = Awaited<ReturnType<typeof ownerWithKeys>>;

const stops: (() => void)[] = [];
afterAll(() => {
  for (const stop of stops) stop();
});

/** The genuine server on a socket of its own, configured with this address or the one it has */
const genuine = async (configured?: string) => {
  const lines: Json[] = [];
  // The address is known only once the socket is open; until then nobody asks
  const app: { fetch?: (request: Request) => Response | Promise<Response> } = {};
  const socket = Bun.serve({
    port: 0,
    fetch: (request) => app.fetch?.(request) ?? new Response(null, { status: 503 }),
  });
  stops.push(() => void socket.stop(true));
  const address = `http://localhost:${socket.port}`;
  const owner = await ownerWithKeys(CODE, PASSPHRASE, true, false, {
    origin: configured ?? address,
    log: createLog("warn", (line) => void lines.push(JSON.parse(line) as Json)),
  });
  app.fetch = (request) => owner.setup.app.fetch(request, { address: "192.0.2.1" });
  return { address, owner, security: () => lines.filter((l) => l.message === "security") };
};

/** The foreign one: passes every request on, with the body as `rewrite` leaves it */
const foreign = (target: string, rewrite: (body: Json) => Json = (body) => body) => {
  const tokens: string[] = [];
  const socket = Bun.serve({
    port: 0,
    fetch: async (request) => {
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("content-length");
      const passed = await fetch(`${target}${new URL(request.url).pathname}`, {
        method: request.method,
        headers,
        body: JSON.stringify(rewrite((await request.json()) as Json)),
      });
      const json = (await passed.json()) as Json;
      if (typeof json.token === "string") tokens.push(json.token);
      return Response.json(json, { status: passed.status });
    },
  });
  stops.push(() => void socket.stop(true));
  return { address: `http://localhost:${socket.port}`, tokens };
};

const send = async (url: string, body: unknown, method = "POST", token?: string) => {
  const answer = await fetch(url, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  return { status: answer.status, json: (await answer.json()) as Json };
};
/** Jonas's device, connected to this address */
const connected = (address: string): Post =>
  postTo(address, (path, body) => send(`${address}${path}`, body));

const WAYS = {
  passphrase: (post: Post, { owner }: Owner) =>
    signInWithPassphrase(post, owner.accountId, PASSPHRASE, owner.secretKey, quick),
  recovery: (post: Post, { owner }: Owner) =>
    signInWithRecoveryKey(post, owner.accountId, owner.recoveryKey),
};
const ways = Object.entries(WAYS);
const rows = (o: Owner, table: typeof authSession | typeof loginFailures) =>
  o.setup.db.select({ n: count() }).from(table).get()?.n;
const loginSecret = ({ owner }: Owner) =>
  loginKeyPair(PASSPHRASE, owner.upload.accountSalt, owner.secretKey, owner.accountId, quick)
    .secretKey;

describe("a foreign server passes the sign-in on", () => {
  it.each(ways)("attack: gets no session with the %s", async (_way, signIn) => {
    const real = await genuine();
    expect((await signIn(connected(real.address), real.owner)).ok).toBe(true);
    const sessions = rows(real.owner, authSession);
    const evil = foreign(real.address);
    // More often than the lock allows: the person's own device must not be locked out by it
    for (let attempt = 0; attempt <= LOCKOUT.failures; attempt++)
      expect(await signIn(connected(evil.address), real.owner)).toEqual({
        ok: false,
        error: "other-address",
      });
    expect(evil.tokens).toEqual([]);
    expect(rows(real.owner, authSession)).toBe(sessions);
    expect(rows(real.owner, loginFailures)).toBe(0);
    expect((await signIn(connected(real.address), real.owner)).ok).toBe(true);
    // The operator sees where the signature was meant for
    expect(real.security().at(-1)).toMatchObject({
      event: "sign-in-other-address",
      address: "192.0.2.1",
      account: encodeBytes(real.owner.owner.accountId),
      signedFor: evil.address,
    });
  });

  it.each(ways)(
    "attack: nor by saying it was signed for the genuine one (%s)",
    async (_w, signIn) => {
      const real = await genuine();
      const evil = foreign(real.address, (body) =>
        "signature" in body ? { ...body, server: real.address } : body,
      );
      expect(await signIn(connected(evil.address), real.owner)).toEqual({
        ok: false,
        error: "denied",
      });
      expect(evil.tokens).toEqual([]);
    },
  );

  it("attack: nor with a Host or forwarded header that names the foreign one", async () => {
    const real = await genuine();
    const { owner } = real.owner;
    const evil = "http://evil.example";
    const headers = { host: "evil.example", "x-forwarded-host": "evil.example", origin: evil };
    const post = postTo(evil, async (path, body) => {
      const answer = await real.owner.setup.request(path, { body, headers });
      return { status: answer.status, json: await answer.json() };
    });
    expect(
      await signInWithPassphrase(post, owner.accountId, PASSPHRASE, owner.secretKey, quick),
    ).toEqual({ ok: false, error: "other-address" });
  });

  it("attack: a confirmed deletion there deletes nothing at the genuine server", async () => {
    const real = await genuine();
    const { owner, setup, token } = real.owner;
    const accountId = encodeBytes(owner.accountId);
    const confirm = async (signedFor: string, says: string) => {
      const url = `${real.address}/api/account`;
      const asked = (await send(`${url}/deletion/challenge`, {}, "POST", token)).json;
      const challenge = bytes(32).parse(asked.challenge);
      const secret = loginSecret(real.owner);
      const signature = answerChallenge("delete", secret, signedFor, accountId, challenge);
      const body = { challengeId: asked.challengeId, signature: encodeBytes(signature) };
      return send(url, { ...body, server: says }, "DELETE", token);
    };
    const evil = "https://evil.example";
    expect(await confirm(evil, evil)).toEqual({ status: 409, json: { error: "other-address" } });
    expect(rows(real.owner, loginFailures)).toBe(0);
    expect((await confirm(evil, real.address)).status).toBe(401);
    expect(setup.db.select().from(accounts).all()).toHaveLength(1);
    expect((await confirm(real.address, real.address)).status).toBe(200);
  });
});

describe("a foreign server passes a new account on", () => {
  const api = (address: string) => createApi(serverFetch(address, fetch), address);
  const companies = (o: Owner) => o.setup.db.select().from(accounts).all().length;

  it("attack: a company set up there gives it no owner's session, here none comes to be", async () => {
    const real = await genuine();
    const evil = foreign(real.address);
    const { companyId, owner, rootPublicKey } = createCompany(PASSPHRASE, { derive: quick });
    const setUp = (at: string) => api(at).setup(CODE, companyId, owner.upload, rootPublicKey);
    expect(await setUp(evil.address)).toEqual({ ok: false, error: "other-address" });
    expect(evil.tokens).toEqual([]);
    expect(companies(real.owner)).toBe(1);
    expect(real.security().at(-1)).toMatchObject({
      event: "sign-in-other-address",
      signedFor: evil.address,
      expected: real.address,
    });
    const lying = foreign(real.address, (body) => ({ ...body, server: real.address }));
    expect((await setUp(lying.address)).ok).toBe(false);
    const older = foreign(real.address, ({ signature: _, server: __, ...body }) => body);
    expect((await setUp(older.address)).ok).toBe(false);
    expect([...lying.tokens, ...older.tokens]).toEqual([]);
    expect((await setUp(real.address)).ok).toBe(true);
  });

  it("attack: an invitation accepted there gives it no session and stays open", async () => {
    const real = await genuine();
    const evil = foreign(real.address);
    const made = await send(
      `${real.address}/api/invitations`,
      invitationBody("Anna"),
      "POST",
      real.owner.token,
    );
    const { id, token } = made.json as { id: string; token: string };
    const { owner } = createCompany(PASSPHRASE, { derive: quick });
    const accept = (at: string) => api(at).accept(id, token, owner.upload);
    expect(await accept(evil.address)).toEqual({ ok: false, error: "other-address" });
    expect(evil.tokens).toEqual([]);
    expect((await accept(real.address)).ok).toBe(true);
  });
});

describe("a client of before, whose signature names no server", () => {
  const old = { passphrase: "login", delete: "delete-account" };

  it("attack: gets no session, whoever hands its answer in, and counts for no lock", async () => {
    const real = await genuine();
    const accountId = encodeBytes(real.owner.owner.accountId);
    const url = `${real.address}/auth/login-key`;
    const answer = async (more: Json) => {
      const asked = (await send(`${url}/challenge`, { accountId })).json;
      const challenge = bytes(32).parse(asked.challenge);
      const signature = sign(loginSecret(real.owner), old.passphrase, accountId, challenge);
      const body = { challengeId: asked.challengeId, signature: encodeBytes(signature) };
      return send(`${url}/verify`, { ...body, ...more });
    };
    // Not 401: a client of before would tell the person that the passphrase was wrong
    for (let attempt = 0; attempt <= LOCKOUT.failures; attempt++)
      expect(await answer({})).toEqual({ status: 400, json: { error: "client-outdated" } });
    expect(rows(real.owner, loginFailures)).toBe(0);
    expect((await answer({ server: real.address })).status).toBe(401);
    expect((await answer({ server: "https://EVIL.example/" })).status).toBe(400);
  });

  it("attack: deletes nothing", async () => {
    const real = await genuine();
    const { owner, setup, token } = real.owner;
    const accountId = encodeBytes(owner.accountId);
    const url = `${real.address}/api/account`;
    const answer = async (more: Json) => {
      const asked = (await send(`${url}/deletion/challenge`, {}, "POST", token)).json;
      const challenge = bytes(32).parse(asked.challenge);
      const signature = sign(loginSecret(real.owner), old.delete, accountId, challenge);
      const body = { challengeId: asked.challengeId, signature: encodeBytes(signature) };
      return send(url, { ...body, ...more }, "DELETE", token);
    };
    expect(await answer({})).toEqual({ status: 400, json: { error: "client-outdated" } });
    expect(rows(real.owner, loginFailures)).toBe(0);
    expect((await answer({ server: real.address })).status).toBe(401);
    expect(setup.db.select().from(accounts).all()).toHaveLength(1);
  });
});

describe("a server people reach under another address than KENNWORT_PUBLIC_URL", () => {
  it("signs nobody in there, says why, locks nobody and names both addresses in the log", async () => {
    const real = await genuine("https://kennwort.weber-haustechnik.test");
    for (const [, signIn] of ways)
      expect(await signIn(connected(real.address), real.owner)).toEqual({
        ok: false,
        error: "other-address",
      });
    expect(rows(real.owner, loginFailures)).toBe(0);
    expect(real.security().at(-1)).toMatchObject({
      event: "sign-in-other-address",
      signedFor: real.address,
      expected: "https://kennwort.weber-haustechnik.test",
    });
  });

  it("a wrong passphrase there still counts for the lock", async () => {
    const real = await genuine("https://kennwort.weber-haustechnik.test");
    const { accountId, secretKey } = real.owner.owner;
    const guess = () =>
      signInWithPassphrase(connected(real.address), accountId, "geraten", secretKey, quick);
    for (let attempt = 0; attempt < LOCKOUT.failures; attempt++)
      expect(await guess()).toEqual({ ok: false, error: "denied" });
    expect(await guess()).toEqual({ ok: false, error: "locked" });
  });
});
