import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import type { ShareApi } from "@kennwort/client/session/shares-api.ts";
import { loadVaults } from "@kennwort/client/vaults/vaults.ts";
import { idKey } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { createSignal, flush } from "solid-js";
import { afterEach, expect, it, vi } from "vitest";
import type { VaultStore, VaultsShown } from "../vaults/vault-store.ts";
import { sparkasseInBuero } from "./shares.test-kit.ts";
import { type EntryKeys, shareWith } from "./shares.ts";
import { createSharing, shownShared } from "./shares-wiring.tsx";

const mounted = { dispose: () => {} };
afterEach(() => {
  mounted.dispose();
  document.body.innerHTML = "";
});

/** The share dialog of the Sparkasse login, with the first colleague chosen in it */
const colleagueChosen = async () => {
  setLocale("de", { reload: false });
  const w = await sparkasseInBuero();
  const api = {
    ...w.api,
    ...w.shares.api,
    putShare: (...share: Parameters<ShareApi["putShare"]>) => w.shares.api.putShare(...share),
  };
  const [vaults, setVaults] = createSignal<VaultsShown>({ state: "ready", ...w.loaded });
  const sharing = createSharing(api, w.c.session, w.store);
  const stored = w.store.entries()[0];
  if (!stored) throw new Error("no entry");
  const root = document.createElement("div");
  document.body.append(root);
  mounted.dispose = render(
    () => <sharing.dialog vaults={{ shown: vaults } as unknown as VaultStore} />,
    root,
  );
  sharing.start(shownShared({ ...stored, sharedBy: undefined } as never));
  const select = () => root.querySelector("select");
  await vi.waitFor(() => {
    flush();
    expect(select()?.options.length).toBe(3);
  });
  const before = select();
  if (!before) throw new Error("no select");
  before.value = before.options[1]?.value ?? "";
  before.dispatchEvent(new Event("change", { bubbles: true }));
  flush();
  expect(before.value).not.toBe("");
  /** The vaults anew; as the members come from the server, new objects for the same people */
  const reload = async (leftId?: string) => {
    const again = await loadVaults(w.api, w.c.session);
    if (!again.ok) throw new Error(again.error);
    const people = again.value.people.map((p) =>
      idKey(p.accountId) === leftId ? { ...p, leftAt: 5 } : { ...p },
    );
    setVaults({ state: "ready", ...again.value, people });
    flush();
  };
  /** Shares the entry with someone, as Jonas does on another device */
  const shareElsewhere = async (id: string, keys: EntryKeys = w.store) => {
    const person = w.loaded.people.find((p) => idKey(p.accountId) === id)?.certificate;
    if (!person) throw new Error("nobody");
    return shareWith(api, w.c.session, keys, w.vault, stored.idText, person, 0);
  };
  return {
    w,
    root,
    select,
    chosen: before.value,
    other: before.options[2]?.value ?? "",
    reload,
    shareElsewhere,
    shares: () => root.querySelectorAll("dialog li").length,
    button: () => root.querySelector<HTMLButtonElement>('button[type="submit"]'),
  };
};

it("keeps the open share dialog and the person chosen in it when the vaults load anew", async () => {
  const { root, select, chosen, reload } = await colleagueChosen();
  const dialog = root.querySelector("dialog");
  await reload();
  expect(root.querySelector("dialog")).toBe(dialog);
  expect(select()?.value).toBe(chosen);
});

it("shows a share made elsewhere after the reload and keeps what was chosen", async () => {
  const { select, chosen, other, reload, shareElsewhere, shares } = await colleagueChosen();
  expect(await shareElsewhere(other)).toEqual({ ok: true });
  await reload();
  await vi.waitFor(() => {
    flush();
    expect(shares()).toBe(1);
  });
  expect(select()?.value).toBe(chosen);
});

it("shows the shares also when the entry got a new key elsewhere", async () => {
  const { w, other, reload, shareElsewhere, shares } = await colleagueChosen();
  const server = w.syncOf(w.vault.ring.vaultId);
  const elsewhere = createEntryStore(() => server, w.c.session);
  await elsewhere.load(w.loaded.vaults, w.loaded.trust);
  expect((await elsewhere.rekey(w.vault.idText, w.entryIdText)).ok).toBe(true);
  expect(await shareElsewhere(other, elsewhere)).toEqual({ ok: true });
  await reload();
  await vi.waitFor(() => {
    flush();
    expect(shares()).toBe(1);
  });
});

it("shares with nobody once the chosen person left the company, as the empty choice shows", async () => {
  const { select, chosen, reload, button } = await colleagueChosen();
  expect(button()?.disabled).toBe(false);
  await reload(chosen);
  expect(select()?.value).toBe("");
  expect(button()?.disabled).toBe(true);
});

it("says that the chosen person is no longer in the company when the server refuses them", async () => {
  const { w, root, button } = await colleagueChosen();
  w.shares.api.putShare = async () => "left";
  button()?.click();
  await vi.waitFor(() => {
    flush();
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(
      "Diese Person ist nicht mehr in der Firma.",
    );
  });
});
