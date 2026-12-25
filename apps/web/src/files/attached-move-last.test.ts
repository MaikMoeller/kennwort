import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { carrier, filesIn, found, manyFiles, move } from "./attached-move.test-kit.ts";
import type { Office } from "./files.test-kit.ts";

// #195: someone deletes the old entry for good while this device moves it, and then the move fails.
// What this device holds may be all that is left: it is never given up while the person can still
// do something, and what they are told is only what the server confirmed.

type Moved = Awaited<ReturnType<typeof move>>;
const EVERYTHING = "Kupfer-17!";
/** The entries in the target that have the password, in the list or the trash */
const wholeIn = async (o: Office) => {
  const { entries, trashed } = await found(o);
  return [...entries, ...trashed].filter(
    (e) => e.vault === o.books && e.content.fields.some((field) => field.value === EVERYTHING),
  );
};
const again = (moved: Moved) => {
  const [left] = moved.filesLeft ?? [];
  if (left?.error !== "last" || !left.again) throw new Error(`no way back: ${left?.error}`);
  return left.again();
};
/** Before request `at` the old entry is deleted for good; `then` is told of every later request */
const deletedAt = async (
  count: number,
  at: number,
  then: (o: Office, request: number) => void | Promise<void>,
) => {
  const { o } = await manyFiles(count);
  const colleague = await o.open();
  flush();
  const seen = { requests: 0, inside: false };
  o.state.meanwhile = async () => {
    if (seen.inside) return;
    const request = seen.requests++;
    seen.inside = true;
    if (request === at) expect((await colleague.purgeEntry(o.buero, o.entryId)).ok).toBe(true);
    if (request > at) await then(o, request);
    seen.inside = false;
  };
  const done = () => {
    o.state.meanwhile = undefined;
    o.state.down = false;
  };
  return { o, colleague, seen, done };
};

describe("the last of an entry, when the network goes after someone deleted the old one", () => {
  // From the check of the old entry on, after the last file: two files, or a full upload round
  it.each([
    ["for good, 2 files", 2, 1, "stays"],
    ["for good, 11 files", 11, 28, "stays"],
    ["once, 2 files", 2, 1, "once"],
    ["once, 11 files", 11, 28, "once"],
  ])(
    "is in the target if that is said, or can be tried again: %s",
    { timeout: 120_000 },
    async (_name, count, first, kind) => {
      const tried = { again: 0, gone: 0 };
      for (const at of Array.from({ length: 16 }, (_, n) => first + n))
        for (const later of [1, 2, 3, 4, 5, 7]) {
          const w = await deletedAt(count, at, (o, request) => {
            o.state.down = kind === "stays" ? request >= at + later : request === at + later;
          });
          const moved = await move(w.o, carrier(w.o));
          w.done();
          const where = `${at}/${later}`;
          if (w.seen.requests <= at + later) continue;
          if (moved.filesLeft?.[0]?.again) {
            tried.again++;
            const second = await again(moved);
            expect([second.moved.length, second.gone.length], where).toEqual([1, 1]);
            expect(await wholeIn(w.o), where).toHaveLength(1);
            const [there] = await wholeIn(w.o);
            expect(there?.id, where).toBe(second.moved[0]?.to);
          } else if (moved.gone.length > 0) {
            tried.gone++;
            expect(await wholeIn(w.o), where).toHaveLength(1);
          }
          for (const entry of await wholeIn(w.o))
            for (const [name, text] of await filesIn(w.o, entry)) expect(text).toBe(`in ${name}`);
        }
      if (kind === "stays") expect(tried.again).toBeGreaterThan(0);
      else expect(tried.gone).toBeGreaterThan(0);
    },
  );
});

describe("the last of an entry, when the move ends otherwise", () => {
  it("waits for the person who ended the move, and arrives if they want", async () => {
    const stop = new AbortController();
    const w = await deletedAt(2, 1, () => stop.abort());
    const moved = await move(w.o, carrier(w.o, { signal: stop.signal }));
    w.done();
    expect(await wholeIn(w.o)).toEqual([]);
    expect(await again(moved)).toMatchObject({ gone: [w.o.entryId] });
    expect(await wholeIn(w.o)).toHaveLength(1);
  });

  it("waits while the target's key is due to change, and arrives after it", async () => {
    const w = await deletedAt(2, 1, async (o, request) => {
      if (request !== 2) return;
      const due = o.loaded.vaults.map((vault) =>
        vault.idText === o.books ? { ...vault, log: { ...vault.log, rotationDue: true } } : vault,
      );
      await o.store.load(due, o.loaded.trust);
    });
    const moved = await move(w.o, carrier(w.o));
    w.done();
    expect(await wholeIn(w.o)).toEqual([]);
    const still = await again(moved);
    expect(still).toMatchObject({ moved: [], notMoved: [w.o.entryId] });
    await w.o.store.load(w.o.loaded.vaults, w.o.loaded.trust);
    expect(await again(still)).toMatchObject({ gone: [w.o.entryId] });
    expect(await wholeIn(w.o)).toHaveLength(1);
  });

  it("does not claim to be anywhere when the app locks, and writes nothing", async () => {
    const lock = { on: false };
    const w = await deletedAt(2, 1, () => {
      lock.on = true;
    });
    const opened = w.o.session.opened;
    Object.assign(w.o.session, { opened: () => (lock.on ? undefined : opened()) });
    const moved = await move(w.o, carrier(w.o));
    w.done();
    Object.assign(w.o.session, { opened });
    expect(moved).toMatchObject({ moved: [], gone: [], notMoved: [w.o.entryId] });
    expect(await wholeIn(w.o)).toEqual([]);
  });

  it("arrives as a new entry when someone deleted what lay in the target's trash", async () => {
    const { o } = await manyFiles(11);
    const colleague = await o.open();
    flush();
    const base = carrier(o);
    const moved = await move(o, {
      ...base,
      carry: async (field, ...rest) => {
        if (field.name === "Foto 11.txt") {
          await colleague.pullVault(o.books);
          flush();
          const copy = colleague.trashed().find((e) => e.vaultIdText === o.books);
          expect((await colleague.purgeEntry(o.books, copy?.idText ?? "")).ok).toBe(true);
          expect((await colleague.purgeEntry(o.buero, o.entryId)).ok).toBe(true);
        }
        return base.carry(field, ...rest);
      },
    });
    expect(moved).toMatchObject({ gone: [o.entryId], withoutFiles: [o.entryId] });
    const there = await wholeIn(o);
    expect(there.map((e) => e.id)).toEqual(moved.moved.map((one) => one.to));
    expect(there).toHaveLength(1);
  });
});
