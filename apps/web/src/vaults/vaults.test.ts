import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { openState } from "@kennwort/core";
import { ed25519KeyPair } from "@kennwort/crypto";
import { describe, expect, it } from "vitest";
import { jonasWithVaults } from "./vaults.test-kit.ts";

// K-305 part 2: Jonas creates the vault "Büro" and his client checks what the server hands back
describe("newVault and loadVaults", () => {
  it("creates a vault Jonas manages and reads it back by its checked log", async () => {
    const { c, api } = await jonasWithVaults();
    const made = await newVault(api, c.session, "Büro");
    if (!made.ok) throw new Error(made.error);
    const loaded = await loadVaults(api, c.session);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.value.refused).toEqual([]);
    expect(loaded.value.vaults.map((v) => [v.idText, v.name, v.role])).toEqual([
      [made.value, "Büro", "manage"],
    ]);
  });

  it("creates no personal vault once the account locked while the server answered", async () => {
    const { c, api, store } = await jonasWithVaults();
    const members = api.members;
    const locking = {
      ...api,
      members: async (token: string) => {
        c.session.lock();
        return members(token);
      },
    };
    expect(await newVault(locking, c.session, "Persönlich", true)).toEqual({
      ok: false,
      error: "locked",
    });
    expect(store.vaults.size).toBe(0);
  });

  it("remembers how far the log reached, in the account state on the server too", async () => {
    const { c, api, members } = await jonasWithVaults();
    const made = await newVault(api, c.session, "Büro");
    if (!made.ok) throw new Error(made.error);
    await loadVaults(api, c.session);
    // The genesis and the entry that binds the name
    expect(c.session.opened()?.state.logs[made.value]?.seq).toBe(1);
    const stored = await members.state.deps.keys("token-1");
    if (!stored) throw new Error("no state");
    const opened = c.session.opened();
    if (!opened) throw new Error("locked");
    const served = openState(
      opened.accountKey,
      opened.accountId,
      stored.stateCounter,
      stored.state,
    );
    expect(served.ok && served.value.logs[made.value]?.seq).toBe(1);
  });

  it("refuses a log the server cut back behind what this account saw (E-07)", async () => {
    const { c, api } = await jonasWithVaults();
    const made = await newVault(api, c.session, "Büro");
    if (!made.ok) throw new Error(made.error);
    await loadVaults(api, c.session);
    const cut = { ...api, vaultLog: async () => [] };
    const loaded = await loadVaults(cut, c.session);
    expect(loaded.ok && [loaded.value.vaults, loaded.value.refused]).toEqual([
      [],
      [{ idText: made.value, error: "empty" }],
    ]);
  });

  it("refuses a vault whose genesis no certified account signed", async () => {
    const { c, api, store } = await jonasWithVaults();
    const made = await newVault(api, c.session, "Büro");
    if (!made.ok) throw new Error(made.error);
    const vault = store.vaults.get(made.value);
    const genesis = vault?.entries[0];
    if (!vault || !genesis) throw new Error("no vault");
    vault.entries[0] = { ...genesis, signature: new Uint8Array(65).fill(1) };
    const loaded = await loadVaults(api, c.session);
    expect(loaded.ok && loaded.value.refused).toEqual([
      { idText: made.value, error: "bad-signature" },
    ]);
  });

  it("keeps a vault shut whose name the server moved in from another vault", async () => {
    const { c, api, store } = await jonasWithVaults();
    const buero = await newVault(api, c.session, "Büro");
    const lager = await newVault(api, c.session, "Lager");
    if (!buero.ok || !lager.ok) throw new Error("not made");
    const a = store.vaults.get(buero.value);
    const b = store.vaults.get(lager.value);
    if (!a || !b) throw new Error("no vault");
    a.name = b.name;
    const loaded = await loadVaults(api, c.session);
    const names = loaded.ok ? loaded.value.vaults.map((v) => [v.idText, v.name]) : [];
    // Not the name Büro's log binds (issue #177): refused, where it was nameless before
    expect(names).toEqual([[lager.value, "Lager"]]);
    expect(loaded.ok && loaded.value.refused).toEqual([
      { idText: buero.value, error: "name-rollback" },
    ]);
  });

  it("trusts nothing under a root key that is not the pinned one", async () => {
    const { c, api } = await jonasWithVaults();
    const lying = {
      ...api,
      company: async () => ({
        id: "weber",
        rootPublicKey: ed25519KeyPair().publicKey,
        policy: null,
        recoveryPublicKey: null,
      }),
    };
    expect(await loadVaults(lying, c.session)).toEqual({ ok: false, error: "untrusted" });
    expect(await newVault(lying, c.session, "Büro")).toEqual({ ok: false, error: "uncertified" });
  });

  it("says when the server does not answer", async () => {
    const { c, api } = await jonasWithVaults();
    expect(await loadVaults({ ...api, vaults: async () => undefined }, c.session)).toEqual({
      ok: false,
      error: "unreachable",
    });
    expect(
      await newVault({ ...api, newVault: async () => "failed" as const }, c.session, "Büro"),
    ).toEqual({
      ok: false,
      error: "unreachable",
    });
  });

  // #181
  it("says when the server's limit for vaults is reached", async () => {
    const { c, api } = await jonasWithVaults();
    expect(
      await newVault({ ...api, newVault: async () => "limit" as const }, c.session, "Büro"),
    ).toEqual({ ok: false, error: "limit" });
  });
});
