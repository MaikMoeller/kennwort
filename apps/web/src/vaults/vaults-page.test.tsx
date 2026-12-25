import { newVault } from "@kennwort/client/vaults/vaults.ts";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import type { Route } from "../routes.ts";
import { createVaultStore } from "./vault-store.ts";
import { jonasWithVaults } from "./vaults.test-kit.ts";
import { VaultsPage } from "./vaults-page.tsx";

// Live events, the way back online and the page itself load the vaults anew at any time. What the
// person has open and has typed stays, as long as the vault on screen is the same

// happy-dom has no Popover API; Playwright checks the real one
HTMLElement.prototype.hidePopover ??= () => {};

const mounted = { dispose: () => {} };
beforeEach(() => setLocale("de", { reload: false }));
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

/** Jonas on the page of the vault „Archiv“; `hidden` takes it out of what the server lists */
const onArchiv = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Archiv");
  if (!made.ok) throw new Error(made.error);
  const server = { hidden: false };
  const api = {
    ...w.api,
    vaults: async (token: string) => (server.hidden ? [] : w.api.vaults(token)),
  };
  const store = createVaultStore(api, w.c.session);
  const [route] = createSignal<Route>({ page: "vaults", vault: made.value });
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => (
      <VaultsPage
        nav={{ route, go: () => {}, returnedTo: () => false } as unknown as Navigation}
        store={store}
        api={api}
        session={w.c.session}
        exits={{} as never}
      />
    ),
    root,
  );
  const menuItem = (label: string) =>
    [...root.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
      item.textContent?.includes(label),
    );
  const reload = async () => {
    await store.reload();
    flush();
  };
  await vi.waitFor(() => {
    flush();
    expect(menuItem("Umbenennen")).toBeDefined();
  });
  // The page's own first load is through before the person clicks
  await reload();
  return {
    reload,
    server,
    addVault: () => newVault(w.api, w.c.session, "Büro"),
    choose: (label: string) => {
      menuItem(label)?.click();
      flush();
    },
    dialog: () => root.querySelector<HTMLDialogElement>("dialog[open]"),
    field: () => root.querySelector<HTMLInputElement>("dialog[open] input"),
  };
};

const type = (field: HTMLInputElement | null, text: string) => {
  if (!field) throw new Error("no field");
  field.value = text;
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
  flush();
};

describe("vaults page: a reload under an open dialog", () => {
  it.each(["Umbenennen", "löschen"])("keeps „%s“ and what was typed in it", async (label) => {
    const page = await onArchiv();
    page.choose(label);
    type(page.field(), "Archiv 2026");
    const before = page.dialog();
    expect(before).not.toBeNull();
    await page.addVault();
    await page.reload();
    expect(page.dialog()).toBe(before);
    expect(page.field()?.value).toBe("Archiv 2026");
  });

  it("closes the dialog when its vault goes away, also once the vault is back", async () => {
    const page = await onArchiv();
    page.choose("Umbenennen");
    expect(page.dialog()).not.toBeNull();
    page.server.hidden = true;
    await page.reload();
    expect(page.dialog()).toBeNull();
    page.server.hidden = false;
    await page.reload();
    expect(page.dialog()).toBeNull();
  });
});
