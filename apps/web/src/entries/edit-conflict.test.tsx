import { attachFile } from "@kennwort/core";
import { flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import { lostIn } from "./edit-conflict.tsx";
import {
  added,
  closeForm,
  type Field,
  formOpen,
  type Open,
  router,
  TOTP,
  valueIn,
  withValues,
} from "./open-form.test-kit.tsx";

afterEach(closeForm);

describe.each([
  ["before the save, over the live channel", (f: Open) => f.pullHere()],
  ["only with the save", async () => {}],
])("a colleague's change that arrives %s", (_, arrive) => {
  it("stays where the person changed something else", async () => {
    const f = await formOpen();
    const file = attachFile(
      { name: "Plan.pdf", type: "application/pdf", bytes: new Uint8Array(3) },
      { vaultId: new Uint8Array(16), entryId: new Uint8Array(16) },
    );
    if (!file.ok) throw new Error(file.error);
    const pin: Field = { id: "c-pin", name: "PIN", value: "4711", kind: "text" };
    const totp: Field = { id: "totp", name: "One-time code", value: TOTP, kind: "totp" };
    const theirs = withValues(
      { username: "root", password: "neu-2", "c-note": "Dach" },
      { tags: ["Büro", "Netz"], favorite: true },
    );
    await f.colleague(added(theirs, pin, totp, file.value.field));
    await arrive(f);
    f.type("Router", "Router Lager");
    await f.save();
    const now = await f.stored();
    expect(now).toEqual({
      ...added(theirs, pin, totp, file.value.field),
      title: "Router Lager",
      history: [],
    });
    expect(f.isOpen()).toBe(false);
    expect(f.notice()).toBe("");
  });

  it("wins on the same field; the person's value is kept and the app says where", async () => {
    const f = await formOpen();
    await f.colleague(
      withValues({ username: "root", password: "anna", "c-note": "Dach" }, { title: "Router A" }),
    );
    await arrive(f);
    f.type("Router", "Router J");
    f.type("admin", "jonas");
    f.type("alt-1", "jonas-geheim");
    f.type("Keller", "Halle");
    await f.save();
    const now = await f.stored();
    expect(now?.title).toBe("Router A");
    expect(["username", "password", "c-note"].map((id) => valueIn(now, id))).toEqual([
      "root",
      "anna",
      "Dach",
    ]);
    const kept = now?.history.map((h) => [h.fieldId, h.value]);
    for (const item of [
      ["title", "Router J"],
      ["username", "jonas"],
      ["password", "jonas-geheim"],
      ["c-note", "Halle"],
    ])
      expect(kept).toContainEqual(item);
    expect(f.isOpen()).toBe(false);
    expect(f.notice()).toContain("Jemand anderes hat gleichzeitig dasselbe geändert");
    expect(f.notice()).toContain("Titel: Router J");
    expect(f.notice()).toContain("Benutzername: jonas");
    expect(f.notice()).toContain("Hinweis: Halle");
    expect(f.notice()).toContain("Passwort: Dein Wert steht unter „Frühere Passwörter“.");
    expect(f.notice()).not.toContain("jonas-geheim");
    [...f.root.querySelectorAll("button")].find((b) => b.textContent === "Verstanden")?.click();
    flush();
    expect(f.notice()).toBe("");
  });

  it("does not bring back an entry deleted for good, and keeps what was typed", async () => {
    const f = await formOpen();
    await f.other.trashEntry(f.vault, f.id);
    expect((await f.other.purgeEntry(f.vault, f.id)).ok).toBe(true);
    await arrive(f);
    f.type("Router", "Router Lager");
    await f.save();
    expect(await f.stored()).toBeUndefined();
    expect(f.isOpen()).toBe(true);
    expect(f.error()).toContain("Der Eintrag wurde gelöscht oder verschoben");
  });

  it("keeps the form open when the entry went into the trash", async () => {
    const f = await formOpen();
    expect((await f.other.trashEntry(f.vault, f.id)).ok).toBe(true);
    await arrive(f);
    f.type("Router", "Router Lager");
    await f.save();
    expect(await f.stored()).toBeUndefined();
    expect(f.isOpen()).toBe(true);
    expect(f.error()).toContain("Der Eintrag wurde gelöscht oder verschoben");
  });
});

describe("lostIn", () => {
  const withCode = (value: string) =>
    added(router, { id: "totp", name: "Einmalcode", value, kind: "totp" });
  it("never shows the key of a one-time code, and says it was not taken over", () => {
    expect(lostIn([withCode("A")], withCode("B"), withCode("C"))).toEqual([
      { name: "Einmalcode", at: "code" },
    ]);
  });

  it("names a value that stays beside the other as a field of its own", () => {
    const own = (id: string, name: string): Field => ({ id, name, value: "1", kind: "text" });
    const saved = added(router, own("c-1", "Anna"), own("c-1~5", "Jonas"));
    expect(
      lostIn([added(router, own("c-1", "x"))], added(router, own("c-1", "Jonas")), saved),
    ).toEqual([{ name: "Jonas", at: "beside" }]);
  });

  it("says nothing of what was left alone, cleared or taken as it is", () => {
    expect(lostIn([router], router, withValues({ username: "root" }))).toEqual([]);
    expect(
      lostIn([router], withValues({ username: "" }), withValues({ username: "root" })),
    ).toEqual([]);
    const mine = withValues({ username: "jonas" });
    expect(lostIn([router], mine, mine)).toEqual([]);
  });
});
