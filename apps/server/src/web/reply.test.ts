import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DevicesWire, encodeBytes, PairingKeyWire, StaleWire } from "@kennwort/core";
import { type Context, Hono } from "hono";
import { refuse, reply, storedJson } from "./reply.ts";

const answered = async (handler: (c: Context) => Response) =>
  new Hono().get("/", handler).request("/");
const device = { id: "s", name: null, signedInAt: 1, lastSeenAt: 2, current: true };

// Issue #169: the server's answers are held to the schemas its clients read them with. The
// directives below are the test: `tsc` fails on one that has no error to expect.
describe("reply", () => {
  it("does not compile a body that leaves the schema", async () => {
    const wrong = [
      // @ts-expect-error a field is missing
      (c: Context) => reply(c, StaleWire, { error: "stale" }),
      // @ts-expect-error a field has another type
      (c: Context) => reply(c, StaleWire, { error: "stale", stateCounter: "3" }),
      // @ts-expect-error a field has a value the schema does not know
      (c: Context) => reply(c, StaleWire, { error: "old", stateCounter: 3 }),
      // @ts-expect-error a field the schema does not have, written out here
      (c: Context) => reply(c, StaleWire, { error: "stale", stateCounter: 3, more: 1 }),
      // @ts-expect-error bytes go out as text
      (c: Context) => reply(c, PairingKeyWire, { publicKey: new Uint8Array(1216) }),
      // @ts-expect-error a device without `current`, deep in the list
      (c: Context) => reply(c, DevicesWire, { devices: [{ ...device, current: undefined }] }),
    ];
    // The types are all it checks: at run time a body goes out as the route built it
    expect(await Promise.all(wrong.map(async (w) => (await answered(w)).status))).toEqual(
      wrong.map(() => 200),
    );
  });

  it("sends what c.json sends: body, status and headers", async () => {
    const body = { devices: [device] };
    const pairs = [
      [(c: Context) => reply(c, DevicesWire, body), (c: Context) => c.json(body)],
      [(c: Context) => reply(c, DevicesWire, body, 201), (c: Context) => c.json(body, 201)],
      [
        (c: Context) => reply(c, DevicesWire, body, 200, { "cache-control": "no-store" }),
        (c: Context) => c.json(body, 200, { "cache-control": "no-store" }),
      ],
      [(c: Context) => refuse(c, "x", 404), (c: Context) => c.json({ error: "x" }, 404)],
    ] as const;
    for (const [typed, plain] of pairs) {
      const [mine, honos] = await Promise.all([answered(typed), answered(plain)]);
      expect(mine.status).toBe(honos.status);
      expect([...mine.headers]).toEqual([...honos.headers]);
      expect(await mine.text()).toBe(await honos.text());
    }
  });

  it("gives stored JSON back as it is", () => {
    const publicKey = encodeBytes(new Uint8Array(1216));
    expect(storedJson(PairingKeyWire, JSON.stringify({ publicKey }))).toEqual({ publicKey });
  });

  it("is the only way out: no route builds JSON itself", () => {
    const src = join(import.meta.dir, "..");
    const direct = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .filter((file) => /\b(c|Response)\.json\(/.test(readFileSync(join(src, file), "utf8")))
      .map((file) => file.replaceAll("\\", "/"))
      // The identity provider the tests play is no part of the server
      .filter((file) => !file.startsWith("testing/"));
    expect(direct).toEqual(["web/reply.ts"]);
  });
});
