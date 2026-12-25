import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { appHeaders } from "@kennwort/core/headers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.ts";
import { migrate, openDatabase } from "../db/database.ts";
import { createLog } from "../log.ts";
import { createSender, isKnown, takesGzip } from "./compressed.ts";

// Issue #339: the start script went out as it is on disk, three times the size it needs
const SCRIPT = 'console.log("Kennwort");\n'.repeat(400);
const SCRIPT_PATH = "/assets/index-abc123.js";
const GZIP = { "accept-encoding": "gzip, deflate, br" };

const webBuild = () => {
  const root = mkdtempSync(join(tmpdir(), "kennwort-web-"));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), `<!doctype html>${"<p>Kennwort</p>".repeat(40)}`);
  writeFileSync(join(root, "assets/index-abc123.js"), SCRIPT);
  writeFileSync(join(root, "assets/geist.woff2"), "font".repeat(400));
  writeFileSync(join(root, "tiny.js"), "1");
  return root;
};
const root = webBuild();

const db = openDatabase(":memory:");
migrate(db);
const app = createApp({
  db,
  log: createLog("error", () => undefined),
  authenticate: async () => undefined,
  webRoot: root,
});
const get = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  app.request(path, { method, headers });
const etagOf = async (headers: Record<string, string> = {}) =>
  (await get(SCRIPT_PATH, headers)).headers.get("etag") ?? "";

describe("the web app's files, compressed", () => {
  it("sends text as gzip to whoever takes it, with its type, caching and policy unchanged", async () => {
    const response = await get(SCRIPT_PATH, GZIP);
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(response.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    for (const [name, value] of Object.entries(appHeaders({ secure: false })))
      expect([name, response.headers.get(name)]).toEqual([name, value]);
    const sent = new Uint8Array(await response.arrayBuffer());
    expect(sent.length).toBeLessThan(SCRIPT.length / 3);
    expect(gunzipSync(sent).toString()).toBe(SCRIPT);
  });

  it("sends the app's pages compressed too", async () => {
    const response = await get("/entries/abc", GZIP);
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("content-type")).toBe("text/html; charset=utf-8");
  });

  it("sends the plain file to everyone else, and says that the answer depends on it", async () => {
    const response = await get(SCRIPT_PATH);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(await response.text()).toBe(SCRIPT);
  });

  it.each(["/assets/geist.woff2", "/tiny.js"])("leaves %s as it is", async (path) => {
    const response = await get(path, GZIP);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("vary")).toBeNull();
    expect(response.headers.get("etag")).toMatch(/^"[\w-]{43}"$/);
  });

  // The length of a compressed answer can give away a secret in it (BREACH)
  it.each(["/api/vaults", "/api/nothing", "/auth/nothing", "/health"])(
    "never compresses the server's own %s",
    async (path) => {
      const response = await get(path, GZIP);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(response.headers.get("content-encoding")).toBeNull();
      expect(response.headers.get("etag")).toBeNull();
    },
  );
});

describe("a file asked for again", () => {
  it.each([
    ["gzip", GZIP],
    ["plain", {}],
  ])("is an empty 304 (%s)", async (_name, headers) => {
    const etag = await etagOf(headers);
    const response = await get(SCRIPT_PATH, { ...headers, "if-none-match": etag });
    expect(response.status).toBe(304);
    expect(await response.text()).toBe("");
    expect(response.headers.get("etag")).toBe(etag);
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    // A browser takes a 304's headers over into what it kept: never the sandbox of the JSON answers
    for (const [name, value] of Object.entries(appHeaders({ secure: false })))
      expect([name, response.headers.get(name)]).toEqual([name, value]);
  });

  it("has another ETag compressed than plain, so neither counts for the other", async () => {
    const plain = await etagOf();
    expect(await etagOf(GZIP)).not.toBe(plain);
    expect((await get(SCRIPT_PATH, { ...GZIP, "if-none-match": plain })).status).toBe(200);
  });
});

describe("over a real connection", () => {
  const server = { url: "", stop: () => {} };
  beforeAll(() => {
    const bun = Bun.serve({ port: 0, fetch: (request) => app.fetch(request) });
    server.url = bun.url.origin;
    server.stop = () => void bun.stop(true);
  });
  afterAll(() => server.stop());
  const fetched = (headers: Record<string, string>, method = "GET") =>
    fetch(`${server.url}${SCRIPT_PATH}`, { method, headers, decompress: false } as RequestInit);

  it.each([
    ["gzip", GZIP],
    ["plain", { "accept-encoding": "identity" }],
  ])("answers HEAD with the headers of GET (%s)", async (_name, headers) => {
    const [head, full] = [await fetched(headers, "HEAD"), await fetched(headers)];
    const body = await full.arrayBuffer();
    expect(await head.text()).toBe("");
    expect(head.headers.get("content-length")).toBe(String(body.byteLength));
    for (const name of ["content-encoding", "etag", "vary", "content-type"])
      expect(head.headers.get(name)).toBe(full.headers.get(name));
  });

  it("cuts a part out of the plain file, never out of the compressed one", async () => {
    const response = await fetched({ ...GZIP, range: "bytes=8-10" });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-range")).toBe(`bytes 8-10/${SCRIPT.length}`);
    expect(response.headers.get("etag")).toBe(await etagOf());
    expect(await response.text()).toBe("log");
  });

  it("sends a part only while If-Range names the file as it is, else the whole file", async () => {
    const range = { range: "bytes=8-10" };
    const same = await fetched({ ...range, "if-range": await etagOf() });
    expect([same.status, await same.text()]).toEqual([206, "log"]);
    const other = await fetched({ ...range, "if-range": '"an older build"' });
    expect([other.status, await other.text()]).toEqual([200, SCRIPT]);
  });
});

describe("createSender", () => {
  it("compresses a file once, also for requests at the same time, until it is another file", async () => {
    const send = createSender();
    const file = join(webBuild(), "assets/index-abc123.js");
    const [one, two] = await Promise.all([send(file, "gzip"), send(file, "gzip")]);
    expect(one.packed).toBeInstanceOf(Uint8Array);
    expect(two.packed).toBe(one.packed);
    expect((await send(file, "gzip")).packed).toBe(one.packed);
    writeFileSync(file, `${SCRIPT}// new`);
    const changed = await send(file, "gzip");
    expect(changed.etag).not.toBe(one.etag);
    expect(gunzipSync(changed.packed ?? "").toString()).toBe(`${SCRIPT}// new`);
  });
});

it.each([
  ["gzip", true],
  ["br;q=1.0, GZIP;q=0.5", true],
  ["*", true],
  ["*;q=0.1, br", true],
  ["gzip;q=0, *", false],
  ["gzip; q=0.0", false],
  ["*;q=0", false],
  ["br, deflate", false],
  ["identity", false],
  ["", false],
  [undefined, false],
])("Accept-Encoding %j takes gzip: %s", (header, expected) => {
  expect(takesGzip(header)).toBe(expected);
});

it.each([
  ['"a"', true],
  ['W/"a"', true],
  ['"b", W/"a"', true],
  ["*", true],
  ['"b"', false],
  ['"a-gzip"', false],
  [undefined, false],
])('If-None-Match %j knows "a": %s', (header, expected) => {
  expect(isKnown(header, '"a"')).toBe(expected);
});
