import type { Loaded } from "@kennwort/client/vaults/vaults.ts";
import { createRoot, createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it } from "vitest";
import type { Navigation } from "../navigation.ts";
import type { Route } from "../routes.ts";
import { createVaultPick } from "./vault-pane.tsx";

// #274: adding someone to a vault must never happen in another one than the address or the screen named
const loaded = (vaults: string[], rest: Partial<Record<"refused" | "deleted", string[]>> = {}) =>
  ({
    vaults: vaults.map((idText) => ({ idText })),
    refused: (rest.refused ?? []).map((idText) => ({
      idText,
      error: idText === "late" ? "expired" : "unreachable",
    })),
    deleted: (rest.deleted ?? []).map((idText) => ({ idText })),
  }) as unknown as Loaded;

let dispose = () => {};
afterEach(() => dispose());

const pickOf = (first: Loaded, vault?: string) => {
  const [ready, setReady] = createSignal(first, { ownedWrite: true });
  const [route, setRoute] = createSignal<Route>(
    vault ? { page: "vaults", vault } : { page: "vaults" },
  );
  const pick = createRoot((end) => {
    dispose = end;
    return createVaultPick({
      nav: { route } as unknown as Navigation,
      get ready() {
        return ready();
      },
      personalId: "own",
    });
  });
  const at = () => [pick.activeId(), pick.active()?.idText, pick.closed()];
  return { at, setReady, setRoute };
};

describe("which vault the page shows", () => {
  it("takes the first shared one only without an ID in the address", () => {
    expect(pickOf(loaded(["own", "a", "b"])).at()).toEqual(["a", "a", undefined]);
    expect(pickOf(loaded(["own", "a", "b"]), "b").at()).toEqual(["b", "b", undefined]);
    expect(pickOf(loaded(["own"])).at()).toEqual(["own", "own", undefined]);
  });

  it("shows no other vault for one that is deleted or could not be opened", () => {
    const vaults = ["own", "a"];
    expect(pickOf(loaded(vaults, { deleted: ["x"] }), "x").at()).toEqual(["x", undefined, "gone"]);
    expect(pickOf(loaded(vaults, { refused: ["x"] }), "x").at()).toEqual([
      "x",
      undefined,
      "closed",
    ]);
  });

  it("says that access is gone when the vault is neither there nor deleted nor refused", () => {
    const { at, setReady } = pickOf(loaded(["own", "a", "b"]));
    setReady(loaded(["own", "b"]));
    flush();
    expect(at()).toEqual(["a", undefined, "revoked"]);
    expect(pickOf(loaded(["own"], { refused: ["late"] }), "late").at()[2]).toBe("revoked");
  });

  it("stays with the vault it showed without an ID, also once that is gone", () => {
    const { at, setReady, setRoute } = pickOf(loaded(["own", "a", "b"]));
    expect(at()).toEqual(["a", "a", undefined]);
    // Another one comes first now: the one on screen stays
    setReady(loaded(["own", "0", "a", "b"]));
    flush();
    expect(at()).toEqual(["a", "a", undefined]);
    setReady(loaded(["own", "b"], { deleted: ["a"] }));
    flush();
    expect(at()).toEqual(["a", undefined, "gone"]);
    // A choice, and the way back to all vaults, start anew
    setRoute({ page: "vaults", vault: "a" });
    flush();
    setRoute({ page: "vaults" });
    flush();
    expect(at()).toEqual(["b", "b", undefined]);
  });
});
