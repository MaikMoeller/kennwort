import { createToasts, setLocale } from "@kennwort/ui";
import { type JSX, render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import { createNavigation, type Navigation } from "../navigation.ts";
import { VaultDetail } from "../vaults/vault-detail.tsx";
import { EntryList } from "./entry-list.tsx";
import { Sidebar } from "./sidebar.tsx";

HTMLElement.prototype.hidePopover ??= () => {};

// Every sync makes vaults, entries and members anew. What is on the screen must stay the same
// element: built anew it loses the focus, and a click between press and release
let dispose = () => {};
let nav: Navigation | undefined;
afterEach(() => {
  dispose();
  nav?.dispose();
  document.body.replaceChildren();
});

const show = (view: (nav: Navigation) => JSX.Element) => {
  setLocale("de", { reload: false });
  const own = createNavigation(window);
  nav = own;
  const root = document.createElement("div");
  document.body.append(root);
  dispose = render(() => view(own), root);
  flush();
  return root;
};

it("keeps a vault's link in the sidebar through a sync, with its new name", () => {
  const [name, setName] = createSignal("Büro");
  const vaults = () => [{ idText: "b", name: name() }] as Parameters<typeof Sidebar>[0]["vaults"];
  const root = show((own) => <Sidebar nav={own} vaults={vaults()} />);
  const link = root.querySelector<HTMLElement>('a[href^="/vaults/"]');
  link?.focus();
  setName("Lager");
  flush();
  expect(root.querySelector('a[href^="/vaults/"]')).toBe(link);
  expect(document.activeElement).toBe(link);
  expect(link?.textContent).toContain("Lager");
});

it("keeps a chip above the list through a sync", () => {
  const [entries, setEntries] = createSignal<[]>([]);
  const root = show((own) => (
    <EntryList
      nav={own}
      filter={{ kind: "all" }}
      selected={undefined}
      toasts={createToasts()}
      entries={entries()}
    />
  ));
  const chip = root.querySelector<HTMLElement>('nav a[href="/favorites"]');
  chip?.focus();
  setEntries([]);
  flush();
  expect(root.querySelector('nav a[href="/favorites"]')).toBe(chip);
  expect(document.activeElement).toBe(chip);
});

/** The people of a vault, where Jonas manages and one more person may edit */
const openVault = () => {
  const [id, setId] = createSignal("b");
  const [validUntil, setValidUntil] = createSignal(0);
  const me = new Uint8Array(16).fill(1);
  const vault = () =>
    ({
      idText: id(),
      name: "Büro",
      role: "manage",
      entries: [],
      log: {
        members: new Map([
          ["01".repeat(16), { role: "manage", validUntil: 0 }],
          ["02".repeat(16), { role: "edit", validUntil: validUntil() }],
        ]),
      },
    }) as unknown as Parameters<typeof VaultDetail>[0]["vault"];
  const onRemove = vi.fn();
  const onRole = vi.fn();
  const root = show((own) => (
    <VaultDetail
      nav={own}
      listed
      vault={vault()}
      people={[]}
      me={me}
      entryCount={0}
      requests={[]}
      busy={false}
      error={undefined}
      flashedKeys={new Set()}
      justAddedKeys={new Set()}
      onBack={() => {}}
      onAdd={async () => []}
      onRole={onRole}
      onUntil={() => {}}
      onRemove={onRemove}
      onGrant={() => {}}
      onDecline={() => {}}
      onRename={() => {}}
      onDelete={() => {}}
    />
  ));
  const trigger = () => root.querySelector<HTMLElement>('section section [aria-haspopup="menu"]');
  return { root, trigger, setId, setValidUntil, onRemove, onRole };
};

it("keeps a member's row through a sync and changes the member as they are now", () => {
  const { root, trigger, setValidUntil, onRemove } = openVault();
  const button = trigger();
  expect(button).not.toBeNull();
  button?.focus();
  setValidUntil(4_000_000_000);
  flush();
  expect(trigger()).toBe(button);
  expect(document.activeElement).toBe(button);
  [...root.querySelectorAll<HTMLElement>('section section [role="menuitem"]')]
    .find((item) => item.textContent?.includes("entfernen"))
    ?.click();
  expect(onRemove).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ role: "edit", validUntil: 4_000_000_000 }),
  );
});

it("does not carry an open menu of a member into another vault", () => {
  const { root, setId, onRole } = openVault();
  const role = root.querySelector<HTMLElement>('section section [role="menuitemradio"]');
  role?.focus();
  expect(document.activeElement).toBe(role);
  setId("c");
  flush();
  expect(role?.isConnected).toBe(false);
  (document.activeElement as HTMLElement | null)?.click();
  expect(onRole).not.toHaveBeenCalled();
});
