import { digest, encode, openEntryKey, sign } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { idKey } from "../membership/verify-log.ts";
import type { EntryContent } from "./content.ts";
import { edit, emptyDevice, pull, sync } from "./device.ts";
import { memoryServer } from "./memory-server.ts";
import {
  ConflictWire,
  entryKeyFor,
  openRecord,
  openRecordWithKey,
  RecordsWire,
  recordToWire,
  sealRecord,
} from "./record.ts";
import { anna, bank, contextFor, id, jonas, log, max, trust } from "./test/fixtures.ts";
import { needsAllOf, refuses } from "./test/wire-cases.ts";

const ctx = contextFor(jonas);
const entryId = id(0xe1);
const record = sealRecord(ctx.author, ctx.ring, entryId, 2, bank, ctx.lastSeen);
const open = (r = record, known = 0, ring = ctx.ring) => openRecord(r, ring, log, trust, known);

describe("openRecord (P-09)", () => {
  it("opens a record of an editor", () => {
    expect(open()).toEqual({ ok: true, value: bank });
  });

  it("refuses a record of another vault or another epoch", () => {
    expect(open(record, 0, { ...ctx.ring, vaultId: id(0xb1) })).toEqual({
      ok: false,
      error: "wrong-vault",
    });
    expect(open(record, 0, { ...ctx.ring, epoch: 1 })).toEqual({ ok: false, error: "wrong-vault" });
  });

  it("refuses the version it knows and an older one", () => {
    expect(open(record, 2)).toEqual({ ok: false, error: "stale" });
    expect(open(record, 3)).toEqual({ ok: false, error: "stale" });
    expect(open(record, 1).ok).toBe(true);
  });

  it("refuses an author without a certificate", () => {
    const stranger = { id: id(0x99), edSecretKey: new Uint8Array(32).fill(0x99) };
    expect(open(sealRecord(stranger, ctx.ring, entryId, 1, bank, ctx.lastSeen))).toEqual({
      ok: false,
      error: "uncertified-author",
    });
  });

  it("refuses an author who is certified but not a member, and a reader", () => {
    const outsiderTrust = { ...trust, certificates: new Map(trust.certificates) };
    const members = new Map(log.members);
    members.delete([...members.keys()][1] ?? "");
    const withoutAnna = { ...log, members };
    const byAnna = sealRecord(
      { id: anna.id, edSecretKey: anna.ed.secretKey },
      ctx.ring,
      entryId,
      1,
      bank,
      ctx.lastSeen,
    );
    expect(openRecord(byAnna, ctx.ring, withoutAnna, outsiderTrust, 0)).toEqual({
      ok: false,
      error: "not-editor",
    });
    const byMax = sealRecord(
      { id: max.id, edSecretKey: max.ed.secretKey },
      ctx.ring,
      entryId,
      1,
      bank,
      ctx.lastSeen,
    );
    expect(open(byMax)).toEqual({ ok: false, error: "not-editor" });
  });

  it("refuses a record it cannot read with the vault key, or whose content is not an entry", () => {
    expect(open(record, 0, { ...ctx.ring, vaultKey: new Uint8Array(32) })).toEqual({
      ok: false,
      error: "unreadable",
    });
    const other = sealRecord(ctx.author, ctx.ring, entryId, 3, bank, ctx.lastSeen);
    const mixed = { ...record, entryKey: other.entryKey };
    const signed = { ...mixed, signature: resign(mixed) };
    expect(open(signed)).toEqual({ ok: false, error: "unreadable" });
    const notAnEntry = sealRecord(
      ctx.author,
      ctx.ring,
      entryId,
      1,
      { title: 1 } as unknown as EntryContent,
      ctx.lastSeen,
    );
    expect(open(notAnEntry)).toEqual({ ok: false, error: "malformed" });
  });

  it("refuses a record whose content box belongs to another version", () => {
    const v3 = sealRecord(ctx.author, ctx.ring, entryId, 3, bank, ctx.lastSeen);
    const relabelled = { ...v3, version: 4 };
    expect(open({ ...relabelled, signature: resign(relabelled) })).toEqual({
      ok: false,
      error: "unreadable",
    });
  });
});

describe("the entry key across versions (P-09, P-10, P-11)", () => {
  const keyOf = (r: typeof record) => {
    const opened = openEntryKey(ctx.ring.vaultKey, r.entryKey, { ...ctx.ring, entryId: r.entryId });
    if (!opened.ok) throw new Error("unreadable");
    return opened.value;
  };

  it("opens a record with the entry key it was sealed with", () => {
    expect(openRecordWithKey(record, ctx.ring, log, trust, 0)).toEqual({
      ok: true,
      value: { content: bank, entryKey: keyOf(record) },
    });
    expect(openRecordWithKey(record, ctx.ring, log, trust, 2)).toEqual({
      ok: false,
      error: "stale",
    });
  });

  it("keeps an entry key of the same epoch for the next version", () => {
    const key = { entryKey: keyOf(record), epoch: 0 };
    const next = sealRecord(ctx.author, ctx.ring, entryId, 3, bank, ctx.lastSeen, key);
    expect(keyOf(next)).toEqual(key.entryKey);
    expect(entryKeyFor(ctx.ring, key)).toBe(key);
  });

  it("makes a new entry key without one, and in a new epoch", () => {
    const fresh = entryKeyFor(ctx.ring, undefined);
    expect([fresh.epoch, fresh.entryKey.length]).toEqual([0, 32]);
    expect(entryKeyFor(ctx.ring, undefined).entryKey).not.toEqual(fresh.entryKey);
    const old = { entryKey: keyOf(record), epoch: 1 };
    const renewed = entryKeyFor(ctx.ring, old);
    expect(renewed.epoch).toBe(0);
    expect(renewed.entryKey).not.toEqual(old.entryKey);
    const next = sealRecord(ctx.author, ctx.ring, entryId, 3, bank, ctx.lastSeen, old);
    expect(keyOf(next)).not.toEqual(old.entryKey);
    expect(keyOf(sealRecord(ctx.author, ctx.ring, entryId, 3, bank, ctx.lastSeen))).not.toEqual(
      keyOf(record),
    );
  });
});

// The author signs again, as a member who means harm could: the boxes must still be checked

function resign(r: typeof record) {
  return sign(
    jonas.ed.secretKey,
    "entry",
    r.vaultId,
    r.entryId,
    r.version,
    r.epoch,
    digest(encode(r.entryKey, r.content)),
    r.lastSeen,
  );
}

// #193: „Läuft ab am“ is a field of the content, so the server gets it only inside the ciphertext
describe("an entry's expiry date on the wire (P-09)", () => {
  const day = "2027-01-31";
  const expiring: EntryContent = {
    ...bank,
    fields: [...bank.fields, { id: "expires", name: "Läuft ab am", value: day, kind: "text" }],
  };
  const sealed = sealRecord(ctx.author, ctx.ring, entryId, 3, expiring, ctx.lastSeen);

  it("is in no part of the record the server can read", () => {
    const wire = JSON.stringify(recordToWire(sealed));
    expect(Object.keys(sealed).sort()).toEqual(
      [
        "author",
        "content",
        "entryId",
        "entryKey",
        "epoch",
        "lastSeen",
        "signature",
        "vaultId",
        "version",
      ].sort(),
    );
    const latin1 = Object.values(sealed)
      .map((part) => (part instanceof Uint8Array ? Buffer.from(part).toString("latin1") : ""))
      .join("|");
    for (const text of [day, "expires", "Läuft ab am", "20270131"]) {
      expect(wire).not.toContain(text);
      expect(wire).not.toContain(Buffer.from(text).toString("base64url").slice(0, -2));
      expect(latin1).not.toContain(Buffer.from(text).toString("latin1"));
    }
  });

  it("comes back for a member who opens the record", () => {
    const opened = openRecord(sealed, ctx.ring, log, trust, 0);
    expect(opened.ok && opened.value.fields.at(-1)?.value).toBe(day);
  });
});

describe("many records in one pull (#276)", () => {
  /** How often the certificate of each account is looked up, by hex account ID */
  const counted = () => {
    const looks = new Map<string, number>();
    const certificates = new Map(trust.certificates);
    const get = certificates.get.bind(certificates);
    certificates.get = (key) => {
      looks.set(key, (looks.get(key) ?? 0) + 1);
      return get(key);
    };
    return { looks, trust: { ...trust, certificates } };
  };
  const written = async () => {
    const server = memoryServer();
    for (const [person, first] of [
      [jonas, 1],
      [anna, 21],
    ] as const) {
      const device = Array.from({ length: 20 }, (_, i) => id(first + i)).reduce(
        (known, at) => edit(known, at, bank),
        emptyDevice(),
      );
      await sync(device, server, contextFor(person));
    }
    return server;
  };

  it("checks each author's certificate once, not once per record", async () => {
    const { looks, trust: counting } = counted();
    const pulled = await pull(emptyDevice(), await written(), { ...ctx, trust: counting });
    expect(pulled.refused).toEqual([]);
    expect(pulled.device.known.size).toBe(40);
    expect([...looks.values()]).toEqual([1, 1]);
  });

  it("attack: a certificate that counts for one author opens no record of another", async () => {
    const certificates = new Map(trust.certificates);
    certificates.delete(idKey(anna.id));
    const pulled = await pull(emptyDevice(), await written(), {
      ...ctx,
      trust: { ...trust, certificates },
    });
    expect(pulled.device.known.size).toBe(20);
    expect(new Set(pulled.refused.map((r) => r.error))).toEqual(new Set(["uncertified-author"]));
    expect(pulled.refused).toHaveLength(20);
  });
});

// What the server answers with records (issue #169)
describe("records in answers", () => {
  const wire = recordToWire(record);

  it("come as a list", () => {
    expect(RecordsWire.parse([wire, wire])).toEqual([record, record]);
    for (const bad of [wire, [{}]]) expect(RecordsWire.safeParse(bad).success).toBe(false);
  });

  it("come with a conflict: the version the server holds, or none", () => {
    expect(ConflictWire.parse({ current: wire })).toEqual({ current: record });
    const none = { error: "deleted", current: null };
    expect(ConflictWire.parse(none)).toEqual(none);
    needsAllOf(ConflictWire, none, ["error"]);
    refuses(ConflictWire, none, { error: [1], current: [{}] });
  });
});
