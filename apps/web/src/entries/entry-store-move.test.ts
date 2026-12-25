import { newVault } from "@kennwort/client/vaults/vaults.ts";
import { encodeBytes, isTombstone } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { annaInBuero } from "../vaults/exit.test-kit.ts";
import { exitVault } from "../vaults/exit.ts";
import { login, passkey, twoVaults } from "./entry-store-move.test-kit.ts";

// Issue 176, part 2: an entry moves to another vault this account may edit in. It is sealed anew
// under the target's key as a new entry there, with everything it holds (its change marks too:
// packages/core/src/sync/move.test.ts), and a tombstone ends it in the vault it came from. Several entries move, or go to the trash, in one step.

describe("moving entries to another vault", () => {
  it("moves an entry with its fields, earlier passwords, tags and favorite", async () => {
    const w = await twoVaults();
    const moved = await w.store.moveEntries(w.buero, [w.bank], w.books);
    expect(moved).toMatchObject({ ok: true, value: { notMoved: [], notDeleted: [] } });
    if (!moved.ok) throw new Error(moved.error);
    const [{ from, to } = { from: "", to: "" }] = moved.value.moved;
    expect(from).toBe(w.bank);
    expect(to).not.toBe(w.bank);
    expect(w.inVault(w.store, w.books)).toEqual(["Sparkasse"]);
    expect(w.inVault(w.store, w.buero)).toEqual(["Großhandel Portal", "Telekom"]);
    const there = w.store.entries().find((e) => e.idText === to);
    expect(there).toMatchObject({ vaultIdText: w.books, version: 1, content: login("Sparkasse") });
    // A tombstone where it came from, a sealed record where it went: under another key and ID
    const source = w.byVault.get(w.buero)?.pull() ?? [];
    expect(source.filter(isTombstone).map((r) => [encodeBytes(r.entryId), r.version])).toEqual([
      [w.bank, 2],
    ]);
    expect(
      w.byVault.get(w.buero)?.versions(source.find(isTombstone)?.entryId as Uint8Array).length,
    ).toBe(1);
    // Another device sees the same
    const laptop = await w.open();
    expect(w.inVault(laptop, w.books)).toEqual(["Sparkasse"]);
    expect(w.inVault(laptop, w.buero)).toEqual(["Großhandel Portal", "Telekom"]);
    expect(laptop.refused()).toEqual([]);
  });

  it("moves a passkey with its key and credential", async () => {
    const w = await twoVaults();
    const moved = await w.store.moveEntries(w.buero, [w.key], w.books);
    if (!moved.ok) throw new Error(moved.error);
    const there = w.store.entries().find((e) => e.idText === moved.value.moved[0]?.to);
    expect(there?.content).toEqual(passkey);
  });

  it("moves several entries in one step, and an entry back to where it came from", async () => {
    const w = await twoVaults();
    const moved = await w.store.moveEntries(w.buero, [w.bank, w.telekom, w.key], w.books);
    if (!moved.ok) throw new Error(moved.error);
    expect(moved.value.moved.map((m) => m.from)).toEqual([w.bank, w.telekom, w.key]);
    expect(w.inVault(w.store, w.buero)).toEqual([]);
    expect(w.inVault(w.store, w.books)).toEqual(["Großhandel Portal", "Sparkasse", "Telekom"]);
    const back = await w.store.moveEntries(w.books, [moved.value.moved[0]?.to ?? ""], w.buero);
    expect(back).toMatchObject({ ok: true, value: { notMoved: [], notDeleted: [] } });
    expect(w.inVault(w.store, w.buero)).toEqual(["Sparkasse"]);
  });

  it("takes an entry out of the trash as it moves", async () => {
    const w = await twoVaults();
    await w.store.trashEntry(w.buero, w.bank);
    const moved = await w.store.moveEntries(w.buero, [w.bank], w.books);
    if (!moved.ok) throw new Error(moved.error);
    expect(w.inVault(w.store, w.books)).toEqual(["Sparkasse"]);
    expect(w.store.trashed()).toEqual([]);
  });

  it("moves nothing out of or into a vault this account may only read", async () => {
    const w = await twoVaults();
    const readOnly = { ok: false, error: "read-only" };
    const from = await w.open(w.readOnly(w.buero));
    expect(await from.moveEntries(w.buero, [w.bank], w.books)).toEqual(readOnly);
    const into = await w.open(w.readOnly(w.books));
    expect(await into.moveEntries(w.buero, [w.bank], w.books)).toEqual(readOnly);
    expect(w.byVault.get(w.books)?.pull() ?? []).toEqual([]);
    expect(w.byVault.get(w.buero)?.pull().some(isTombstone)).toBe(false);
  });

  it("moves nothing out of a vault whose key is due to rotate, and writes nothing to the target", async () => {
    const w = await twoVaults();
    const due = w
      .readOnly("")
      .map((v) => (v.idText === w.buero ? { ...v, log: { ...v.log, rotationDue: true } } : v));
    const store = await w.open(due);
    expect(await store.moveEntries(w.buero, [w.bank], w.books)).toEqual({
      ok: false,
      error: "rotation-due",
    });
    expect(w.byVault.get(w.books)?.pull() ?? []).toEqual([]);
  });

  it("moves nothing to the same vault, for an ID that is none or an entry that is not there", async () => {
    const w = await twoVaults();
    expect(await w.store.moveEntries(w.buero, [w.bank], w.buero)).toEqual({
      ok: false,
      error: "not-saved",
    });
    expect(await w.store.moveEntries(w.buero, [w.bank], "unknown")).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(await w.store.moveEntries(w.buero, ["nope", "AAAAAAAAAAAAAAAAAAAAAA"], w.books)).toEqual(
      {
        ok: true,
        value: { moved: [], notMoved: [], notDeleted: [], gone: [] },
      },
    );
    expect(w.byVault.get(w.books)?.pull() ?? []).toEqual([]);
  });

  it("deletes nothing where it came from when the target did not take the entry, and leaves nothing waiting there", async () => {
    const w = await twoVaults();
    w.down.add(w.books);
    expect(await w.store.moveEntries(w.buero, [w.bank], w.books)).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(w.inVault(w.store, w.buero)).toEqual(["Großhandel Portal", "Sparkasse", "Telekom"]);
    w.down.delete(w.books);
    // a later write to the target brings no half-moved entry along
    await w.store.save(w.books, login("Lexware"));
    expect(w.inVault(w.store, w.books)).toEqual(["Lexware"]);
    expect(w.byVault.get(w.books)?.pull().length).toBe(1);
  });

  it("says which entries did not arrive and deletes them nowhere", async () => {
    const w = await twoVaults();
    await w.store.moveEntries(w.buero, [w.bank], w.books);
    const target = w.byVault.get(w.books);
    if (!target) throw new Error("no server");
    // The target keeps answering that someone was faster, for every entry
    target.push = () => ({ ok: false, current: undefined });
    const moved = await w.store.moveEntries(w.buero, [w.telekom, w.key], w.books);
    expect(moved).toEqual({
      ok: true,
      value: { moved: [], notMoved: [w.telekom, w.key], notDeleted: [], gone: [] },
    });
    expect(w.inVault(w.store, w.buero)).toEqual(["Großhandel Portal", "Telekom"]);
    expect(w.byVault.get(w.buero)?.pull().filter(isTombstone).length).toBe(1);
  });

  it("says which entries are in both vaults when the old one did not take the tombstone, and sends it never later", async () => {
    const w = await twoVaults();
    const source = w.byVault.get(w.buero);
    if (!source) throw new Error("no server");
    const push = source.push;
    // once a conflict every time, once a refusal (403) as when the role changed meanwhile
    const refusals = [
      () => ({ ok: false as const, current: undefined }),
      () => {
        throw new Error("push: 403");
      },
    ];
    for (const [i, refuse] of refusals.entries()) {
      const entry = [w.bank, w.telekom][i] ?? "";
      source.push = (record) => (isTombstone(record) ? refuse() : push(record));
      const moved = await w.store.moveEntries(w.buero, [entry], w.books);
      expect(moved).toMatchObject({
        ok: true,
        value: { moved: [{ from: entry }], notMoved: [], notDeleted: [entry] },
      });
      source.push = push;
      // nothing waits on the device: the next write to the old vault goes out, without a tombstone
      expect((await w.store.save(w.buero, login(`Lexware ${i}`))).ok).toBe(true);
    }
    expect(w.inVault(w.store, w.buero)).toEqual([
      "Großhandel Portal",
      "Lexware 0",
      "Lexware 1",
      "Sparkasse",
      "Telekom",
    ]);
    expect(w.inVault(w.store, w.books)).toEqual(["Sparkasse", "Telekom"]);
    expect(w.byVault.get(w.buero)?.pull().some(isTombstone)).toBe(false);
  });

  it("moves the version the server has, and tells a change still on its way that the entry is gone", async () => {
    const w = await twoVaults();
    const changed = { ...login("Sparkasse"), favorite: false, tags: ["Neu"] };
    const push = w.holdNextPush(w.buero);
    const change = w.store.save(w.buero, changed, w.bank);
    await push.sent;
    const moved = await w.store.moveEntries(w.buero, [w.bank], w.books);
    push.release();
    expect(await change).toEqual({ ok: false, error: "gone" });
    if (!moved.ok) throw new Error(moved.error);
    const there = w.store.entries().find((e) => e.idText === moved.value.moved[0]?.to);
    expect(there?.content).toEqual(login("Sparkasse"));
    expect(w.inVault(w.store, w.buero)).toEqual(["Großhandel Portal", "Telekom"]);
  });
});

describe("moving an entry someone who left could read (P-11)", () => {
  it("keeps it „Zum Ändern“ for them, as the next write in the old vault would", async () => {
    const w = await annaInBuero();
    const books = await newVault(w.api, w.c.session, "Buchhaltung");
    if (!books.ok) throw new Error(books.error);
    // Anna leaves, and the rotation leaves the Sparkasse login in the epoch she held the key of
    const failing = {
      ...w.exits,
      rotate: async () => ({ ok: false, error: "unreachable" }) as const,
    };
    await exitVault(w.deps, failing, w.vaultOf(), w.loaded.trust, [w.anna.account.accountId]);
    await w.reload();
    const moved = await w.store.moveEntries(w.vault.idText, [w.entryIdText], books.value);
    if (!moved.ok) throw new Error(moved.error);
    flush();
    const there = w.store.entries().find((e) => e.idText === moved.value.moved[0]?.to);
    expect(there?.content.toChange).toEqual([
      {
        account: encodeBytes(w.anna.account.accountId),
        at: expect.any(Number),
        fields: ["password"],
      },
    ]);
  });
});

describe("several entries to the trash at once", () => {
  it("moves them there in one step and says which", async () => {
    const w = await twoVaults();
    expect(await w.store.trashEntries(w.buero, [w.bank, w.telekom, "nope"])).toEqual({
      ok: true,
      value: { done: [w.bank, w.telekom], left: [] },
    });
    expect(w.inVault(w.store, w.buero)).toEqual(["Großhandel Portal"]);
    expect(
      w.store
        .trashed()
        .map((e) => e.content.title)
        .sort(),
    ).toEqual(["Sparkasse", "Telekom"]);
    expect(
      w.byVault
        .get(w.buero)
        ?.pull()
        .map((r) => r.version)
        .sort(),
    ).toEqual([1, 2, 2]);
  });

  it("names each entry once, and none that lies in the trash already or is gone", async () => {
    const w = await twoVaults();
    await w.store.trashEntry(w.buero, w.bank);
    await w.store.trashEntry(w.buero, w.key);
    await w.store.purgeEntry(w.buero, w.key);
    expect(await w.store.trashEntries(w.buero, [w.bank, w.key, w.telekom, w.telekom])).toEqual({
      ok: true,
      value: { done: [w.telekom], left: [] },
    });
  });

  it("does not send later what the server did not take", async () => {
    const w = await twoVaults();
    w.down.add(w.buero);
    expect(await w.store.trashEntries(w.buero, [w.bank, w.telekom])).toEqual({
      ok: false,
      error: "unreachable",
    });
    w.down.delete(w.buero);
    const source = w.byVault.get(w.buero);
    if (!source) throw new Error("no server");
    const push = source.push;
    // the server keeps answering that someone was faster, for Telekom only
    source.push = (record) =>
      encodeBytes(record.entryId) === w.telekom ? { ok: false, current: undefined } : push(record);
    expect(await w.store.trashEntries(w.buero, [w.bank, w.telekom])).toEqual({
      ok: true,
      value: { done: [w.bank], left: [w.telekom] },
    });
    source.push = push;
    expect((await w.store.save(w.buero, login("Lexware"))).ok).toBe(true);
    expect(w.inVault(w.store, w.buero)).toEqual(["Großhandel Portal", "Lexware", "Telekom"]);
  });

  // #326: „Rückgängig“ after deleting
  it("brings exactly these back in one step, and says which it could not", async () => {
    const w = await twoVaults();
    await w.store.trashEntries(w.buero, [w.bank, w.telekom, w.key]);
    await w.store.purgeEntry(w.buero, w.key);
    expect(await w.store.restoreEntries(w.buero, [w.bank, w.key, w.bank])).toEqual({
      ok: true,
      value: { done: [w.bank], left: [w.key] },
    });
    expect(w.inVault(w.store, w.buero)).toEqual(["Sparkasse"]);
    expect(w.store.trashed().map((e) => e.content.title)).toEqual(["Telekom"]);
  });

  it("restores nothing later that the server did not take, nor for a reader", async () => {
    const w = await twoVaults();
    await w.store.trashEntries(w.buero, [w.bank]);
    const reader = await w.open(w.readOnly(w.buero));
    expect(await reader.restoreEntries(w.buero, [w.bank])).toEqual({
      ok: false,
      error: "read-only",
    });
    w.down.add(w.buero);
    expect(await w.store.restoreEntries(w.buero, [w.bank])).toEqual({
      ok: false,
      error: "unreachable",
    });
    w.down.delete(w.buero);
    expect((await w.store.save(w.buero, login("Lexware"))).ok).toBe(true);
    expect(w.store.trashed().map((e) => e.content.title)).toEqual(["Sparkasse"]);
  });

  it("writes nothing for someone who may only read", async () => {
    const w = await twoVaults();
    const reader = await w.open(w.readOnly(w.buero));
    expect(await reader.trashEntries(w.buero, [w.bank])).toEqual({ ok: false, error: "read-only" });
  });
});
