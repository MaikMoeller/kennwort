import { describe, expect, it } from "vitest";
import { encodeBytes } from "./bytes.ts";
import { edit, emptyDevice, pull, sync } from "./device.ts";
import { type Connection, httpServer, type LiveEvent, watchVault } from "./http.ts";
import { memoryServer } from "./memory-server.ts";
import { EntryRecord, recordToWire, sealRecord } from "./record.ts";
import { anna, bank, contextFor, id, jonas } from "./test/fixtures.ts";

const vaultId = contextFor(jonas).ring.vaultId;
const base = "https://kennwort.weber-haustechnik.test";
const recordsUrl = `${base}/api/vaults/${encodeBytes(vaultId)}/records`;
type Seen = { url: string; init: RequestInit | undefined };

/** A fetch that answers like apps/server, backed by the memory stand-in */
const fakeServer = () => {
  const memory = memoryServer();
  const seen: Seen[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    seen.push({ url, init });
    if (url !== recordsUrl) return new Response("{}", { status: 404 });
    if (init?.method !== "PUT") return Response.json(memory.pull().map(recordToWire));
    const result = memory.push(EntryRecord.parse(JSON.parse(String(init.body))));
    return result.ok
      ? Response.json({ stored: true })
      : Response.json(
          { current: result.current ? recordToWire(result.current) : null },
          { status: 409 },
        );
  }) as typeof globalThis.fetch;
  return { memory, seen, connection: { fetch, baseUrl: base, token: "t-jonas" } };
};

const answering = (response: () => Response): Connection => ({
  fetch: (async () => response()) as unknown as typeof fetch,
  baseUrl: base,
  token: "t",
});

const record = () =>
  sealRecord(contextFor(jonas).author, contextFor(jonas).ring, id(0xe1), 1, bank, new Uint8Array());

describe("httpServer", () => {
  it("lets two devices sync through it", async () => {
    const { connection, seen } = fakeServer();
    const server = httpServer(connection, vaultId);
    await sync(edit(emptyDevice(), id(0xe1), bank), server, contextFor(jonas));
    const laptop = await pull(
      emptyDevice(),
      httpServer({ ...connection, token: "t-anna" }, vaultId),
      contextFor(anna),
    );
    expect(laptop.refused).toEqual([]);
    expect([...laptop.device.known.values()].map((known) => known.content)).toEqual([bank]);
    expect(
      seen.map((s) => [
        s.init?.method ?? "GET",
        (s.init?.headers as Record<string, string> | undefined)?.authorization,
      ]),
    ).toEqual([
      ["GET", "Bearer t-jonas"],
      ["PUT", "Bearer t-jonas"],
      ["GET", "Bearer t-anna"],
    ]);
    expect((seen[1]?.init?.headers as Record<string, string> | undefined)?.["content-type"]).toBe(
      "application/json",
    );
  });

  it("answers a conflict with the current record, and without one where the server sent none", async () => {
    const { connection, memory } = fakeServer();
    memory.push(record());
    const conflict = await httpServer(connection, vaultId).push(record());
    expect(conflict).toEqual({ ok: false, current: memory.pull()[0] });
    for (const body of ['{"current":null}', '{"current":{"version":1}}', "not json"])
      expect(
        await httpServer(
          answering(() => new Response(body, { status: 409 })),
          vaultId,
        ).push(record()),
      ).toEqual({
        ok: false,
        current: undefined,
      });
  });

  // P-29: which files to upload does not hang on a version of the server's that does not parse
  it("names the files the server misses, whatever it says of the current record", async () => {
    const refused = { error: "attachments", missing: [encodeBytes(id(1))] };
    for (const current of [undefined, null, { version: 1 }])
      expect(
        await httpServer(
          answering(() => Response.json({ ...refused, current }, { status: 409 })),
          vaultId,
        ).push(record(), [id(1)]),
      ).toEqual({ ok: false, missing: [id(1)] });
  });

  it("leaves out records that do not parse and reads anything but a list as none", async () => {
    const good = recordToWire(record());
    const list = [good, { ...good, version: 0 }, "junk"];
    expect(
      await httpServer(
        answering(() => Response.json(list)),
        vaultId,
      ).pull(),
    ).toEqual([record()].map(() => EntryRecord.parse(good)));
    expect(
      await httpServer(
        answering(() => Response.json({ records: list })),
        vaultId,
      ).pull(),
    ).toEqual([]);
    expect(
      await httpServer(
        answering(() => new Response("[")),
        vaultId,
      ).pull(),
    ).toEqual([]);
  });

  it("rejects on any other status, so the device keeps its state", async () => {
    const failing = httpServer(
      answering(() => new Response("", { status: 503 })),
      vaultId,
    );
    await expect(failing.pull()).rejects.toEqual(new Error("pull: 503"));
    await expect(failing.push(record())).rejects.toEqual(new Error("push: 503"));
  });

  // #181: the server's limits are answers of their own, so the app can say why nothing was saved
  it("reads a record the server finds too large, and its limits, as refusals", async () => {
    const pushed = (status: number, body: unknown) =>
      httpServer(
        answering(() => Response.json(body, { status })),
        vaultId,
      ).push(record());
    expect(await pushed(413, { error: "too-large" })).toEqual({ ok: false, refused: "too-large" });
    // A proxy in front answers 413 in its own words
    expect(
      await httpServer(
        answering(() => new Response("<html>", { status: 413 })),
        vaultId,
      ).push(record()),
    ).toEqual({ ok: false, refused: "too-large" });
    expect(await pushed(403, { error: "limit", limit: "versions" })).toEqual({
      ok: false,
      refused: "versions",
    });
    expect(await pushed(403, { error: "limit", limit: "storage" })).toEqual({
      ok: false,
      refused: "storage",
    });
  });

  it("rejects on a 403 that names no limit it knows", async () => {
    const pushed = (body: BodyInit) =>
      httpServer(
        answering(() => new Response(body, { status: 403 })),
        vaultId,
      ).push(record());
    await expect(pushed(JSON.stringify({ error: "forbidden" }))).rejects.toEqual(
      new Error("push: 403"),
    );
    await expect(pushed(JSON.stringify({ error: "limit", limit: "vaults" }))).rejects.toEqual(
      new Error("push: 403"),
    );
    await expect(pushed(JSON.stringify({ error: "other", limit: "storage" }))).rejects.toEqual(
      new Error("push: 403"),
    );
    await expect(pushed("{")).rejects.toEqual(new Error("push: 403"));
    // Only a 403 names a limit: the same body under another status is no refusal
    await expect(
      httpServer(
        answering(() => Response.json({ error: "limit", limit: "storage" }, { status: 500 })),
        vaultId,
      ).push(record()),
    ).rejects.toEqual(new Error("push: 500"));
  });

  it("sends a record of 1 MiB without failing on its size", async () => {
    const { connection, memory } = fakeServer();
    const big = { ...record(), content: new Uint8Array(1024 * 1024).fill(7) };
    expect(await httpServer(connection, vaultId).push(big)).toEqual({ ok: true });
    expect(memory.pull()).toEqual([big]);
  });
});

const stream = (chunks: string[], fail?: Error) =>
  new ReadableStream<Uint8Array>({
    start: (controller) => {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      if (fail) controller.error(fail);
      else controller.close();
    },
  });

const watching = async (
  body: ReadableStream<Uint8Array> | null,
  status = 200,
  signal?: AbortSignal,
) => {
  const events: LiveEvent[] = [];
  let request: Seen | undefined;
  const connection: Connection = {
    fetch: (async (url: string, init?: RequestInit) => {
      request = { url, init };
      return new Response(body, { status });
    }) as unknown as typeof fetch,
    baseUrl: base,
    token: "t-anna",
  };
  await watchVault(connection, vaultId, (event) => events.push(event), signal);
  return { events, request };
};

describe("watchVault", () => {
  it("reports ready and each change, across chunk borders; ignores pings and what does not parse", async () => {
    const entryId = encodeBytes(id(0xe1));
    const { events, request } = await watching(
      stream([
        "event: ready\ndata:\n\n: comment\n\nevent: ping\ndata:\n\nevent: rec",
        `ord\ndata: {"entryId":"${entryId}","version":2}\n\n`,
        'event: record\ndata: {"entryId":"short","version":2}\n\nevent: record\ndata: {oops\n\n',
        "event: record\ndata:\n\ndata: plain message\n\n",
        `event: other\ndata: {"entryId":"${entryId}","version":3}\n\n`,
      ]),
    );
    expect(events).toEqual([{ type: "ready" }, { type: "change", entryId: id(0xe1), version: 2 }]);
    expect(request?.url).toBe(`${base}/api/vaults/${encodeBytes(vaultId)}/events`);
    expect(request?.init?.headers).toEqual({
      authorization: "Bearer t-anna",
      accept: "text/event-stream",
    });
    expect(request?.init?.signal).toBeNull();
  });

  it("rejects a refused stream or one without a body", async () => {
    await expect(watching(stream([]), 404)).rejects.toEqual(new Error("watch: 404"));
    await expect(watching(null)).rejects.toEqual(new Error("watch: 200"));
  });

  it("ends quietly when the caller aborts, and rejects when the connection breaks", async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = await watching(
      stream(["event: ready\ndata:\n\n"], new Error("reset")),
      200,
      controller.signal,
    );
    expect(aborted.request?.init?.signal).toBe(controller.signal);
    await expect(watching(stream([], new Error("reset")))).rejects.toThrow("reset");
  });
});

describe("httpServer versions (P-09, re-save after a demotion)", () => {
  const entryId = id(0xe1);
  const versionsUrl = `${base}/api/vaults/${encodeBytes(vaultId)}/entries/${encodeBytes(entryId)}/versions`;

  it("asks for every version of one entry with the session's token and parses them", async () => {
    const seen: Seen[] = [];
    const one = record();
    const connection: Connection = {
      fetch: (async (url: string, init?: RequestInit) => {
        seen.push({ url, init });
        return Response.json([recordToWire(one), { broken: true }]);
      }) as typeof fetch,
      baseUrl: base,
      token: "t-jonas",
    };
    const versions = (await httpServer(connection, vaultId).versions?.(entryId)) ?? [];
    expect(versions).toEqual([one]);
    expect(
      seen.map((s) => [
        s.url,
        (s.init?.headers as Record<string, string> | undefined)?.authorization,
      ]),
    ).toEqual([[versionsUrl, "Bearer t-jonas"]]);
  });

  it("gives each version with the server's time; a time that is none leaves it out, not the version (#194)", async () => {
    const one = record();
    const connection = answering(() =>
      Response.json([
        { ...recordToWire(one), storedAt: 1_800_000_000_123 },
        { ...recordToWire(one), version: 2 },
        { ...recordToWire(one), version: 3, storedAt: "gestern" },
        { ...recordToWire(one), version: 4, storedAt: -5 },
        { ...recordToWire(one), version: 5, storedAt: 8_640_000_000_000_001 },
        { ...recordToWire(one), version: 6, storedAt: 8_640_000_000_000_000 },
        { ...recordToWire(one), version: 7, storedAt: 1.5 },
        { broken: true, storedAt: 7 },
      ]),
    );
    const history = (await httpServer(connection, vaultId).history?.(entryId)) ?? [];
    expect(history.map((h) => [h.record.version, h.storedAt])).toEqual([
      [1, 1_800_000_000_123],
      [2, undefined],
      [3, undefined],
      [4, undefined],
      // A time no Date can show would break the list that draws it
      [5, undefined],
      // The latest time a Date can show is still a time; a fraction of a millisecond is none
      [6, 8_640_000_000_000_000],
      [7, undefined],
    ]);
  });

  it("asks the same route for the history, and rejects or reads nothing as versions do", async () => {
    const seen: string[] = [];
    const connection: Connection = {
      fetch: (async (url: string) => {
        seen.push(url);
        return new Response("{", { status: 200 });
      }) as typeof fetch,
      baseUrl: base,
      token: "t",
    };
    expect(await httpServer(connection, vaultId).history?.(entryId)).toEqual([]);
    expect(seen).toEqual([versionsUrl]);
    const failing = httpServer(
      answering(() => new Response("", { status: 403 })),
      vaultId,
    );
    await expect(failing.history?.(entryId)).rejects.toThrow("versions: 403");
  });

  it("rejects on an unexpected status and reads broken JSON as no versions", async () => {
    const failing = httpServer(
      answering(() => new Response("", { status: 404 })),
      vaultId,
    );
    await expect(failing.versions?.(entryId)).rejects.toThrow("versions: 404");
    const broken = httpServer(
      answering(() => new Response("{", { status: 200 })),
      vaultId,
    );
    expect(await broken.versions?.(entryId)).toEqual([]);
  });
});
