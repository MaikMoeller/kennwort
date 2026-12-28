import {
  type EntryContent,
  encodeBytes,
  idKey,
  type StoredVersion,
  type SyncServer,
  sealRecord,
  sealTombstone,
} from "@kennwort/core";
import { bank, contextFor, id, jonas, max, withField } from "@kennwort/core/testing";
import { describe, expect, it, vi } from "vitest";
import type { VaultState } from "./entry-store.ts";
import { entryVersions, markedForExits, openVersions, restoredContent } from "./entry-versions.ts";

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

  it("does not count a version of another entry or vault as one without a key", () => {
    const old = sealed(1);
    const later = { ...ctx, ring: { ...ctx.ring, epoch: 1, vaultKey: new Uint8Array(32).fill(7) } };
    const other = sealed(2, bank, ctx.ring, id(0xe2));
    const elsewhere = sealed(3, bank, { ...ctx.ring, vaultId: id(0xcc) });
    const shown = openVersions(later, entryId, [stored(old), stored(other), stored(elsewhere)]);
    expect(shown.withoutKey).toBe(1);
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

  it("leaves out a version whose author may not write in the vault now (open decision, see the PR)", () => {
    // Max reads in the fixtures' log: a record of his is validly signed but not by an editor
    const byReader = sealRecord(
      { id: max.id, edSecretKey: max.ed.secretKey },
      ctx.ring,
      entryId,
      2,
      bank,
      ctx.lastSeen,
    );
    const shown = openVersions(ctx, entryId, [stored(sealed(1)), stored(byReader)]);
    expect(shown.versions.map((v) => v.version)).toEqual([1]);
  });

  it("leaves out a newer version of an older epoch, as a sync refuses it (P-11)", () => {
    const ring = { ...ctx.ring, epoch: 1, vaultKey: new Uint8Array(32).fill(7) };
    const later = { ...ctx, ring, older: [ctx.ring] };
    // Signed under the old key after the key change: only a writer kept from it makes such a record
    const late = sealed(3, withField(bank, "password", "Untergeschoben-1!"));
    const answer = [sealed(1), sealed(2, bank, ring), late];
    const shown = openVersions(
      later,
      entryId,
      answer.map((r) => stored(r)),
    );
    expect(shown.versions.map((v) => v.version)).toEqual([2, 1]);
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

  it("brings back the old tags and type, and keeps the favorite mark of the entry as it is", () => {
    const restored = restoredContent(
      { ...current, tags: ["Neu"], favorite: true, type: "note" },
      { ...old, tags: ["Alt"], favorite: false },
      1,
    );
    expect(restored.tags).toEqual(["Alt"]);
    expect(restored.favorite).toBe(true);
    expect(restored.type).toBe("login");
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
  const read = { version: 1, epoch: 0, author: jonas.id, seal: "s", storedAt: 1, content: bank };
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

describe("openVersions: what a server may make up", () => {
  it("shows a time only where it is a whole number a Date can show", () => {
    const times = [Number.NaN, Number.POSITIVE_INFINITY, 1.5, -1, 8_640_000_000_000_001];
    const shown = openVersions(
      ctx,
      entryId,
      times.map((t, i) => stored(sealed(i + 1), t)),
    );
    expect(shown.versions.map((v) => v.storedAt)).toEqual(times.map(() => undefined));
    const edge = openVersions(ctx, entryId, [stored(sealed(1), 8_640_000_000_000_000)]);
    expect(edge.versions[0]?.storedAt).toBe(8_640_000_000_000_000);
    expect(openVersions(ctx, entryId, [stored(sealed(1), 0)]).versions[0]?.storedAt).toBe(0);
  });

  it("leaves out a tombstone: nothing is there to show or restore", () => {
    const gone = sealTombstone(ctx.author, ctx.ring, entryId, 2, ctx.lastSeen);
    const shown = openVersions(ctx, entryId, [stored(sealed(1)), stored(gone)]);
    expect(shown.versions.map((v) => v.version)).toEqual([1]);
    expect(shown.withoutKey).toBe(0);
  });

  it("names each signed record by its signature, so two under one number differ", () => {
    const one = sealed(1);
    const other = sealed(1);
    const a = openVersions(ctx, entryId, [stored(one)]).versions[0];
    const b = openVersions(ctx, entryId, [stored(other)]).versions[0];
    expect(a?.seal).toBe(idKey(one.signature));
    expect(a?.seal).not.toBe(b?.seal);
  });
});

describe("markedForExits: the marks of the version itself", () => {
  const mark = { account: "anna", at: 5, fields: ["password"] };
  const secretContent = (toChange?: (typeof mark)[]): EntryContent => ({
    ...withField(bank, "password", "Alt-2026!"),
    ...(toChange && { toChange }),
  });
  const version = (content: EntryContent, epoch: number) =>
    ({ version: 2, epoch, content, author: id(1), seal: "s", storedAt: 1 }) as never;

  it("keeps a mark of the old version for the secrets it brings back, whatever its epoch", () => {
    const old = secretContent([mark]);
    const written = restoredContent(withField(bank, "password", "Neu-2027!"), old, 9);
    expect(written.toChange).toBeUndefined();
    expect(markedForExits(written, version(old, 4), []).toChange).toEqual([mark]);
  });

  it("does not mark a field the old version's mark did not name", () => {
    const old = secretContent([{ ...mark, fields: ["pin"] }]);
    const written = restoredContent(withField(bank, "password", "Neu-2027!"), old, 9);
    expect(markedForExits(written, version(old, 4), []).toChange).toBeUndefined();
  });

  it("joins the fields of both sources into the one mark", () => {
    const pin = { id: "pin", name: "PIN", value: "1111", kind: "secret" as const };
    const withPin = (content: EntryContent): EntryContent => ({
      ...content,
      fields: [...content.fields, pin],
    });
    // The old version's mark names the pin only; the exit of the epoch names every secret it read
    const old = withPin({ ...secretContent(), toChange: [{ ...mark, fields: ["pin"] }] });
    const written = restoredContent(withPin(withField(bank, "password", "Neu-2027!")), old, 9);
    const marked = markedForExits(written, version(old, 4), [
      { account: "anna", at: 7, epochs: [4] },
    ]);
    expect(marked.toChange).toHaveLength(1);
    expect([...(marked.toChange?.[0]?.fields ?? [])].sort()).toEqual(["password", "pin"]);
  });

  it("keeps the marks of several people, from both sources", () => {
    const pin = { id: "pin", name: "PIN", value: "1111", kind: "secret" as const };
    const withPin = (content: EntryContent): EntryContent => ({
      ...content,
      fields: [...content.fields, pin],
    });
    // Anna's mark is the version's own; Bob's comes from the exit of the epoch; Carla's is the
    // version's own as well: all three must be there after the restore
    const old = withPin({
      ...secretContent(),
      toChange: [
        { account: "anna", at: 5, fields: ["password"] },
        { account: "carla", at: 6, fields: ["pin"] },
      ],
    });
    const written = restoredContent(withPin(withField(bank, "password", "Neu-2027!")), old, 9);
    const marked = markedForExits(written, version(old, 4), [
      { account: "bob", at: 7, epochs: [4] },
      { account: "anna", at: 8, epochs: [4] },
    ]);
    const by = (account: string) => marked.toChange?.find((m) => m.account === account);
    expect(marked.toChange).toHaveLength(3);
    expect(by("anna")?.at).toBe(5);
    expect(by("bob")?.at).toBe(7);
    expect([...(by("carla")?.fields ?? [])]).toEqual(["pin"]);
  });

  it("keeps one mark for one person from both sources, with the earlier time", () => {
    const old = secretContent([mark]);
    const exposures = [{ account: "anna", at: 7, epochs: [4] }];
    const marked = markedForExits(
      restoredContent(withField(bank, "password", "x"), old, 9),
      version(old, 4),
      exposures,
    );
    expect(marked.toChange).toEqual([{ account: "anna", at: 5, fields: ["password"] }]);
    const later = markedForExits(
      restoredContent(withField(bank, "password", "x"), old, 9),
      version(old, 4),
      [{ account: "anna", at: 3, epochs: [4] }],
    );
    expect(later.toChange?.[0]?.at).toBe(3);
  });
});

describe("restoreVersion: the version shown is the one written", () => {
  const server = (records: StoredVersion["record"][]): SyncServer =>
    ({ history: async () => records.map((record) => ({ record, storedAt: 1 })) }) as never;
  const setup = (records: () => StoredVersion["record"][]) => {
    const writeEntry = vi.fn(async () => ({ ok: false, error: "unreachable" }) as never);
    const restore = entryVersions({
      writeEntry,
      current: () => ({ vault: { role: "edit" } }) as VaultState,
      serverNow: () => ({ ctx, server: server(records()) }),
      lockedSince: () => () => false,
    }).restoreVersion;
    return { writeEntry, restore };
  };
  const entryText = encodeBytes(entryId);

  it("writes when the server still holds the record that was shown", async () => {
    const one = sealed(1);
    const seal = openVersions(ctx, entryId, [stored(one)]).versions[0]?.seal ?? "";
    const { writeEntry, restore } = setup(() => [one]);
    await restore("v", entryText, 1, seal);
    expect(writeEntry).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when another signed record holds the number now", async () => {
    const shown = sealed(1);
    const seal = openVersions(ctx, entryId, [stored(shown)]).versions[0]?.seal ?? "";
    // A second, equally valid record of version 1: a server that keeps both may hand over either
    const other = sealed(1, withField(bank, "password", "Fremd-2026!"));
    const { writeEntry, restore } = setup(() => [other]);
    expect(await restore("v", entryText, 1, seal)).toEqual({ ok: false, error: "changed" });
    expect(writeEntry).not.toHaveBeenCalled();
  });
});

describe("history: a lock while the server answers", () => {
  it("shows nothing of what the server sent once the account is locked", async () => {
    const one = sealed(1);
    let locked = false;
    const versions = entryVersions({
      writeEntry: vi.fn() as never,
      current: () => ({ vault: { role: "edit" } }) as VaultState,
      serverNow: () => ({
        ctx,
        server: {
          history: async () => {
            locked = true;
            return [stored(one)];
          },
        } as never,
      }),
      lockedSince: () => () => locked,
    });
    expect(await versions.history("v", encodeBytes(entryId))).toEqual({
      ok: false,
      error: "locked",
    });
  });
});

describe("history and restore: what the server and the vault do meanwhile", () => {
  it("says locked when there is no unlocked account to ask, before and after the wait", async () => {
    const one = sealed(1);
    const none = entryVersions({
      writeEntry: vi.fn() as never,
      current: () => ({ vault: { role: "edit" } }) as VaultState,
      serverNow: () => undefined,
      lockedSince: () => () => false,
    });
    expect(await none.history("v", encodeBytes(entryId))).toEqual({ ok: false, error: "locked" });
    let asked = 0;
    const gone = entryVersions({
      writeEntry: vi.fn() as never,
      current: () => ({ vault: { role: "edit" } }) as VaultState,
      serverNow: () =>
        ++asked === 1
          ? { ctx, server: { history: async () => [stored(one)] } as never }
          : undefined,
      lockedSince: () => () => false,
    });
    const seal = openVersions(ctx, entryId, [stored(one)]).versions[0]?.seal ?? "";
    expect(await gone.restoreVersion("v", encodeBytes(entryId), 1, seal)).toEqual({
      ok: false,
      error: "locked",
    });
  });

  it("says unreachable, not locked, when the vault is gone after the wait for the server", async () => {
    const one = sealed(1);
    let there = true;
    const versions = entryVersions({
      writeEntry: vi.fn() as never,
      current: () => (there ? ({ vault: { role: "edit" } } as VaultState) : undefined),
      serverNow: () => ({
        ctx,
        server: {
          history: async () => {
            there = false;
            return [stored(one)];
          },
        } as never,
      }),
      lockedSince: () => () => false,
    });
    const seal = openVersions(ctx, entryId, [stored(one)]).versions[0]?.seal ?? "";
    expect(await versions.restoreVersion("v", encodeBytes(entryId), 1, seal)).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  const entryText = encodeBytes(entryId);
  const make = (
    server: unknown,
    current: () => VaultState | undefined = () => ({ vault: { role: "edit" } }) as VaultState,
  ) =>
    entryVersions({
      writeEntry: vi.fn(async () => ({ ok: false, error: "unreachable" }) as never),
      current,
      serverNow: () => ({ ctx, server: server as SyncServer }),
      lockedSince: () => () => false,
    });

  it("says unreachable when the server's answer fails, and where it has no history at all", async () => {
    const failing = make({ history: async () => Promise.reject(new Error("503")) });
    expect(await failing.history("v", entryText)).toEqual({ ok: false, error: "unreachable" });
    const without = make({});
    expect(await without.history("v", entryText)).toEqual({ ok: false, error: "unreachable" });
  });

  it("asks for the vault anew after the wait for the server, for the log it writes under", async () => {
    const one = sealed(1);
    const before = { vault: { role: "edit" } } as VaultState;
    const after = { vault: { role: "edit" }, marker: "after" } as unknown as VaultState;
    let state = before;
    const seen: VaultState[] = [];
    const versions = entryVersions({
      writeEntry: vi.fn(async () => ({ ok: false, error: "unreachable" }) as never),
      current: () => state,
      serverNow: (asked) => {
        seen.push(asked);
        return {
          ctx,
          server: {
            history: async () => {
              state = after;
              return [stored(one)];
            },
          } as never,
        };
      },
      lockedSince: () => () => false,
    });
    const seal = openVersions(ctx, entryId, [stored(one)]).versions[0]?.seal ?? "";
    await versions.restoreVersion("v", entryText, 1, seal);
    // Once before the wait (the history), once after it (the write): the second is the newer vault
    expect(seen.at(-1)).toBe(after);
  });
});
