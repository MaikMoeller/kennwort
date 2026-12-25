import type { Opened } from "@kennwort/client/session/open-account.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { memoryServer } from "@kennwort/core";
import { setLocale } from "@kennwort/ui";
import { render } from "@solidjs/web";
import { flush, Show } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Navigation } from "../navigation.ts";
import type { VaultStore } from "../vaults/vault-store.ts";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { createEntries } from "./entries-wiring.tsx";

const end = { dispose: () => {} };
afterEach(() => {
  end.dispose();
  document.body.innerHTML = "";
});
const turns = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20));
  flush();
};

/** Jonas's open app with a new entry in the editor; the server answers once `gate` opens */
const editing = async () => {
  setLocale("de", { reload: false });
  const w = await jonasWithVaults();
  const { session } = w.c;
  await newVault(w.api, session, "Büro");
  const loaded = await loadVaults(w.api, session);
  if (!loaded.ok) throw new Error(loaded.error);
  const { vaults, trust } = loaded.value;
  const server = memoryServer();
  const gate: { closed?: Promise<void> } = {};
  const held = async () => {
    await gate.closed;
    return server.pull();
  };
  const store = { shown: () => ({ state: "ready", vaults }) } as unknown as VaultStore;
  const route = { page: "entries", filter: { kind: "all" } };
  const nav = {
    route: () => route,
    go: () => {},
    setGuard: () => () => {},
  } as unknown as Navigation;
  const last = {} as { entries: ReturnType<typeof createEntries> };
  const Page = () => {
    const entries = createEntries(() => ({ ...server, pull: held }), session);
    last.entries = entries;
    const Editor = entries.editor;
    return (
      <>
        <Editor nav={nav} vaults={store} />
        {entries.cutSaveNotice()}
      </>
    );
  };
  const root = document.createElement("div");
  document.body.append(root);
  end.dispose = render(
    () => (
      <Show when={session.opened() !== undefined}>
        <Page />
      </Show>
    ),
    root,
  );
  flush();
  await last.entries.load(vaults, trust);
  last.entries.startNew();
  flush();
  const title = root.querySelector("input") as HTMLInputElement;
  title.value = "Streng geheim";
  title.dispatchEvent(new InputEvent("input", { bubbles: true }));
  flush();
  const { promise, resolve } = Promise.withResolvers<void>();
  gate.closed = promise;
  (root.querySelector("form") as HTMLFormElement).requestSubmit();
  await turns();
  const opened = session.opened() as Opened;
  const again = {
    ...opened,
    accountKey: opened.accountKey.slice(),
    keyBlock: {
      ...opened.keyBlock,
      ed: { ...opened.keyBlock.ed, secretKey: opened.keyBlock.ed.secretKey.slice() },
    },
  };
  const unlock = (as = again) => {
    session.adopt(as, new Uint8Array(16).fill(1));
    flush();
  };
  return { session, server, root, release: resolve, again, unlock };
};

describe("a save of the editor when the app locks", () => {
  it("is said after unlocking when it did not get through, without naming the entry", async () => {
    const e = await editing();
    e.session.lock();
    // The two seconds are over
    globalThis.dispatchEvent(new Event("pagehide"));
    e.release();
    await turns();
    expect(e.server.pull()).toEqual([]);
    e.unlock();
    expect(e.root.textContent).toContain("Vielleicht ist die Änderung nicht angekommen");
    expect(
      JSON.stringify(e.session.cutShort.of(e.session.accountIdText() ?? "", "save")),
    ).not.toContain("geheim");
    [...e.root.querySelectorAll("button")].find((b) => b.textContent === "Verstanden")?.click();
    flush();
    expect(e.root.textContent).not.toContain("Vielleicht");
  });

  it("is not mentioned when it got through, nor to another account", async () => {
    const through = await editing();
    through.session.lock();
    through.release();
    await vi.waitFor(() => expect(through.server.pull()).toHaveLength(1));
    await turns();
    through.unlock();
    expect(through.root.textContent).not.toContain("Vielleicht");
    end.dispose();
    const cut = await editing();
    cut.session.lock();
    globalThis.dispatchEvent(new Event("pagehide"));
    cut.release();
    await turns();
    cut.unlock({ ...cut.again, accountId: new Uint8Array(16).fill(9) });
    expect(cut.root.textContent).not.toContain("Vielleicht");
  });
});
