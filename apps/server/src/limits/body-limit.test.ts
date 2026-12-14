// #181: no route takes a body of any size. An attacker needs no account for /auth, and a member or
// a stolen session none of the admin's rights, to make the server read 60 MiB into memory.
import { afterAll, describe, expect, it } from "bun:test";
import { oidcWeber } from "../testing/oidc-setup.ts";
import { MAX_BODY_BYTES } from "./limits.ts";

const { w } = await oidcWeber();
const { app } = w.o.setup;
const tooLarge = "x".repeat(MAX_BODY_BYTES + 1);
const WRITES = ["POST", "PUT", "PATCH", "DELETE"];

/** Every route a body can be sent to, with its parameters filled in */
const writeRoutes = [
  ...new Set(
    app.routes
      .flatMap((route) =>
        route.method === "ALL" ? WRITES.map((method) => ({ ...route, method })) : [route],
      )
      .filter((route) => WRITES.includes(route.method))
      .map((route) => `${route.method} ${route.path.replace(/:\w+/g, "x").replace("*", "x")}`),
  ),
].sort();

const send = (route: string, body: string, token = w.o.token) => {
  const [method = "POST", path = "/"] = route.split(" ");
  return app.request(
    path,
    {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body,
    },
    { address: "192.0.2.1" },
  );
};

describe("the body limit (#181)", () => {
  it("covers the routes of every part of the server", () => {
    for (const route of [
      "POST /auth/login-key/challenge",
      "POST /auth/setup",
      "POST /auth/x",
      "POST /api/vaults",
      "PUT /api/vaults/x/records",
      "POST /api/audit",
      "PUT /api/oidc/enrolment",
    ])
      expect(writeRoutes).toContain(route);
    expect(writeRoutes.length).toBeGreaterThan(40);
  });

  it.each(writeRoutes)("attack: %s refuses a body over 2 MiB with 413", async (route) => {
    const response = await send(route, tooLarge);
    expect([response.status, await response.json()]).toEqual([413, { error: "too-large" }]);
  });

  it.each(writeRoutes)(
    "%s refuses it without a session too, before anything is read",
    async (route) => {
      expect((await send(route, tooLarge, "nobody")).status).toBe(413);
    },
  );

  it("takes a body of exactly the limit and answers it as usual", async () => {
    const response = await send("POST /api/vaults", "x".repeat(MAX_BODY_BYTES));
    expect(response.status).toBe(400);
  });
});

describe("the body limit on the wire", () => {
  const server = Bun.serve({
    port: 0,
    fetch: (request) => app.fetch(request, { address: "192.0.2.1" }),
  });
  afterAll(() => server.stop(true));
  const url = `http://localhost:${server.port}/auth/login-key/challenge`;

  it("attack: 60 MiB sent without signing in to /auth/login-key/challenge are refused", async () => {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: new Uint8Array(60 * 1024 * 1024),
    });
    expect(response.status).toBe(413);
  });

  it("attack: a body streamed without a Content-Length is cut off at the limit", async () => {
    const chunk = new Uint8Array(256 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (sent++ < 240) controller.enqueue(chunk);
        else controller.close();
      },
    });
    const response = await fetch(url, { method: "POST", body });
    expect(response.status).toBe(413);
  });
});
