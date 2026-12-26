import { type EntryContent, encodeBytes, type StoredVersion, sealRecord } from "@kennwort/core";
import { bank, contextFor, id, jonas, withField } from "@kennwort/core/testing";
import { describe, expect, it } from "vitest";
import { markedForExits, openVersions, restoredContent } from "./entry-versions.ts";

// Issue 194: which versions of an entry the history shows, and what a restore writes

const ctx = contextFor(jonas);
const entryId = id(0xe1);
const sealed = (version: number, content = bank, ring = ctx.ring, entry = entryId) =>
  sealRecord(ctx.author, ring, entry, version, content, ctx.lastSeen);
const stored = (
  record: StoredVersion["record"],
  storedAt: number | undefined = 1,
): StoredVersion => ({
  record,
  storedAt,
});

describe("openVersions", () => {
  it("opens what the checks accept, newest first, once per version", () => {
    const one = sealed(1);
    const two = sealed(2, withField(bank, "password", "Neu-2027!"));
    const shown = openVersions(ctx, entryId, [stored(one, 10), stored(two, 20), stored(two, 30)]);
    expect(shown.versions.map((v) => [v.version, v.storedAt])).toEqual([
      [2, 20],
      [1, 10],
    ]);
    expect(shown.withoutKey).toBe(0);
  });

  it("counts, and does not show, a version of an older epoch whose key the device lacks", () => {
    const old = sealed(1);
    const later = { ...ctx, ring: { ...ctx.ring, epoch: 1, vaultKey: new Uint8Array(32).fill(7) } };
    expect(openVersions(later, entryId, [stored(old)])).toEqual({ versions: [], withoutKey: 1 });
    const keeping = { ...later, older: [ctx.ring] };
    expect(openVersions(keeping, entryId, [stored(old)]).versions.map((v) => v.version)).toEqual([
      1,
    ]);
  });

  it("counts a version without a key once, however often the server repeats it", () => {
    const old = sealed(1);
    const later = { ...ctx, ring: { ...ctx.ring, epoch: 1, vaultKey: new Uint8Array(32).fill(7) } };
    expect(openVersions(later, entryId, [stored(old), stored(old)]).withoutKey).toBe(1);
  });

  it("leaves out a version of another epoch than any key, of another vault or of another entry", () => {
    const future = sealed(1, bank, { ...ctx.ring, epoch: 3 });
    const elsewhere = sealed(2, bank, { ...ctx.ring, vaultId: id(0xcc) });
    const other = sealed(3, bank, ctx.ring, id(0xe2));
    const shown = openVersions(ctx, entryId, [stored(future), stored(elsewhere), stored(other)]);
    expect(shown).toEqual({ versions: [], withoutKey: 0 });
  });

  it("leaves out a version with a changed signature or content, and one signed by no member", () => {
    const good = sealed(1);
    const badSignature = { ...sealed(2), signature: sealed(2).signature.map((b) => b ^ 1) };
    const flipped = sealed(3);
    const badContent = {
      ...flipped,
      content: flipped.content.map((b, i) => (i === 20 ? b ^ 1 : b)),
    };
    const stranger = sealRecord(
      { id: id(0x99), edSecretKey: ctx.author.edSecretKey },
      ctx.ring,
      entryId,
      4,
      bank,
      ctx.lastSeen,
    );
    const shown = openVersions(
      ctx,
      entryId,
      [good, badSignature, badContent, stranger].map((r) => stored(r)),
    );
    expect(shown.versions.map((v) => v.version)).toEqual([1]);
    expect(encodeBytes(shown.versions[0]?.author ?? new Uint8Array())).toBe(encodeBytes(jonas.id));
  });

  it("shows a version without a time when the server gave none", () => {
    const shown = openVersions(ctx, entryId, [{ record: sealed(1), storedAt: undefined }]);
    expect(shown.versions[0]?.storedAt).toBeUndefined();
  });
});

describe("restoredContent", () => {
  const file = { id: "attachment:f1", name: "scan.pdf", value: "key", kind: "secret" as const };
  const current: EntryContent = {
    ...withField(bank, "password", "Neu-2027!"),
    fields: [...withField(bank, "password", "Neu-2027!").fields, file],
    history: [{ fieldId: "password", value: "Alt-2025!", replacedAt: 100 }],
    toChange: [{ account: "x", at: 5, fields: ["password"] }],
    trashedAt: 900,
  };
  const old: EntryContent = {
    ...bank,
    title: "Sparkasse alt",
    fields: [...bank.fields, { ...file, id: "attachment:gone", name: "weg.pdf" }],
    history: [],
    toChange: [{ account: "y", at: 1, fields: ["user"] }],
  };

  it("takes the old fields and title, and keeps the entry's files, trash state and change marks aside", () => {
    const restored = restoredContent(current, old, 1_800_000_000);
    expect(restored.title).toBe("Sparkasse alt");
    expect(restored.fields.map((f) => f.id)).toEqual(["user", "password", "url", "attachment:f1"]);
    expect(restored.fields.find((f) => f.id === "password")?.value).toBe("Weber-2026!");
    expect(restored.trashedAt).toBe(900);
    expect(restored.toChange).toBeUndefined();
  });

  it("keeps the history of earlier passwords and adds the value it replaces", () => {
    expect(restoredContent(current, old, 1_800_000_000).history).toEqual([
      { fieldId: "password", value: "Alt-2025!", replacedAt: 100 },
      { fieldId: "password", value: "Neu-2027!", replacedAt: 1_800_000_000 },
    ]);
  });

  it("does not put a trashed entry's old version back out of the trash, nor into it", () => {
    expect(
      restoredContent({ ...current, trashedAt: undefined }, { ...old, trashedAt: 3 }, 1).trashedAt,
    ).toBeUndefined();
  });
});

describe("markedForExits", () => {
  const read = { version: 1, epoch: 0, author: jonas.id, storedAt: 1, content: bank };
  const exit = (epochs: number[]) => ({ account: "anna", at: 50, epochs });

  it("marks the secrets of a restored version for someone who could read its epoch (P-11)", () => {
    const marked = markedForExits(bank, read, [exit([0])]);
    expect(marked.toChange).toEqual([{ account: "anna", at: 50, fields: ["password"] }]);
  });

  it("marks nothing for someone who held no key of that epoch, and no field with another value", () => {
    expect(markedForExits(bank, read, [exit([1])]).toChange).toBeUndefined();
    const changed = withField(bank, "password", "Neu-2027!");
    expect(markedForExits(changed, read, [exit([0])]).toChange).toBeUndefined();
  });
});
