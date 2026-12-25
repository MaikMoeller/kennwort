import { openEntryKey } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { idKey } from "../membership/verify-log.ts";
import { edit, emptyDevice, inVersionOrder, pull, rekey, sync } from "./device.ts";
import { memoryServer, type SyncServer } from "./memory-server.ts";
import { type EntryRecord, sealRecord } from "./record.ts";
import { anna, bank, contextFor, id, jonas, max, withField } from "./test/fixtures.ts";

const e1 = id(0xe1);
const e2 = id(0xe2);

describe("edit", () => {
  it("queues a change per entry and keeps the base of the first change", async () => {
    let device = edit(emptyDevice(), e1, bank);
    device = edit(device, e2, withField(bank, "user", "zwei"));
    device = edit(device, e1, withField(bank, "user", "eins"));
    expect(device.queue.map((op) => op.content.fields[0]?.value)).toEqual(["eins", "zwei"]);
    expect(device.queue.map((op) => op.base)).toEqual([undefined, undefined]);
  });

  it("starts a change from the version the device knows", async () => {
    const server = memoryServer();
    const device = (await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas))).device;
    expect(edit(device, e1, bank).queue[0]?.base).toEqual({ version: 1, content: bank });
  });

  it("starts from the version the person saw, and takes a change that waited along (#321)", () => {
    const mark = { account: "anna", at: 5, fields: ["password"] };
    const seen = { version: 1, content: { ...bank, toChange: [mark] } };
    const content = withField(bank, "user", "eins");
    const newer = { entryId: e1, version: 2, content: withField(bank, "password", "neu") };
    const device = { known: new Map([[idKey(e1), newer]]), queue: [] };
    const change = { entryId: e1, base: seen, content: { ...content, toChange: [mark] } };
    expect(edit(device, e1, content, seen).queue).toEqual([change]);
    const waiting = edit(device, e1, withField(newer.content, "url", "https://x.test"));
    const [both, ...more] = edit(waiting, e1, content, seen).queue;
    expect(more).toEqual([]);
    expect(both?.base).toEqual(seen);
    const value = (name: string) => both?.content.fields.find((f) => f.id === name)?.value;
    expect(["user", "password", "url"].map(value)).toEqual([
      "eins",
      "Weber-2026!",
      "https://x.test",
    ]);
    // Both changed by the same person: what the form says was typed last
    const typed = edit(waiting, e1, withField(bank, "url", "https://y.test"), seen).queue[0];
    expect(typed?.content.fields.find((f) => f.id === "url")?.value).toBe("https://y.test");
    expect(typed?.content.history).toMatchObject([{ fieldId: "url", value: "https://x.test" }]);
  });
});

describe("sync", () => {
  it("reports records it refused and keeps the rest", async () => {
    const server = memoryServer();
    server.push(
      sealRecord(
        { id: max.id, edSecretKey: max.ed.secretKey },
        contextFor(max).ring,
        e2,
        1,
        bank,
        new Uint8Array(),
      ),
    );
    const result = await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas));
    expect(result.refused).toEqual([{ entryId: e2, version: 1, error: "not-editor" }]);
    expect(result.device.queue).toEqual([]);
  });

  it("gives up after five refused pushes and keeps the change queued", async () => {
    const server = memoryServer();
    let pushes = 0;
    const stubborn: SyncServer = {
      pull: server.pull,
      push: () => ({ ok: false, current: undefined }),
    };
    const counting: SyncServer = {
      ...stubborn,
      push: (r) => {
        pushes++;
        return stubborn.push(r);
      },
    };
    const result = await sync(edit(emptyDevice(), e1, bank), counting, contextFor(jonas));
    expect(pushes).toBe(5);
    expect(result.device.queue).toHaveLength(1);
    expect(result.device.known.size).toBe(0);
  });

  // #181: a limit of the server is no conflict: asking again changes nothing
  it("leaves a change the server refuses for a limit queued, asks once and sends the rest", async () => {
    const server = memoryServer();
    const pushed: number[] = [];
    const full: SyncServer = {
      pull: server.pull,
      push: (r) => {
        pushed.push(r.entryId[15] ?? 0);
        return r.entryId[15] === 0xe1 ? { ok: false, refused: "versions" } : server.push(r);
      },
    };
    const device = edit(edit(emptyDevice(), e1, bank), e2, withField(bank, "user", "zwei"));
    const result = await sync(device, full, contextFor(jonas));
    expect(pushed).toEqual([0xe1, 0xe2]);
    expect(result.device.queue.map((op) => op.entryId)).toEqual([e1]);
    expect([...result.device.known.keys()]).toHaveLength(1);
    expect(result.limit).toBe("versions");
    expect(result.refused).toEqual([]);
  });

  it("names the first limit when several changes are refused, and none when all were taken", async () => {
    const server = memoryServer();
    const refusals = ["storage", "too-large"] as const;
    let calls = 0;
    const full: SyncServer = {
      pull: server.pull,
      push: () => ({ ok: false, refused: refusals[calls++] ?? "versions" }),
    };
    const device = edit(edit(emptyDevice(), e1, bank), e2, bank);
    const result = await sync(device, full, contextFor(jonas));
    expect(result.limit).toBe("storage");
    expect(result.device.queue).toHaveLength(2);
    // A change taken before the refused one does not hide the limit
    const later: SyncServer = {
      pull: server.pull,
      push: (r) => (r.entryId[15] === 0xe2 ? { ok: false, refused: "too-large" } : server.push(r)),
    };
    const mixed = await sync(
      edit(edit(emptyDevice(), e1, bank), e2, bank),
      later,
      contextFor(jonas),
    );
    expect([mixed.limit, mixed.device.queue.length]).toEqual(["too-large", 1]);
    const taken = await sync(edit(emptyDevice(), id(0xe3), bank), server, contextFor(jonas));
    expect("limit" in taken).toBe(false);
  });

  it("does not report the versions it already has as refused", async () => {
    const server = memoryServer();
    const device = (await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas))).device;
    expect((await pull(device, server, contextFor(jonas))).refused).toEqual([]);
  });

  it("pushes a new entry that someone else created first with the same ID as the next version", async () => {
    const server = memoryServer();
    await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas));
    const mine = withField(bank, "user", "mine");
    const result = await sync(edit(emptyDevice(), e1, mine), server, contextFor(jonas));
    expect(server.pull()[0]?.version).toBe(2);
    expect(result.device.known.get("e1".repeat(16))?.content).toEqual(mine);
  });
});

describe("a change without conflict", () => {
  it("is pushed as written, not merged (tags keep their order)", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    let device = (await sync(edit(emptyDevice(), e1, bank), server, ctx)).device;
    const unsorted = { ...bank, tags: ["Zahlung", "Bank"] };
    device = (await sync(edit(device, e1, unsorted), server, ctx)).device;
    expect(device.known.get("e1".repeat(16))?.content.tags).toEqual(["Zahlung", "Bank"]);
  });
});

describe("memoryServer", () => {
  it("takes only the next version and answers a conflict with the current record", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    const v1 = sealRecord(ctx.author, ctx.ring, e1, 1, bank, ctx.lastSeen);
    expect(server.push(sealRecord(ctx.author, ctx.ring, e1, 2, bank, ctx.lastSeen))).toEqual({
      ok: false,
      current: undefined,
    });
    expect(server.push(v1)).toEqual({ ok: true });
    expect(server.push(v1)).toEqual({ ok: false, current: v1 });
    expect(server.pull()).toEqual([v1]);
  });
});

describe("the entry key (P-09, P-10)", () => {
  const keyOf = (record: EntryRecord | undefined) => {
    const ring = contextFor(jonas).ring;
    const opened = record && openEntryKey(ring.vaultKey, record.entryKey, { ...ring, entryId: e1 });
    return opened?.ok ? opened.value : undefined;
  };

  it("stays the same over an entry's versions, on the device that wrote and one that pulled", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    let device = (await sync(edit(emptyDevice(), e1, bank), server, ctx)).device;
    const first = keyOf(server.pull()[0]);
    expect(device.known.get("e1".repeat(16))?.key).toEqual({ entryKey: first, epoch: 0 });
    device = (await sync(edit(device, e1, withField(bank, "user", "neu")), server, ctx)).device;
    expect([server.pull()[0]?.version, keyOf(server.pull()[0])]).toEqual([2, first]);
    const laptop = (await pull(emptyDevice(), server, contextFor(jonas))).device;
    expect(laptop.known.get("e1".repeat(16))?.key).toEqual({ entryKey: first, epoch: 0 });
  });

  it("is new for a change in a new epoch (P-11)", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    const device = (await sync(edit(emptyDevice(), e1, bank), server, ctx)).device;
    const old = device.known.get("e1".repeat(16))?.key;
    // The log moved to epoch 1; the old key still reads version 1
    const next = {
      ...ctx,
      ring: { ...ctx.ring, epoch: 1 },
      older: [ctx.ring],
      log: { ...ctx.log, epoch: 1 },
    };
    const synced = await sync(edit(device, e1, withField(bank, "user", "neu")), server, next);
    const key = synced.device.known.get("e1".repeat(16))?.key;
    expect(key?.epoch).toBe(1);
    expect(key?.entryKey).not.toEqual(old?.entryKey);
    expect(server.pull()[0]?.epoch).toBe(1);
  });
});

describe("the epoch of an entry (P-11)", () => {
  it("is not kept for a version the device holds without its entry key", async () => {
    const server = memoryServer();
    await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas));
    const v2 = sealRecord(
      { id: anna.id, edSecretKey: anna.ed.secretKey },
      contextFor(anna).ring,
      e1,
      2,
      withField(bank, "user", "anna"),
      new Uint8Array(),
    );
    const keyless = {
      known: new Map([["e1".repeat(16), { entryId: e1, version: 1, content: bank }]]),
      queue: [],
    };
    const pulled = await pull(keyless, { pull: () => [v2], push: server.push }, contextFor(jonas));
    expect(pulled.refused).toEqual([]);
    expect(pulled.device.known.get("e1".repeat(16))?.version).toBe(2);
  });
});

describe("the order a pull weighs records in (P-11)", () => {
  it("puts the versions of each entry in the order they were written and keeps the entries' order", () => {
    const at = (entry: number, version: number) => ({ entryId: id(entry), version });
    const order = inVersionOrder([at(0xe2, 2), at(0xe1, 1), at(0xe2, 1)]);
    expect(order).toEqual([at(0xe2, 1), at(0xe2, 2), at(0xe1, 1)]);
  });
});

describe("rekey (revoking a share, P-10)", () => {
  const k1 = "e1".repeat(16);

  it("writes the same content as the next version under a new entry key, kept for later versions", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    const device = (await sync(edit(emptyDevice(), e1, bank), server, ctx)).device;
    const old = device.known.get(k1)?.key;
    const renewed = (await sync(rekey(device, e1), server, ctx)).device;
    const key = renewed.known.get(k1)?.key;
    expect(renewed.known.get(k1)?.version).toBe(2);
    expect(renewed.known.get(k1)?.content).toEqual(bank);
    expect(key?.entryKey).not.toEqual(old?.entryKey);
    expect(server.pull()[0]?.version).toBe(2);
    const later = await sync(edit(renewed, e1, withField(bank, "user", "neu")), server, ctx);
    expect(later.device.known.get(k1)?.key).toEqual(key);
  });

  it("takes a new key even when someone else wrote a version under the old one meanwhile", async () => {
    const server = memoryServer();
    const ctx = contextFor(jonas);
    const device = (await sync(edit(emptyDevice(), e1, bank), server, ctx)).device;
    const old = device.known.get(k1)?.key;
    const laptop = (await pull(emptyDevice(), server, contextFor(anna))).device;
    const changed = withField(bank, "user", "anna");
    await sync(edit(laptop, e1, changed), server, contextFor(anna));
    const renewed = (await sync(rekey(device, e1), server, ctx)).device;
    expect(renewed.known.get(k1)?.version).toBe(3);
    expect(renewed.known.get(k1)?.content).toEqual(changed);
    expect(renewed.known.get(k1)?.key?.entryKey).not.toEqual(old?.entryKey);
  });

  it("keeps a change still queued for the entry and marks only that entry", async () => {
    const changed = withField(bank, "user", "eins");
    const device = edit(edit(emptyDevice(), e1, changed), e2, bank);
    const renewed = rekey(device, e1);
    expect(renewed.queue).toEqual([
      { entryId: e1, base: undefined, content: changed, rekey: true },
      { entryId: e2, base: undefined, content: bank },
    ]);
  });

  it("queues the known content with the known version as its base", async () => {
    const server = memoryServer();
    const device = (await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas))).device;
    expect(rekey(device, e1).queue).toEqual([
      { entryId: e1, base: { version: 1, content: bank }, content: bank, rekey: true },
    ]);
  });

  it("leaves a device that does not know the entry as it is", () => {
    const device = edit(emptyDevice(), e2, bank);
    expect(rekey(device, e1)).toBe(device);
  });
});
