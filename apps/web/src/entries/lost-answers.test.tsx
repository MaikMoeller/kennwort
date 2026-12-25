import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { passkey } from "./entry-store-move.test-kit.ts";
import {
  closeForm,
  formOpen,
  type Open,
  router,
  valueIn,
  withValues,
} from "./open-form.test-kit.tsx";

afterEach(closeForm);

/** A save the server stored, while its answer got lost on the way */
const saveUnanswered = async (f: Open) => {
  f.net.lost = true;
  await f.save();
  expect(f.isOpen()).toBe(true);
  f.net.lost = false;
};
const secrets = (content: { history: { value: string }[] } | undefined) =>
  content?.history.map((h) => h.value);

// Issue #321: the server stored the form's save, but its answer got lost, and the person saves again
describe("saving again after the answer was lost", () => {
  it("adds nothing twice and reports no conflict with oneself", async () => {
    const f = await formOpen();
    f.type("alt-1", "neu-2");
    f.net.lost = true;
    await f.save();
    expect(f.isOpen()).toBe(true);
    f.net.lost = false;
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await f.pullHere();
    await f.save();
    const now = await f.stored();
    expect(valueIn(now, "password")).toBe("neu-2");
    expect(now?.history.map((h) => h.value)).toEqual(["alt-1"]);
    expect(f.notice()).toBe("");
    expect(f.isOpen()).toBe(false);
  });
});

describe.each([
  ["heard of before", (f: Open) => f.pullHere()],
  ["met only by the save", async () => {}],
])("a save without an answer, %s,", (_, arrive) => {
  it("is what a value taken back replaces", async () => {
    const f = await formOpen();
    f.type("alt-1", "vertippt");
    f.type("admin", "falsch");
    await saveUnanswered(f);
    await arrive(f);
    f.type("vertippt", "alt-1");
    f.type("falsch", "admin");
    await f.save();
    const now = await f.stored();
    expect([valueIn(now, "password"), valueIn(now, "username")]).toEqual(["alt-1", "admin"]);
    expect(f.notice()).toBe("");
    expect(f.isOpen()).toBe(false);
  });

  it("is what another value replaces, after several saves too", async () => {
    const f = await formOpen();
    f.type("alt-1", "eins");
    await saveUnanswered(f);
    f.type("eins", "zwei");
    await saveUnanswered(f);
    // This one never reached the server: the next save starts from the one before
    f.type("zwei", "drei");
    f.net.down = true;
    await f.save();
    f.net.down = false;
    await arrive(f);
    f.type("drei", "richtig");
    await f.save();
    const now = await f.stored();
    expect(valueIn(now, "password")).toBe("richtig");
    expect(secrets(now)).toEqual(["alt-1", "eins", "zwei"]);
    expect(f.notice()).toBe("");
  });

  it("does not hide what a colleague saved before and after it", async () => {
    const f = await formOpen();
    await f.colleague(withValues({ "c-note": "Dach" }));
    f.type("alt-1", "vertippt");
    f.type("admin", "falsch");
    await saveUnanswered(f);
    const between = await f.stored();
    if (!between) throw new Error("no entry");
    const fields = between.fields.map((x) => (x.id === "username" ? { ...x, value: "root" } : x));
    await f.colleague({ ...between, fields });
    await arrive(f);
    f.type("vertippt", "richtig");
    f.type("falsch", "admin");
    await f.save();
    const now = await f.stored();
    expect(["c-note", "password", "username"].map((id) => valueIn(now, id))).toEqual([
      "Dach",
      "richtig",
      "root",
    ]);
    expect(f.notice()).toContain("Benutzername: admin");
    expect(f.notice()).not.toContain("Passwort");
  });

  it("is not one a colleague saved with the same value", async () => {
    const f = await formOpen();
    f.type("alt-1", "gleich");
    f.net.down = true;
    await f.save();
    f.net.down = false;
    await f.colleague(withValues({ password: "gleich" }));
    await arrive(f);
    f.type("gleich", "anders");
    await f.save();
    const now = await f.stored();
    expect(valueIn(now, "password")).toBe("gleich");
    expect(secrets(now)).toContain("anders");
    expect(f.notice()).toContain("Passwort");
  });
});

it("a save that arrives only while the next one is on its way is told, never passed over", async () => {
  const f = await formOpen();
  f.type("alt-1", "vertippt");
  f.net.late = true;
  await f.save();
  f.net.late = false;
  f.type("vertippt", "alt-1");
  await f.save();
  const now = await f.stored();
  expect(valueIn(now, "password")).toBe("vertippt");
  expect(secrets(now)).toContain("alt-1");
  expect(f.notice()).toContain("Passwort");
});

it("a new entry saved again after its answer was lost is one entry, as typed last", async () => {
  const f = await formOpen();
  f.entries.startNew();
  flush();
  f.type("", "Neu");
  await saveUnanswered(f);
  f.type("Neu", "Neuer");
  await f.save();
  expect(f.isOpen()).toBe(false);
  expect(f.notice()).toBe("");
  await f.stored();
  expect(f.other.entries().map((e) => e.content.title)).toEqual(["Router", "Neuer"]);
});

it("a favorite that failed above a colleague's version the form has not seen resets nothing", async () => {
  const f = await formOpen();
  await f.colleague(withValues({ "c-note": "Dach", username: "root" }));
  await f.pullHere();
  const [entry] = f.entries.entries();
  if (!entry) throw new Error("no entry");
  f.net.down = true;
  expect((await f.entries.toggleFavorite(entry)).ok).toBe(false);
  f.net.down = false;
  f.type("alt-1", "vertippt");
  await saveUnanswered(f);
  f.type("vertippt", "richtig");
  await f.save();
  const now = await f.stored();
  expect(["c-note", "username", "password"].map((id) => valueIn(now, id))).toEqual([
    "Dach",
    "root",
    "richtig",
  ]);
  expect(now?.favorite).toBe(false);
  expect(f.notice()).toBe("");
});

it("a favorite that failed does not go along with the form, saved again or not", async () => {
  const f = await formOpen();
  const [entry] = f.entries.entries();
  if (!entry) throw new Error("no entry");
  f.net.down = true;
  expect((await f.entries.toggleFavorite(entry)).ok).toBe(false);
  f.net.down = false;
  await f.colleague(withValues({ "c-note": "Dach" }));
  await f.pullHere();
  f.type("alt-1", "vertippt");
  await saveUnanswered(f);
  f.type("vertippt", "richtig");
  await f.save();
  const now = await f.stored();
  expect(now?.favorite).toBe(false);
  expect([valueIn(now, "password"), valueIn(now, "c-note")]).toEqual(["richtig", "Dach"]);
  expect(f.notice()).toBe("");
});

describe("while the form is open", () => {
  it("a new vault key changes nothing of what is saved, a lost answer included", async () => {
    const f = await formOpen();
    f.type("alt-1", "vertippt");
    await saveUnanswered(f);
    await f.rotate();
    f.type("vertippt", "richtig");
    await f.save();
    expect(f.error()).toBe("");
    expect(valueIn(await f.stored(), "password")).toBe("richtig");
    expect(f.notice()).toBe("");
  });

  it("a colleague's change to a passkey's entry leaves its key as it is", async () => {
    const f = await formOpen(passkey);
    await f.colleague({ ...passkey, tags: ["Portal"] });
    f.type(passkey.title, "Portal neu");
    await f.save();
    const now = await f.stored();
    expect(now).toEqual({ ...passkey, title: "Portal neu", tags: ["Portal"] });
    expect(f.notice()).toBe("");
  });

  it("an entry moved to another vault is not written back to the old one", async () => {
    const f = await formOpen();
    const moved = await f.other.moveEntries(f.vault, [f.id], f.books);
    expect(moved.ok && moved.value.moved).toHaveLength(1);
    f.type("Router", "Router Lager");
    await f.save();
    expect(f.isOpen()).toBe(true);
    expect(f.error()).toContain("Der Eintrag wurde gelöscht oder verschoben");
    const there = f.other.entries().map((e) => [e.vaultIdText, e.content.title]);
    expect(there).toEqual([[f.books, router.title]]);
  });
});

it("a favorite whose answer was lost comes up by itself, and a second click takes it back", async () => {
  const f = await formOpen();
  const shown = () => {
    flush();
    const [entry] = f.entries.entries();
    if (!entry) throw new Error("no entry");
    return entry;
  };
  const click = async () => (await f.entries.toggleFavorite(shown())).ok;
  f.net.lost = true;
  expect(await click()).toBe(false);
  f.net.lost = false;
  await vi.waitFor(() => expect(shown().favorite).toBe(true));
  expect((await f.stored())?.favorite).toBe(true);
  expect(await click()).toBe(true);
  const now = await f.stored();
  expect([now?.favorite, now?.history]).toEqual([false, []]);
});
