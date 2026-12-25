import { loginOf } from "@kennwort/client/entries/entries.ts";
import { newTries, saveTry } from "@kennwort/client/entries/save-tries.ts";
import type { EntryContent } from "@kennwort/core";
import { flush } from "solid-js";
import { expect, it, vi } from "vitest";
import { login, twoVaults } from "./entry-store-move.test-kit.ts";

// A save happens now or not at all (docs/plan.md, “Readable offline”: no queue): what was reported
// as failed is not stored later by itself, and a save whose answer was lost, tried again, is neither
// a second entry nor a conflict with itself. So the favorite and the extension's prompts save too.

const setup = async () => {
  const w = await twoVaults();
  /** The server stores the next push, and its answer gets lost */
  const loseAnswer = () => {
    const server = w.byVault.get(w.buero);
    if (!server) throw new Error("no server");
    const { push } = server;
    server.push = (record) => {
      server.push = push;
      push(record);
      throw new TypeError("Failed to fetch");
    };
  };
  const onServer = async () => (await w.open()).entries();
  return { ...w, loseAnswer, onServer };
};
/** Each try is some seconds later than the one before */
const withNew =
  (password: string, tries: { count: number }) => (from: EntryContent | undefined) => {
    if (!from) throw new Error("no content");
    const old = from.fields.find((f) => f.id === "password")?.value ?? "";
    const fields = from.fields.map((f) => (f.id === "password" ? { ...f, value: password } : f));
    tries.count += 5;
    const replaced = { fieldId: "password", value: old, replacedAt: 1_900_000_000 + tries.count };
    const history = old === password ? from.history : [replaced];
    return { ...from, fields, history };
  };

it("a login that could not be saved, saved again once online, is there once", async () => {
  const w = await setup();
  w.down.add(w.buero);
  expect((await w.store.save(w.buero, login("Neu"))).ok).toBe(false);
  w.down.clear();
  expect((await w.store.save(w.buero, login("Neu"))).ok).toBe(true);
  expect((await w.onServer()).filter((e) => e.content.title === "Neu")).toHaveLength(1);
});

it("a change that was reported as failed does not go out with another save", async () => {
  const w = await setup();
  w.down.add(w.buero);
  const plain = { ...login("Sparkasse"), favorite: false };
  expect((await w.store.save(w.buero, plain, w.bank)).ok).toBe(false);
  w.down.clear();
  expect((await w.store.save(w.buero, login("Anderes"))).ok).toBe(true);
  expect((await w.onServer()).find((e) => e.idText === w.bank)?.content.favorite).toBe(true);
});

it("a new entry whose answer was lost, tried again, is there once", async () => {
  const w = await setup();
  const tries = newTries();
  const save = () => saveTry(w.store, tries, w.buero, undefined, () => login("Neu"));
  w.loseAnswer();
  expect((await save()).saved).toMatchObject({ ok: false, error: "unreachable" });
  expect((await save()).saved.ok).toBe(true);
  const found = (await w.onServer()).filter((e) => e.content.title === "Neu");
  expect(found.map((e) => e.content)).toEqual([login("Neu")]);
});

it("a new password whose answer was lost, tried again, is no conflict with itself", async () => {
  const w = await setup();
  const opened = w.store.entries().find((e) => e.idText === w.bank);
  const tries = newTries();
  const make = withNew("Neu-2028!", { count: 0 });
  const save = () => saveTry(w.store, tries, w.buero, opened, make);
  w.loseAnswer();
  expect((await save()).saved.ok).toBe(false);
  await w.store.pullVault(w.buero);
  expect((await save()).saved.ok).toBe(true);
  const now = (await w.onServer()).find((e) => e.idText === w.bank)?.content;
  expect(now && loginOf(now).password).toBe("Neu-2028!");
  expect(now?.history.map((h) => h.value)).toEqual(["Neu-2027!"]);
});

/** Each push to Büro waits until it is told how it ends: it arrives, or it never does */
const heldPushes = (w: Awaited<ReturnType<typeof setup>>) => {
  const server = w.byVault.get(w.buero);
  if (!server) throw new Error("no server");
  const { push } = server;
  const gates: PromiseWithResolvers<"ok" | "fail">[] = [];
  server.push = (async (record: Parameters<typeof push>[0]) => {
    const gate = Promise.withResolvers<"ok" | "fail">();
    gates.push(gate);
    if ((await gate.promise) === "fail") throw new TypeError("Failed to fetch");
    return push(record);
  }) as unknown as typeof push;
  const sent = (count: number) => vi.waitFor(() => expect(gates.length).toBe(count));
  const end = (index: number, how: "ok" | "fail") => gates[index]?.resolve(how);
  const release = () => {
    server.push = push;
    for (const gate of gates) gate.resolve("ok");
  };
  return { sent, end, release };
};

it.each(["fail", "ok"] as const)(
  "a form's save beside a favorite that ends with %s",
  async (how) => {
    const w = await setup();
    const opened = w.store.entries().find((e) => e.idText === w.bank);
    const pushes = heldPushes(w);
    const favorite = w.store.save(w.buero, { ...login("Sparkasse"), favorite: false }, w.bank);
    await pushes.sent(1);
    const form = w.store.save(w.buero, login("Neu"), w.bank, opened);
    await pushes.sent(2);
    pushes.end(0, how);
    expect((await favorite).ok).toBe(how === "ok");
    pushes.release();
    expect((await form).ok).toBe(true);
    // Only what was told as saved is there: the failed favorite did not go along with the form
    const now = (await w.onServer()).find((e) => e.idText === w.bank)?.content;
    expect([now?.title, now?.favorite]).toEqual(["Neu", how === "fail"]);
  },
);

it("a write that never ends holds back no other one, of the same entry neither", async () => {
  const w = await setup();
  const pushes = heldPushes(w);
  void w.store.save(w.buero, { ...login("Sparkasse"), favorite: false }, w.bank);
  await pushes.sent(1);
  const form = w.store.save(w.buero, login("Neu"), w.bank);
  await pushes.sent(2);
  pushes.end(1, "ok");
  expect((await form).ok).toBe(true);
});

it("a change that fails while its entry moves leaves it in the new vault only", async () => {
  const w = await setup();
  const pushes = heldPushes(w);
  const change = w.store.save(w.buero, login("Neu"), w.bank);
  await pushes.sent(1);
  await w.store.pullVault(w.books);
  const target = w.holdNextPush(w.books);
  const moving = w.store.moveEntries(w.buero, [w.bank], w.books);
  await target.sent;
  pushes.end(0, "fail");
  expect((await change).ok).toBe(false);
  pushes.release();
  target.release();
  expect(await moving).toMatchObject({ ok: true, value: { notDeleted: [], gone: [] } });
  const fresh = await w.open();
  expect(w.inVault(fresh, w.books)).toEqual(["Sparkasse"]);
  expect(w.inVault(fresh, w.buero)).toEqual(["Großhandel Portal", "Telekom"]);
});

it("a colleague's new password stays, the own one is kept, and saved anew it counts", async () => {
  const w = await setup();
  const colleague = await w.open();
  const stored = () => w.store.entries().find((e) => e.idText === w.bank);
  const opened = stored();
  const anna = withNew("Anna-2028!", { count: 0 })(opened?.content);
  expect((await colleague.save(w.buero, anna, w.bank)).ok).toBe(true);
  const make = withNew("Jonas-2028!", { count: 1 });
  const first = await saveTry(w.store, newTries(), w.buero, opened, make);
  expect(first.saved.ok && loginOf(first.saved.content).password).toBe("Anna-2028!");
  expect(first.saved.ok && first.saved.content.history.map((h) => h.value)).toContain(
    "Jonas-2028!",
  );
  flush();
  const second = await saveTry(w.store, newTries(), w.buero, stored(), make);
  expect(second.saved.ok && loginOf(second.saved.content).password).toBe("Jonas-2028!");
});

it("undoing a deletion without the server leaves the entries in the trash, also after another save", async () => {
  const w = await setup();
  const both = [w.bank, w.telekom];
  expect(await w.store.trashEntries(w.buero, both)).toMatchObject({ value: { done: both } });
  w.down.add(w.buero);
  expect(await w.store.restoreEntries(w.buero, both)).toEqual({ ok: false, error: "unreachable" });
  w.down.clear();
  expect((await w.store.save(w.buero, login("Anderes"))).ok).toBe(true);
  expect(w.inVault(await w.open(), w.buero)).toEqual(["Anderes", "Großhandel Portal"]);
  expect(await w.store.restoreEntries(w.buero, both)).toMatchObject({ value: { done: both } });
  expect(w.inVault(await w.open(), w.buero)).toContain("Sparkasse");
});
