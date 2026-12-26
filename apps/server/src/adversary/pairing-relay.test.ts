// The twin of relay-attacks.test.ts for adding a device (P-04): the new device, such as the mobile
// app, is connected to a foreign server that passes the pairing on to the genuine one. Both codes
// match then, and the confirmation gives a session to whoever polls. Two servers on real sockets,
// and both apps' own steps.
import { afterAll, describe, expect, it } from "bun:test";
import { createApi } from "../../../../packages/client/src/session/api.ts";
import { serverFetch } from "../../../../packages/client/src/session/server-fetch.ts";
import { pairingLink, readPairingLink } from "../../../web/src/pairing/link.ts";
import { announce, answerPairing, entryCode, poll } from "../../../web/src/pairing/pairing.ts";
import { ownerWithKeys, quick } from "../testing/owner-with-keys.ts";

const PASSPHRASE = "Heizung-Wasser-Licht-Kupfer";
const stops: (() => void)[] = [];
afterAll(() => {
  for (const stop of stops) stop();
});

const listen = (fetch: (request: Request) => Response | Promise<Response>) => {
  const socket = Bun.serve({ port: 0, fetch });
  stops.push(() => void socket.stop(true));
  return `http://localhost:${socket.port}`;
};

/** The genuine server with an unlocked device, and a new device connected to it or to a relay */
const setUp = async (relayed: boolean) => {
  const app: { fetch?: (request: Request) => Response | Promise<Response> } = {};
  const genuine = listen((request) => app.fetch?.(request) ?? new Response(null, { status: 503 }));
  const owner = await ownerWithKeys("setup-code-of-weber-haustechnik", PASSPHRASE, true, false, {
    origin: genuine,
  });
  app.fetch = (request) => owner.setup.app.fetch(request, { address: "192.0.2.1" });
  const tokens: string[] = [];
  const foreign = listen(async (request) => {
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    const passed = await fetch(`${genuine}${new URL(request.url).pathname}`, {
      method: request.method,
      headers,
      body: await request.text(),
    });
    const json = (await passed.json()) as { token?: string };
    if (json.token) tokens.push(json.token);
    return Response.json(json, { status: passed.status });
  });
  const at = relayed ? foreign : genuine;
  const phone = createApi(serverFetch(at, fetch), at);
  const unlocked = createApi(serverFetch(genuine, fetch), genuine);
  return { genuine, phone, unlocked, owner, tokens };
};

/** Every step of both apps, with a person who types and compares the codes as asked */
const pair = async (w: Awaited<ReturnType<typeof setUp>>, server?: string) => {
  const { owner, token } = w.owner;
  const made = await announce(w.phone);
  if (!made) throw new Error("not announced");
  const link = readPairingLink(pairingLink({ ...made.link, ...(server ? { server } : {}) }));
  if (!link) throw new Error("no link");
  const consent = { code: entryCode(made), passphrase: PASSPHRASE };
  const opened = { accountKey: owner.accountKey, accountId: owner.accountId, token };
  const answered = await answerPairing(w.unlocked, opened, owner.secretKey, link, consent, quick);
  if (!answered.ok) return answered.error;
  const shown = await poll(w.phone, made);
  if (shown.state !== "answered" || shown.code !== answered.code) return "other-code";
  await w.unlocked.confirmPairing(token, link.id);
  return (await poll(w.phone, made)).state;
};

describe("a foreign server passes the pairing of a new device on", () => {
  it("joins the device that is connected to the genuine server", async () => {
    expect(await pair(await setUp(false))).toBe("confirmed");
  });

  it("attack: gets no session", async () => {
    const w = await setUp(true);
    expect(await pair(w)).toBe("other-server");
    expect(w.tokens).toEqual([]);
  });

  it("attack: nor when the link was changed to name the genuine server", async () => {
    const w = await setUp(true);
    expect(await pair(w, w.genuine)).toBe("wrong-code");
    expect(w.tokens).toEqual([]);
  });

  // A camera app on the unlocked device opens whatever address the code names. The foreign server's
  // page would read the secret, make a link of its own with the same entry code and send the person
  // on to the genuine server, where the account goes to a key of the foreign one
  it("attack: gets no visit from a camera app that opens the code on the new device's screen", async () => {
    const w = await setUp(true);
    const made = await announce(w.phone);
    if (!made) throw new Error("not announced");
    const shown = new URL(pairingLink(made.link, "https://tauri.localhost"));
    expect(shown.protocol).toBe("kennwort:");
    expect(shown.href).not.toContain(`${made.link.server}/`);
  });

  it("attack: nor the account with a link of its own, for all it can try", async () => {
    const w = await setUp(true);
    const { owner, token } = w.owner;
    const made = await announce(w.phone);
    const own = await announce(w.unlocked);
    if (!made || !own) throw new Error("not announced");
    // Even if it had the secret: the code covers 60 bits, of a pairing ID only the genuine server draws
    const typed = entryCode(made);
    const tried = Array.from({ length: 20_000 }, (_, n) => {
      const secret = new Uint8Array(32);
      new DataView(secret.buffer).setUint32(0, n);
      return { ...own, link: { ...own.link, secret } };
    });
    const alike = (length: number) =>
      tried.filter((p) => entryCode(p).slice(0, length) === typed.slice(0, length)).length;
    expect(alike(1)).toBeGreaterThan(0);
    expect(alike(typed.length)).toBe(0);
    const opened = { accountKey: owner.accountKey, accountId: owner.accountId, token };
    const consent = { code: typed, passphrase: PASSPHRASE };
    const answered = await answerPairing(
      w.unlocked,
      opened,
      owner.secretKey,
      own.link,
      consent,
      quick,
    );
    expect(answered).toEqual({ ok: false, error: "wrong-code" });
    expect(w.tokens).toEqual([]);
  });
});
