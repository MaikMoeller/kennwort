// Every version a client syncs names the entry's files beside it (#195, P-29): so the server keeps
// what the entry names, and an entry never points to a file that is not there
import { describe, expect, it } from "vitest";
import { attachFile, attachmentIds, withoutAttachments } from "./attachment.ts";
import { encodeBytes } from "./bytes.ts";
import type { EntryContent, Field } from "./content.ts";
import { edit, emptyDevice, sync } from "./device.ts";
import { httpServer } from "./http.ts";
import { memoryServer, type PushResult, type SyncServer } from "./memory-server.ts";
import { bank, contextFor, id, jonas, vaultId } from "./test/fixtures.ts";
import { purge } from "./trash.ts";

const entryId = id(0xe1);
const file = (name: string) => {
  const sealed = attachFile(
    { name, type: "text/plain", bytes: new TextEncoder().encode(name) },
    { vaultId, entryId },
  );
  if (!sealed.ok) throw new Error(sealed.error);
  return sealed.value;
};
const withFiles = (...fields: Field[]): EntryContent => ({
  ...bank,
  fields: [...bank.fields, ...fields],
});

/** A server that has these files whole, and what each version named */
const serverWith = (...there: Uint8Array[]) => {
  const memory = memoryServer();
  const named: string[][] = [];
  const has = new Set(there.map(encodeBytes));
  const server: SyncServer = {
    ...memory,
    push: (record, attachments) => {
      const ids = (attachments ?? []).map(encodeBytes);
      named.push(attachments ? ids : ["none said"]);
      const missing = (attachments ?? []).filter((one) => !has.has(encodeBytes(one)));
      return missing.length > 0 ? { ok: false, missing } : memory.push(record);
    },
  };
  return { server, named, lose: (one: Uint8Array) => has.delete(encodeBytes(one)) };
};

describe("naming the files of a version (P-29)", () => {
  it("names each file once, and none for an entry without files or a tombstone", async () => {
    const [a, b] = [file("a"), file("b")];
    const { server, named } = serverWith(a.id, b.id);
    // A merge may keep a renamed field twice; the value names the file
    const twice = { ...a.field, id: `${a.field.id}~1800000000`, name: "umbenannt" };
    const ctx = contextFor(jonas);
    const first = await sync(edit(emptyDevice(), entryId, bank), server, ctx);
    const second = await sync(
      edit(first.device, entryId, withFiles(a.field, twice, b.field)),
      server,
      ctx,
    );
    const third = await sync(purge(second.device, entryId), server, ctx);
    expect(third.device.queue).toEqual([]);
    expect(named).toEqual([[], [encodeBytes(a.id), encodeBytes(b.id)], []]);
  });

  it("stores no version that names a new file the server does not have", async () => {
    const [a, b] = [file("a"), file("b")];
    const { server, named } = serverWith(a.id);
    const ctx = contextFor(jonas);
    const first = await sync(edit(emptyDevice(), entryId, withFiles(a.field)), server, ctx);
    const second = await sync(
      edit(first.device, entryId, withFiles(a.field, b.field)),
      server,
      ctx,
    );
    expect(second.limit).toBe("missing-file");
    expect(second.device.queue).toHaveLength(1);
    expect((await server.pull())[0]?.version).toBe(1);
    expect(named).toHaveLength(2);
    const created = await sync(edit(emptyDevice(), id(0xe2), withFiles(b.field)), server, ctx);
    expect(created.limit).toBe("missing-file");
  });

  it("still changes an entry one of whose files got lost before, and claims the others", async () => {
    const [a, b] = [file("a"), file("b")];
    const { server, named, lose } = serverWith(a.id, b.id);
    const ctx = contextFor(jonas);
    const content = withFiles(a.field, b.field);
    const first = await sync(edit(emptyDevice(), entryId, content), server, ctx);
    lose(a.id);
    const change = edit(first.device, entryId, { ...content, title: "Sparkasse neu" });
    const second = await sync(change, server, ctx);
    expect(second.device.queue).toEqual([]);
    expect(named.slice(1)).toEqual([[encodeBytes(a.id), encodeBytes(b.id)], [encodeBytes(b.id)]]);
    // Not even a lost file lets a new one through that is not there
    const more = edit(second.device, entryId, withFiles(a.field, b.field, file("c").field));
    expect((await sync(more, server, ctx)).limit).toBe("missing-file");
  });

  it("gives up on a server that misses files it was not asked for", async () => {
    const a = file("a");
    const memory = memoryServer();
    const answers: PushResult[] = [
      { ok: false, missing: [] },
      { ok: false, missing: [a.id] },
      { ok: false, missing: [a.id] },
    ];
    const ctx = contextFor(jonas);
    const honest = {
      ...memory,
      push: (record: Parameters<typeof memory.push>[0]) => memory.push(record),
    };
    const known = await sync(edit(emptyDevice(), entryId, withFiles(a.field)), honest, ctx);
    const lying: SyncServer = { ...memory, push: () => answers.shift() as PushResult };
    const change = edit(known.device, entryId, { ...withFiles(a.field), title: "neu" });
    expect((await sync(change, lying, ctx)).limit).toBe("missing-file");
    expect(answers).toHaveLength(2);
    expect((await sync(change, lying, ctx)).limit).toBe("missing-file");
    expect(answers).toHaveLength(0);
  });

  it("merges when someone was faster than the version without its lost file", async () => {
    const a = file("a");
    const memory = memoryServer();
    const ctx = contextFor(jonas);
    const push = (record: Parameters<typeof memory.push>[0]) => memory.push(record);
    const first = edit(emptyDevice(), entryId, withFiles(a.field));
    const known = await sync(first, { ...memory, push }, ctx);
    const answers: PushResult[] = [
      { ok: false, missing: [a.id] },
      { ok: false, current: undefined },
    ];
    const server: SyncServer = {
      ...memory,
      push: (record) => answers.shift() ?? memory.push(record),
    };
    const change = edit(known.device, entryId, { ...withFiles(a.field), title: "neu" });
    const done = await sync(change, server, ctx);
    expect(done.limit).toBeUndefined();
    expect(done.device.queue).toEqual([]);
    expect(answers).toHaveLength(0);
  });

  it("counts a file of a later format by its field, so the server keeps it", () => {
    const a = file("a");
    const later = { ...a.field, value: '{"version":2}' };
    expect(attachmentIds(withFiles(later))).toEqual([a.id]);
    expect(attachmentIds(withFiles({ ...later, id: `${later.id}~1800000000` }))).toEqual([a.id]);
    expect(attachmentIds(withFiles({ ...later, id: "attachment:quatsch" }))).toEqual([]);
    // Any other field is none, whatever its ID would say from the same place on
    const other = later.id.replace("attachment:", "mein-feld1:");
    expect(attachmentIds(withFiles({ ...later, id: other }))).toEqual([]);
  });
});

it("leaves the files behind, and nothing else, for an entry written anew elsewhere", () => {
  expect(withoutAttachments(withFiles(file("a").field, file("b").field))).toEqual(bank);
});

describe("the answer over HTTP", () => {
  const push = (body: unknown) =>
    httpServer(
      {
        baseUrl: "https://kennwort.test",
        token: "t",
        fetch: (async () => Response.json(body, { status: 409 })) as unknown as typeof fetch,
      },
      vaultId,
    ).push({
      vaultId,
      entryId,
      version: 1,
      epoch: 0,
      entryKey: new Uint8Array(),
      content: new Uint8Array(),
      author: jonas.id,
      lastSeen: new Uint8Array(),
      signature: new Uint8Array(),
    });

  it("tells the files that are missing from a conflict", async () => {
    const missing = [id(0xf1)];
    const wire = missing.map(encodeBytes);
    expect(await push({ error: "attachments", missing: wire, current: null })).toEqual({
      ok: false,
      missing,
    });
    for (const other of [
      { error: "epoch", missing: wire, current: null },
      { error: "attachments", missing: ["short"], current: null },
    ])
      expect(await push(other)).toEqual({ ok: false, current: undefined });
  });
});
