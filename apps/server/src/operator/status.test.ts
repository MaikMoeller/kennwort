import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { migrate, openDatabase } from "../db/database.ts";
import { migrations } from "../db/migrations.gen.ts";
import { createLog } from "../log.ts";
import { recordBackup } from "../operations/last-backup.ts";
import { sameToken } from "./status.ts";

const TOKEN = "operator-token-of-weber-haustechnik-2026";

const setup = (token: string | undefined = TOKEN) => {
  const database = join(mkdtempSync(join(tmpdir(), "kennwort-operator-")), "kennwort.db");
  const db = openDatabase(database);
  migrate(db);
  db.$client.exec(
    "INSERT INTO companies (id, created_at) VALUES ('weber', 1), ('schmidt', 2);" +
      "INSERT INTO accounts (id, company_id, role, created_at) VALUES ('jonas', 'weber', 'owner', 1)",
  );
  const lines: string[] = [];
  const app = createApp({
    db,
    log: createLog("debug", (line) => lines.push(line)),
    authenticate: async () => undefined,
    now: () => Date.parse("2026-12-11T10:00:00Z"),
    operator: token
      ? { token, database, version: "1.2.3", startedAt: Date.parse("2026-12-11T08:00:00Z") }
      : undefined,
  });
  const ask = (headers: Record<string, string> = {}, env: { address?: string } = {}) =>
    app.request("/operator/status", { headers }, env);
  return { app, ask, database, db, lines };
};
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe("GET /operator/status", () => {
  it("tells the operator version, schema, space, last backup and companies, and nothing else", async () => {
    const { ask, database } = setup();
    expect(recordBackup(database, Date.parse("2026-12-10T03:00:00Z"))).toBe(true);
    const response = await ask(bearer(TOKEN));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const status = (await response.json()) as Record<string, unknown>;
    expect(status).toEqual({
      version: "1.2.3",
      startedAt: "2026-12-11T08:00:00.000Z",
      schema: { applied: migrations.length, known: migrations.length },
      database: { bytes: expect.any(Number), freeBytes: expect.any(Number) },
      lastBackupAt: "2026-12-10T03:00:00.000Z",
      companies: 2,
      attachments: { bytes: 0 },
    });
    const { bytes, freeBytes } = status.database as { bytes: number; freeBytes: number };
    expect(bytes).toBeGreaterThan(0);
    expect(freeBytes).toBeGreaterThan(0);
  });

  it("sums up the attached files of all companies (#195)", async () => {
    const { ask, db } = setup();
    db.$client.exec(
      `INSERT INTO vaults (id, company_id, created_at) VALUES ('buero', 'weber', 1), ('lager', 'schmidt', 1);
       INSERT INTO attachments (id, vault_id, entry_id, length, created_by, created_at) VALUES
         ('a', 'buero', 'e', 4096, 'jonas', 1), ('b', 'lager', 'e', 1048576, 'sandra', 1)`,
    );
    expect(await (await ask(bearer(TOKEN))).json()).toMatchObject({
      attachments: { bytes: 4096 + 1048576 },
    });
  });

  it("says so when no backup was ever made", async () => {
    const { ask } = setup();
    expect(await (await ask(bearer(TOKEN))).json()).toMatchObject({ lastBackupAt: null });
  });

  it("is not there without a token, whatever the request claims about where it comes from", async () => {
    const { ask } = setup();
    const claims: Record<string, string>[] = [
      {},
      { host: "localhost" },
      { host: "127.0.0.1:8100" },
      { "x-forwarded-for": "127.0.0.1" },
      { "x-forwarded-host": "localhost", "x-forwarded-proto": "https" },
      { forwarded: "for=127.0.0.1;host=localhost;proto=https" },
      { "x-real-ip": "::1" },
      { origin: "http://localhost:8100", cookie: "session=anything" },
      { authorization: "" },
      { authorization: "Bearer " },
      { authorization: "Basic b3BlcmF0b3I6" },
      { authorization: `Bearer ${TOKEN}x` },
      { authorization: `Bearer ${TOKEN.slice(0, -1)}` },
      { authorization: `bearer${TOKEN}` },
      { authorization: TOKEN },
      { "x-operator-token": TOKEN },
    ];
    // The socket's peer does not count either: behind Caddy every request comes from a private one
    for (const headers of claims)
      for (const address of ["203.0.113.7", "127.0.0.1", "::1", "172.18.0.3", undefined]) {
        const response = await ask(headers, address ? { address } : {});
        expect(response.status, JSON.stringify({ headers, address })).not.toBe(200);
        expect(await response.text()).not.toContain("version");
      }
    expect((await ask()).status).toBe(401);
    expect((await ask({ "x-forwarded-for": "127.0.0.1" })).status).toBe(404);
  });

  // RFC 9110, 15.5.2: a 401 names in WWW-Authenticate how to sign in
  it("says with its 401 that it asks for a bearer token", async () => {
    const { ask } = setup();
    const response = await ask(bearer("wrong"));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(await response.json()).toEqual({ error: "unauthenticated" });
  });

  it("takes no token in the address, where a log or a proxy would keep it", async () => {
    const { app } = setup();
    const response = await app.request(`/operator/status?token=${TOKEN}&access_token=${TOKEN}`);
    expect(response.status).toBe(401);
  });

  it("answers no request a proxy passed on, even with the token: it is asked on the server itself", async () => {
    const { ask } = setup();
    const passedOn: Record<string, string>[] = [
      { "x-forwarded-for": "203.0.113.7" },
      { "x-forwarded-host": "kennwort.example.de" },
      { "x-forwarded-proto": "https" },
      { forwarded: "for=203.0.113.7" },
      { "x-real-ip": "203.0.113.7" },
      { via: "1.1 caddy" },
    ];
    for (const headers of passedOn) {
      const response = await ask({ ...bearer(TOKEN), ...headers }, { address: "172.18.0.3" });
      expect(response.status, JSON.stringify(headers)).toBe(404);
      expect(await response.json()).toEqual({ error: "not-found" });
    }
  });

  it("does not exist while the operator set no token", async () => {
    const { ask } = setup("");
    for (const headers of [{}, bearer(""), bearer("undefined"), bearer(TOKEN)]) {
      const response = await ask(headers, { address: "127.0.0.1" });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not-found" });
    }
  });

  it("is no page of the web app either: beside the one path /operator answers 404 as JSON", async () => {
    // As in the image, where the server serves the web build and every unknown page is index.html
    const webRoot = mkdtempSync(join(tmpdir(), "kennwort-operator-web-"));
    writeFileSync(join(webRoot, "index.html"), "<!doctype html><title>Kennwort</title>");
    for (const token of [TOKEN, undefined]) {
      const db = openDatabase(":memory:");
      migrate(db);
      const app = createApp({
        db,
        log: () => undefined,
        authenticate: async () => undefined,
        webRoot,
        operator: token
          ? { token, database: ":memory:", version: "1.2.3", startedAt: 1 }
          : undefined,
      });
      const paths = ["/operator", "/operator/", "/operator/status/", "/operator/env"];
      for (const path of token ? paths : [...paths, "/operator/status"]) {
        const response = await app.request(path, { headers: bearer(TOKEN) });
        expect(response.status, `${path} with${token ? "" : "out"} the setting`).toBe(404);
        expect(await response.json()).toEqual({ error: "not-found" });
      }
      expect((await app.request("/entries")).status).toBe(200);
    }
  });

  it("answers HEAD like GET: nothing without the token", async () => {
    const { app } = setup();
    expect((await app.request("/operator/status", { method: "HEAD" })).status).toBe(401);
    const proxied = { method: "HEAD", headers: { ...bearer(TOKEN), via: "1.1 caddy" } };
    expect((await app.request("/operator/status", proxied)).status).toBe(404);
  });

  it("answers GET only and nothing beside the one path", async () => {
    const { app } = setup();
    const init = { headers: bearer(TOKEN) };
    expect((await app.request("/operator/status", { ...init, method: "POST" })).status).toBe(404);
    expect((await app.request("/operator", init)).status).toBe(404);
    expect((await app.request("/operator/status/", init)).status).toBe(404);
    expect((await app.request("/operator/env", init)).status).toBe(404);
  });

  it("gives away no secret and no name: not in the answer, not in the log", async () => {
    const { app, ask, lines } = setup();
    const answers = [
      await (await ask(bearer(TOKEN))).text(),
      await (await ask(bearer("wrong-token-of-the-right-length-000000000"))).text(),
      await (await app.request(`/operator/status?token=${TOKEN}`)).text(),
    ].join("\n");
    for (const text of [answers, lines.join("\n")]) {
      for (const secret of [TOKEN, "wrong-token"]) expect(text).not.toContain(secret);
      // Who is on the server is none of the status' business: counts only
      for (const name of ["weber", "schmidt", "jonas", "kennwort.db"])
        expect(text).not.toContain(name);
    }
    expect(lines.map((line) => JSON.parse(line))).toMatchObject([
      { message: "request", path: "/operator/status", status: 200 },
      { message: "request", path: "/operator/status", status: 401 },
      { message: "request", path: "/operator/status", status: 401 },
    ]);
  });

  it("still answers when the database is gone, with what it knows", async () => {
    const { ask, db } = setup();
    db.$client.close();
    const response = await ask(bearer(TOKEN));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      version: "1.2.3",
      schema: { applied: null, known: migrations.length },
      lastBackupAt: null,
      companies: null,
    });
  });
});

describe("sameToken", () => {
  it("is true for the same text only", () => {
    expect(sameToken(TOKEN, TOKEN)).toBe(true);
    for (const other of ["", "x", TOKEN.slice(1), `${TOKEN} `, TOKEN.toUpperCase(), `${TOKEN}\0`])
      expect(sameToken(other, TOKEN)).toBe(false);
  });

  it("compares digests of one length with timingSafeEqual, never the texts themselves", async () => {
    // The source is the evidence: timing cannot be measured reliably in a test
    const source = await Bun.file(join(import.meta.dirname, "status.ts")).text();
    const body = /export const sameToken[\s\S]*?;\n/.exec(source)?.[0] ?? "";
    expect(body).toContain("timingSafeEqual(digest(given), digest(expected))");
    expect(source).not.toMatch(/token\s*[!=]==?/i);
  });
});
