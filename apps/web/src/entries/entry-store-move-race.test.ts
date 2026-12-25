import { encodeBytes, isTombstone } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { login, twoVaults } from "./entry-store-move.test-kit.ts";

// An entry that another device, or someone else, moves away or deletes for good while this device
// moves it: it must not end up in two places, or live on in the target, without a word. The copy in
// the target always stays: nothing tells for sure whose tombstone it is, and the copy may be the last.

type Two = Awaited<ReturnType<typeof twoVaults>>;
const serverOf = (w: Two, vault: string) => {
  const server = w.byVault.get(vault);
  if (!server) throw new Error("no server");
  return server;
};
/** Runs once, right before the next push to the vault */
const beforePush = (w: Two, vault: string, run: () => Promise<unknown>) => {
  const server = serverOf(w, vault);
  const push = server.push;
  server.push = (async (record: Parameters<typeof push>[0]) => {
    server.push = push;
    await run();
    return push(record);
  }) as unknown as typeof push;
};
/** The target answers from the first write on: `books` has a server only once someone asked it */
const ready = async () => {
  const w = await twoVaults();
  const other = await w.open();
  const moved = async (ids: string[]) => {
    const done = await w.store.moveEntries(w.buero, ids, w.books);
    if (!done.ok) throw new Error(done.error);
    return done.value;
  };
  /** What someone who opens the app anew finds */
  const found = async (vault: string) => w.inVault(await w.open(), vault);
  return { ...w, other, moved, found };
};
/** The server stores this device's tombstone, and the answer gets lost */
const loseAnswer = async (w: Awaited<ReturnType<typeof ready>>) => {
  const source = serverOf(w, w.buero);
  const push = source.push;
  source.push = (record) => {
    push(record);
    throw new TypeError("Failed to fetch");
  };
  expect(await w.moved([w.bank])).toMatchObject({ notDeleted: [w.bank], gone: [] });
  source.push = push;
  flush();
};

describe("an entry another device moved or deleted before", () => {
  it("is named when both moved it: each has its copy", async () => {
    const w = await ready();
    await w.other.moveEntries(w.buero, [w.bank], w.books);
    expect(await w.moved([w.bank])).toMatchObject({
      moved: [{ from: w.bank }],
      notDeleted: [],
      gone: [w.bank],
    });
    expect(await w.found(w.books)).toEqual(["Sparkasse", "Sparkasse"]);
    expect(await w.found(w.buero)).toEqual(["Großhandel Portal", "Telekom"]);
  });

  it("is named by the second and the third of three devices", async () => {
    const w = await ready();
    const third = await w.open();
    await w.other.moveEntries(w.buero, [w.bank], w.books);
    expect(await w.moved([w.bank])).toMatchObject({ gone: [w.bank] });
    expect(await third.moveEntries(w.buero, [w.bank], w.books)).toMatchObject({
      value: { gone: [w.bank] },
    });
    expect(await w.found(w.books)).toHaveLength(3);
  });

  it("does not live on unnamed after someone deleted it for good", async () => {
    const w = await ready();
    await w.other.purgeEntry(w.buero, w.bank);
    expect(await w.moved([w.bank])).toMatchObject({ notDeleted: [], gone: [w.bank] });
  });

  it("is named when this device hears of the deletion before it deletes, or right as it does", async () => {
    const w = await ready();
    beforePush(w, w.books, async () => {
      await w.other.purgeEntry(w.buero, w.bank);
      await w.store.pullVault(w.buero);
    });
    expect(await w.moved([w.bank])).toMatchObject({ notDeleted: [], gone: [w.bank] });
    beforePush(w, w.buero, () => w.other.purgeEntry(w.buero, w.telekom));
    expect(await w.moved([w.telekom])).toMatchObject({ notDeleted: [], gone: [w.telekom] });
  });

  it("is the only one named of several", async () => {
    const w = await ready();
    await w.other.purgeEntry(w.buero, w.telekom);
    const done = await w.moved([w.bank, w.telekom, w.key]);
    expect(done.moved.map((one) => one.from)).toEqual([w.bank, w.telekom, w.key]);
    expect(done).toMatchObject({ notMoved: [], notDeleted: [], gone: [w.telekom] });
    expect(await w.found(w.buero)).toEqual([]);
  });

  it("tells a change on its way that both moves were first", async () => {
    const w = await ready();
    const push = w.holdNextPush(w.buero);
    const change = w.store.save(w.buero, login("Sparkasse neu"), w.bank);
    await push.sent;
    await w.other.moveEntries(w.buero, [w.bank], w.books);
    expect(await w.moved([w.bank])).toMatchObject({ gone: [w.bank] });
    push.release();
    expect(await change).toEqual({ ok: false, error: "gone" });
    expect(await w.found(w.books)).toEqual(["Sparkasse", "Sparkasse"]);
  });
});

describe("a tombstone that may be this device's own", () => {
  it("attack: a lost answer to it does not delete the only copy", async () => {
    const w = await ready();
    const source = serverOf(w, w.buero);
    const push = source.push;
    source.push = (record) => {
      push(record);
      throw new TypeError("Failed to fetch");
    };
    expect(await w.moved([w.bank])).toMatchObject({ notDeleted: [w.bank], gone: [] });
    source.push = push;
    expect(source.pull().filter(isTombstone).length).toBe(1);
    expect(await w.found(w.books)).toEqual(["Sparkasse"]);
    // Tried again it is there twice, and named: nothing tells this tombstone from someone else's
    expect(await w.moved([w.bank])).toMatchObject({ gone: [w.bank] });
    expect(await w.found(w.books)).toEqual(["Sparkasse", "Sparkasse"]);
  });

  it("attack: a conflict in answer to it, though it was stored, does not delete the only copy", async () => {
    const w = await ready();
    const source = serverOf(w, w.buero);
    const push = source.push;
    source.push = (record) => {
      push(record);
      return { ok: false, current: undefined };
    };
    const done = await w.moved([w.bank]);
    expect(done).toMatchObject({ moved: [{ from: w.bank }], notDeleted: [], gone: [w.bank] });
    expect(await w.found(w.books)).toEqual(["Sparkasse"]);
  });

  it("attack: tried again after the first copy was deleted, the second stays", async () => {
    const w = await ready();
    await loseAnswer(w);
    const copy = w.store.entries().find((e) => e.vaultIdText === w.books)?.idText ?? "";
    expect((await w.store.trashEntry(w.books, copy)).ok).toBe(true);
    expect((await w.store.purgeEntry(w.books, copy)).ok).toBe(true);
    // The old vault still shows it on this device
    expect(w.inVault(w.store, w.buero)).toContain("Sparkasse");
    expect(await w.moved([w.bank])).toMatchObject({ gone: [w.bank] });
    expect(await w.found(w.books)).toEqual(["Sparkasse"]);
  });

  it("attack: tried again in another tab, which knows nothing of the lost answer, it stays", async () => {
    const w = await ready();
    await loseAnswer(w);
    await w.other.pullVault(w.books);
    flush();
    const copy = w.other.entries().find((e) => e.vaultIdText === w.books)?.idText ?? "";
    expect((await w.other.purgeEntry(w.books, copy)).ok).toBe(true);
    expect(await w.other.moveEntries(w.buero, [w.bank], w.books)).toMatchObject({
      value: { gone: [w.bank] },
    });
    expect(await w.found(w.books)).toEqual(["Sparkasse"]);
  });
});

describe("an entry someone took out of the trash while it moved from there", () => {
  it("is named as being in both vaults", async () => {
    const w = await ready();
    await w.store.trashEntry(w.buero, w.bank);
    await w.other.pullVault(w.buero);
    await w.other.restoreEntry(w.buero, w.bank);
    expect(await w.moved([w.bank])).toMatchObject({ notDeleted: [w.bank], gone: [] });
    expect(await w.found(w.buero)).toContain("Sparkasse");
    expect(await w.found(w.books)).toEqual(["Sparkasse"]);
    expect(encodeBytes(serverOf(w, w.books).pull()[0]?.entryId as Uint8Array)).not.toBe(w.bank);
  });
});
