import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { noAccessFor, vaultsPage } from "./app-pages.tsx";
import { createNavigation, type Navigation } from "./navigation.ts";
import type { VaultsShown } from "./vaults/vault-store.ts";

// The page itself is tested on its own and in e2e/vault-access.spec.ts; here it is what shows or not
vi.mock("./parts/parts.ts", () => ({ VaultsPage: () => <p>Tresorseite</p> }));

// #274: /vaults/<id>/access of a vault this account cannot open says so, like the vault's entries
type PageArgs = Parameters<typeof vaultsPage>;
const KNOWN = "AQEBAQEBAQEBAQEBAQEBAQ";
const UNKNOWN = "AgICAgICAgICAgICAgICAg";
const ready = {
  state: "ready",
  vaults: [],
  refused: [],
  people: [],
  deleted: [{ idText: KNOWN }],
} as unknown as VaultsShown;

let dispose = () => {};
let nav: Navigation | undefined;
afterEach(() => {
  dispose();
  nav?.dispose();
  document.body.innerHTML = "";
});

const open = (vault: string) => {
  setLocale("de", { reload: false });
  window.history.replaceState(null, "", `/vaults/${vault}/access`);
  nav = createNavigation(window);
  const [shown, setShown] = createSignal<VaultsShown>({ state: "loading" });
  const store = { shown, reload: async () => undefined };
  const props = { nav, api: {}, session: { opened: () => undefined } } as unknown as PageArgs[0];
  const page = vaultsPage(props, { store, exits: {} } as unknown as PageArgs[1], {
    possible: () => false,
    open: () => {},
  });
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => <>{page()}</>, root);
  flush();
  return { root, setShown };
};

describe("the address of a vault's people", () => {
  it.each([UNKNOWN, "kaputt"])(
    "says „Kein Zugriff“ for %s, once the vaults are loaded",
    async (id) => {
      const { root, setShown } = open(id);
      expect(root.textContent).toBe("Tresorseite");
      setShown(ready);
      flush();
      expect(root.querySelector("h1")?.textContent).toContain("Kein Zugriff");
      expect(root.textContent).not.toContain("Tresorseite");
    },
  );

  it("leaves a deleted vault to the page, which says so beside the list", () => {
    const { root, setShown } = open(KNOWN);
    setShown(ready);
    flush();
    expect(root.textContent).toBe("Tresorseite");
  });
});

describe("noAccessFor", () => {
  it("says for the entries of a deleted vault that it is gone, with the way to all vaults", () => {
    setLocale("de", { reload: false });
    window.history.replaceState(null, "", `/vaults/${KNOWN}`);
    nav = createNavigation(window);
    const args = [{ nav }, { shown: () => ready }, () => false] as unknown as Parameters<
      typeof noAccessFor
    >;
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <>{noAccessFor(...args)(KNOWN)}</>, root);
    flush();
    expect(root.querySelector("h1")?.textContent).toBe("Tresor gelöscht");
    expect(root.querySelector("a")?.getAttribute("href")).toBe("/vaults");
  });

  it.each([KNOWN, UNKNOWN])("leaves an open editor alone, with what was typed: %s", (id) => {
    const args = [{}, { shown: () => ready }, () => true] as unknown as Parameters<
      typeof noAccessFor
    >;
    expect(noAccessFor(...args)(id)).toBeUndefined();
  });

  it("offers no request for an address that names no vault: nobody could get it", () => {
    setLocale("de", { reload: false });
    const requestAccess = vi.fn();
    const props = { api: { requestAccess }, session: { opened: () => ({ token: "t" }) } };
    const args = [props, { shown: () => ready }, () => false] as unknown as Parameters<
      typeof noAccessFor
    >;
    const root = document.createElement("div");
    document.body.append(root);
    dispose = render(() => <>{noAccessFor(...args)("kaputt")}</>, root);
    flush();
    expect(root.querySelector("h1")?.textContent).toContain("Kein Zugriff");
    expect(root.textContent).toContain("Diese Adresse führt zu keinem Tresor.");
    expect(root.querySelector("button")).toBeNull();
    expect(requestAccess).not.toHaveBeenCalled();
  });
});
