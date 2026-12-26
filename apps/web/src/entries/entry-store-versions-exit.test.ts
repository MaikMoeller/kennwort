import { encodeBytes } from "@kennwort/core";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { sparkasseLogin } from "../shares/shares.test-kit.ts";
import { annaInBuero } from "../vaults/exit.test-kit.ts";
import { exitVault } from "../vaults/exit.ts";

// Issue 194 and P-11: a restored version brings back secrets someone who left could read, so they
// are marked "to change" for that person again, though the change in between had cleared the mark

const password = (content: { fields: { id: string; value: string }[] }) =>
  content.fields.find((f) => f.id === "password")?.value;

/** The seal the history shows for a version, as the dialog hands it back */
const sealOf = async (w: Awaited<ReturnType<typeof annaInBuero>>, version: number) => {
  const listed = await w.store.history(w.vault.idText, w.entryIdText);
  return (listed.ok && listed.value.versions.find((v) => v.version === version)?.seal) || "none";
};

describe("restoring a version someone who left could read", () => {
  it("marks its secrets for them again", async () => {
    const w = await annaInBuero();
    const anna = encodeBytes(w.anna.account.accountId);
    await exitVault(w.deps, w.exits, w.vaultOf(), w.loaded.trust, [w.anna.account.accountId]);
    flush();
    const shown = () => w.store.entries().find((e) => e.idText === w.entryIdText);
    // The rotation wrote the entry anew (version 2) and marked what Anna read
    expect(shown()?.content.toChange?.map((m) => m.account)).toEqual([anna]);
    const original = password(sparkasseLogin);
    const changed = {
      ...sparkasseLogin,
      fields: sparkasseLogin.fields.map((f) =>
        f.id === "password" ? { ...f, value: "Neu-2027!" } : f,
      ),
    };
    expect((await w.store.save(w.vault.idText, changed, w.entryIdText)).ok).toBe(true);
    flush();
    // A new password was never read by Anna: no mark left
    expect(shown()?.content.toChange).toBeUndefined();

    // Version 1 lies in the epoch Anna held the key of: its password is hers again
    expect(
      await w.store.restoreVersion(w.vault.idText, w.entryIdText, 1, await sealOf(w, 1)),
    ).toEqual({
      ok: true,
      value: w.entryIdText,
    });
    flush();
    expect(password(shown()?.content ?? changed)).toBe(original);
    expect(shown()?.content.toChange).toEqual([
      { account: anna, at: expect.any(Number), fields: ["password"] },
    ]);
    // Seconds, as P-11 marks count: a real time, not 0 and not milliseconds
    expect(shown()?.content.toChange?.[0]?.at).toBeGreaterThan(1_000_000_000);
    expect(shown()?.content.toChange?.[0]?.at).toBeLessThan(10_000_000_000);
  });

  it("marks them again for a version the exit itself sealed under the new key", async () => {
    const w = await annaInBuero();
    const anna = encodeBytes(w.anna.account.accountId);
    await exitVault(w.deps, w.exits, w.vaultOf(), w.loaded.trust, [w.anna.account.accountId]);
    flush();
    const shown = () => w.store.entries().find((e) => e.idText === w.entryIdText);
    // Version 2 is the rotation's: the password Anna read, sealed under the key she never held
    const original = password(sparkasseLogin);
    expect(shown()?.content.toChange?.map((m) => m.account)).toEqual([anna]);
    const exitAt = shown()?.content.toChange?.[0]?.at;
    const changed = {
      ...sparkasseLogin,
      fields: sparkasseLogin.fields.map((f) =>
        f.id === "password" ? { ...f, value: "Neu-2027!" } : f,
      ),
    };
    expect((await w.store.save(w.vault.idText, changed, w.entryIdText)).ok).toBe(true);
    flush();
    expect(shown()?.content.toChange).toBeUndefined();

    expect(
      await w.store.restoreVersion(w.vault.idText, w.entryIdText, 2, await sealOf(w, 2)),
    ).toEqual({
      ok: true,
      value: w.entryIdText,
    });
    flush();
    // Anna read this password before she left: it is hers again, whichever key sealed the version,
    // and the mark keeps the time of her exit
    expect(password(shown()?.content ?? changed)).toBe(original);
    expect(exitAt).toEqual(expect.any(Number));
    expect(shown()?.content.toChange).toEqual([
      { account: anna, at: exitAt, fields: ["password"] },
    ]);
  });
});
