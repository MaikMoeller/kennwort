import type { FileCarrier } from "@kennwort/client/entries/move-files.ts";
import type { EntryContent } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import {
  attach,
  carrier,
  expectWhole,
  type Found,
  filesIn,
  found,
  manyFiles,
  move,
} from "./attached-move.test-kit.ts";
import { type Office, router } from "./files.test-kit.ts";

// #195: a move with more files than one upload round, disturbed before every single request in turn
// by the network and by a colleague. Whatever happens, the entry is whole in one of the vaults, no
// change of the colleague is lost, and what is left of it in the target the person is told
const COUNT = 11;
/** As many files, disturbed from this request on: uploads of the first round are alike */
type Phases = { count: number; from: number };
const MANY: Phases = { count: COUNT, from: 25 };
const FEW: Phases = { count: 2, from: 0 };
const NONE: Phases = { count: 0, from: 0 };
const password = (content: EntryContent) =>
  content.fields.find((field) => field.id === "password")?.value;

type Moved = Awaited<ReturnType<typeof move>>;
/** What must hold however a move ended */
const expectNothingLost = async (o: Office, names: string[], moved: Moved, at: string) => {
  const { entries, trashed } = await found(o);
  const all = [...entries, ...trashed];
  const isOld = (e: Found) => e.vault === o.buero;
  const [old, there] = [all.filter(isOld), all.filter((e) => !isOld(e))];
  const whole = moved.moved.length > 0 ? there : old;
  expect(whole.length, at).toBe(1);
  for (const entry of whole) await expectWhole(o, entry, names, at);
  if (moved.moved.length > 0) return { old, there };
  // The person hears of every copy, and where it is; one in the trash gives nothing away
  for (const copy of there) {
    const [told] = moved.filesLeft ?? [];
    expect(told?.copy?.id, at).toBe(copy.id);
    if (!trashed.includes(copy)) expect(told?.copy?.in, at).toBe("vault");
    if (!trashed.includes(copy) && password(copy.content) !== undefined) continue;
    const text = JSON.stringify(copy.content);
    for (const secret of ["Kupfer-17!", "Foto", '\\"key\\"'])
      expect(text, at).not.toContain(secret);
  }
  return { old, there };
};

function* numbersFrom(first: number): Generator<number> {
  yield first;
  yield* numbersFrom(first + 1);
}

/** One move for each request it makes, disturbed right before that one, until one is through */
const atEveryRequest = async (
  disturb: (o: Office, colleague: Office["store"], n: number) => Promise<void> | void,
  check: (o: Office, names: string[], moved: Moved, at: string) => Promise<unknown>,
  { count, from } = MANY,
) => {
  const every = { count: 0 };
  for (const n of numbersFrom(from)) {
    const { o, names } = await manyFiles(count);
    const colleague = await o.open();
    flush();
    const seen = { requests: 0, inside: false };
    o.state.meanwhile = async () => {
      if (seen.inside || seen.requests++ !== n) return;
      seen.inside = true;
      await disturb(o, colleague, n);
      seen.inside = false;
    };
    const moved = await move(o, carrier(o));
    o.state.meanwhile = undefined;
    o.state.lost = undefined;
    o.state.down = false;
    if (seen.requests <= n) break;
    every.count++;
    await check(o, names, moved, `request ${n}`);
  }
  expect(every.count).toBeGreaterThan(3);
};
/** The colleague's list is as new as the server's */
const fresh = async (o: Office, store: Office["store"]) => {
  const state = store.entries().length + store.trashed().length;
  await store.pullVault(o.books);
  await store.pullVault(o.buero);
  flush();
  return state;
};
const copyIn = (o: Office, store: Office["store"]) =>
  [...store.trashed(), ...store.entries()].find((e) => e.vaultIdText === o.books);

describe("a move of many files, disturbed at every request", () => {
  it.each([
    ["many", MANY],
    // The very first request fails the whole move before it begins
    ["few", { ...FEW, from: 1 }],
  ])(
    "loses nothing when the network goes, and comes back or not, with %s files",
    {
      timeout: 60_000,
    },
    async (_name, phases) => {
      await atEveryRequest(
        (o) => {
          o.state.down = true;
        },
        expectNothingLost,
        phases,
      );
      await atEveryRequest(
        (o) => {
          const once = { left: 1 };
          o.state.lost = () => once.left-- > 0;
        },
        expectNothingLost,
        phases,
      );
      await atEveryRequest(
        (o) => {
          o.state.lost = () => true;
        },
        expectNothingLost,
        phases,
      );
    },
  );

  it("loses nothing when a colleague deletes the copy for good", { timeout: 60_000 }, async () => {
    const hit = { count: 0 };
    await atEveryRequest(async (o, colleague) => {
      await fresh(o, colleague);
      const copy = copyIn(o, colleague);
      // An entry that has arrived may be deleted like any other: that is not the move's doing
      if (!copy || copy.content.trashedAt === undefined) return;
      expect((await colleague.purgeEntry(o.books, copy.idText)).ok).toBe(true);
      hit.count++;
    }, expectNothingLost);
    expect(hit.count).toBeGreaterThan(0);
  });

  it("loses nothing when a colleague takes the copy out of the trash", {
    timeout: 60_000,
  }, async () => {
    const hit = { count: 0 };
    await atEveryRequest(async (o, colleague) => {
      await fresh(o, colleague);
      const copy = copyIn(o, colleague);
      if (!copy || copy.content.trashedAt === undefined) return;
      expect((await colleague.restoreEntry(o.books, copy.idText)).ok).toBe(true);
      hit.count++;
    }, expectNothingLost);
    expect(hit.count).toBeGreaterThan(0);
  });

  it("keeps what a colleague writes to the old entry", { timeout: 60_000 }, async () => {
    const saved = new Set<Office>();
    await atEveryRequest(
      async (o, colleague) => {
        await fresh(o, colleague);
        const now = colleague.entries().find((e) => e.idText === o.entryId);
        if (!now) return;
        const change = { ...now.content, title: "Router Büro" };
        if ((await colleague.save(o.buero, change, o.entryId)).ok) saved.add(o);
      },
      async (o, names, moved, at) => {
        const { old } = await expectNothingLost(o, names, moved, at);
        if (saved.has(o))
          expect(
            old.map((e) => e.content.title),
            at,
          ).toEqual(["Router Büro"]);
      },
    );
    expect(saved.size).toBeGreaterThan(8);
  });
});

/** Whether the person hears that something of the entry may be in the target, or in both vaults */
const told = (moved: Moved) =>
  moved.filesLeft?.[0]?.copy !== undefined || moved.notDeleted.length + moved.gone.length > 0;

describe("a move whose old entry another device ends meanwhile", () => {
  it.each([
    ["few", FEW],
    ["no", NONE],
  ])(
    "names both when it moves it too, with %s files",
    {
      timeout: 60_000,
    },
    async (_name, phases) => {
      const both = { gone: 0 };
      await atEveryRequest(
        async (o, colleague) => {
          await fresh(o, colleague);
          await colleague.moveEntries(o.buero, [o.entryId], o.books, carrier(o));
        },
        async (o, names, moved, at) => {
          const { entries, trashed } = await found(o);
          const all = [...entries, ...trashed];
          expect(all.length, at).toBeGreaterThan(0);
          if (all.length > 1) expect(told(moved), at).toBe(true);
          both.gone += moved.gone.length;
          const whole = entries.filter((e) => password(e.content) !== undefined);
          // One of them has every file; the other says so if its own went with the old entry
          const kept = await Promise.all(whole.map((entry) => filesIn(o, entry)));
          const complete = kept.filter((all) => all.length === names.length);
          expect(complete.length, at).toBeGreaterThan(0);
          if (complete.length < kept.length) expect(moved.withoutFiles, at).toEqual([o.entryId]);
        },
        phases,
      );
      expect(both.gone).toBeGreaterThan(0);
    },
  );

  it.each([
    ["few", FEW],
    ["no", NONE],
  ])(
    "lets nothing deleted for good live on unnamed, with %s files",
    {
      timeout: 60_000,
    },
    async (_name, phases) => {
      const all = { gone: 0 };
      const deleted = new Set<Office>();
      await atEveryRequest(
        async (o, colleague) => {
          await fresh(o, colleague);
          if (!colleague.entries().some((e) => e.idText === o.entryId)) return;
          expect((await colleague.purgeEntry(o.buero, o.entryId)).ok).toBe(true);
          deleted.add(o);
        },
        async (o, _names, moved, at) => {
          const { entries, trashed } = await found(o);
          const left = entries.length + trashed.length;
          if (left > 0 && deleted.has(o)) expect(told(moved), at).toBe(true);
          all.gone += moved.gone.length;
        },
        phases,
      );
      expect(all.gone).toBeGreaterThan(0);
    },
  );
});

describe("a tombstone that may be this device's own", () => {
  it.each([2, 0])(
    "attack: never costs the only copy when its answer is lost or a conflict, with %i files",
    async (count) => {
      const conflict = async () => ({ ok: false as const, current: undefined });
      /** The app hears of its own tombstone over the live channel, not from the answer */
      const heard = (o: Office) => async () => {
        await o.store.pullVault(o.buero);
        throw new TypeError("Failed to fetch");
      };
      for (const instead of [() => conflict, heard]) {
        const { o, names } = await manyFiles(count);
        o.state.deleted = instead(o);
        const moved = await move(o, carrier(o));
        o.state.deleted = undefined;
        const { entries } = await found(o);
        expect(entries.map((e) => e.vault)).toEqual([o.books]);
        for (const entry of entries) await expectWhole(o, entry, names);
        expect([moved.moved.length, told(moved)]).toEqual([1, true]);
      }
    },
  );
});

describe("a move tried again after a lost answer", () => {
  it.each([2, 0])(
    "attack: keeps the only copy when the first was deleted, with %i files",
    async (count) => {
      const { o } = await manyFiles(count);
      const second = await o.open();
      o.state.deleted = async () => {
        throw new TypeError("Failed to fetch");
      };
      expect((await move(o, carrier(o))).notDeleted).toEqual([o.entryId]);
      o.state.deleted = undefined;
      const copy = copyIn(o, o.store)?.idText ?? "";
      expect((await o.store.purgeEntry(o.books, copy)).ok).toBe(true);
      // Once in the tab that lost the answer, once in one that knows nothing of it
      for (const store of [o.store, second]) {
        const again = await store.moveEntries(o.buero, [o.entryId], o.books, carrier(o));
        flush();
        if (!again.ok) throw new Error(again.error);
        expect(again.value.gone).toEqual([o.entryId]);
        // The files went with the old entry: that is said, and the password is there
        if (count > 0) expect(again.value.withoutFiles).toEqual([o.entryId]);
        const { entries } = await found(o);
        expect(entries.map((e) => [e.vault, password(e.content)])).toEqual([
          [o.books, "Kupfer-17!"],
        ]);
        await o.store.purgeEntry(o.books, entries[0]?.id ?? "");
      }
    },
  );
});

describe("a move of many files that ends early", () => {
  it("names the copy it could not take back", async () => {
    const { o, names } = await manyFiles(COUNT);
    const base = carrier(o);
    const files: FileCarrier = {
      ...base,
      carry: async (field, ...rest) => {
        if (field.name === "Foto 11.txt") o.state.down = true;
        return base.carry(field, ...rest);
      },
    };
    const moved = await move(o, files);
    o.state.down = false;
    const { there } = await expectNothingLost(o, names, moved, "Foto 11");
    expect(there).toHaveLength(1);
  });

  it("takes the entry as it is when its turn comes, not as it was when the move began", async () => {
    const { o } = await manyFiles(1);
    const second = await o.store.save(o.buero, { ...router, title: "Telekom" });
    if (!second.ok) throw new Error(second.error);
    await attach(o, "Vertrag.txt", o.buero, second.value);
    const colleague = await o.open();
    const base = carrier(o);
    const files: FileCarrier = {
      ...base,
      carry: async (field, ...rest) => {
        if (field.name === "Foto 1.txt")
          await colleague.save(o.buero, { ...router, title: "Telekom neu" }, second.value);
        return base.carry(field, ...rest);
      },
    };
    const moved = await move(o, files, [o.entryId, second.value]);
    const titles = (await found(o)).entries.map((e) => e.content.title);
    expect(titles).toContain("Telekom neu");
    expect(moved.moved.length + moved.notMoved.length).toBe(2);
  });
});
