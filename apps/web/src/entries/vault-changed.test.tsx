import type { ImportWrite } from "@kennwort/client/entries/entry-import.ts";
import { gatherChanges } from "@kennwort/client/entries/entry-live.ts";
import { createEntryStore } from "@kennwort/client/entries/entry-store.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { loadVaults, newVault } from "@kennwort/client/vaults/vaults.ts";
import { memoryServer, type SyncServer } from "@kennwort/core";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jonasWithVaults } from "../vaults/vaults.test-kit.ts";
import { pullingStore } from "./entries-wiring.tsx";
import { closeForm, formOpen, valueIn } from "./open-form.test-kit.tsx";

// Issue #339: the app pulls a vault when it hears of a change, a burst of them later and at once,
// and after a save of its own only when the server's answer got lost
afterEach(() => {
  vi.useRealTimers();
  closeForm();
});

describe("a save without an answer", () => {
  it("brings up what the server stored after all, without anyone asking", async () => {
    const f = await formOpen();
    const shown = () => {
      flush();
      return valueIn(f.entries.stored().find((e) => e.idText === f.id)?.content, "username");
    };
    f.type("admin", "jonas");
    f.net.lost = true;
    await f.save();
    // The form still says that it is not saved: nobody knows yet
    expect(f.isOpen()).toBe(true);
    f.net.lost = false;
    await vi.waitFor(() => expect(shown()).toBe("jonas"));
  });
});

describe("an import whose answer got lost", () => {
  it("shows after one pull all that the server stored, also what was sent at the same time", async () => {
    const w = await jonasWithVaults();
    const made = await newVault(w.api, w.c.session, "Büro"); // i18n-ignore: test data
    const loaded = await loadVaults(w.api, w.c.session);
    if (!made.ok || !loaded.ok) throw new Error("no vault");
    const memory = memoryServer();
    const titled = (title: string): ImportWrite => ({
      kind: "new",
      content: { type: "note", title, fields: [], tags: [], favorite: false, history: [] },
    });
    // The first answer gets lost at once, the entries sent with it arrive later
    const sent = { count: 0 };
    const server: SyncServer = {
      pull: async () => memory.pull(),
      push: async (record) => {
        if (++sent.count === 1) {
          memory.push(record);
          throw new Error("connection lost");
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        return memory.push(record);
      },
    };
    const store = pullingStore(() => server, w.c.session);
    await store.load(loaded.value.vaults, loaded.value.trust);
    const pull = vi.spyOn(server, "pull");
    const saved = await store.saveImport(made.value, ["A", "B", "C", "D", "E", "F"].map(titled));
    expect(saved).toEqual({ ok: false, error: "unreachable" });
    // Nothing goes on behind the message, and the next import finds all that is there
    expect(memory.pull()).toHaveLength(sent.count);
    await vi.waitFor(() => {
      flush();
      expect(store.entries()).toHaveLength(sent.count);
    });
    expect(sent.count).toBeGreaterThan(1);
    // One for the import itself, one after it
    expect(pull).toHaveBeenCalledTimes(2);
  });
});

/** Two changes close together: the first pulled at once, the second waits for its pull */
const waiting = async () => {
  const w = await jonasWithVaults();
  const made = await newVault(w.api, w.c.session, "Büro"); // i18n-ignore: test data
  const loaded = await loadVaults(w.api, w.c.session);
  if (!made.ok || !loaded.ok) throw new Error("no vault");
  const memory = memoryServer();
  const pull = vi.fn(async () => memory.pull());
  const server: SyncServer = { pull, push: async (record) => memory.push(record) };
  const screen: { opened: Opened | undefined } = { opened: w.c.session.opened() };
  const store = createEntryStore(() => server, { opened: () => screen.opened });
  await store.load(loaded.value.vaults, loaded.value.trust);
  vi.useFakeTimers();
  const changed = gatherChanges(store.pullVault);
  changed(made.value);
  await vi.advanceTimersByTimeAsync(100);
  changed(made.value);
  pull.mockClear();
  return { pull, screen, later: () => vi.advanceTimersByTimeAsync(60_000) };
};

describe("a pull that waits for a burst to end", () => {
  it("runs while the account is open", async () => {
    const w = await waiting();
    await w.later();
    expect(w.pull).toHaveBeenCalledTimes(1);
  });

  it("asks the server for nothing once the account is locked", async () => {
    const w = await waiting();
    w.screen.opened = undefined;
    await w.later();
    expect(w.pull).not.toHaveBeenCalled();
  });

  it("asks for nothing under another account opened meanwhile", async () => {
    const w = await waiting();
    const opened = w.screen.opened as Opened;
    w.screen.opened = {
      ...opened,
      token: "petra",
      accountId: new Uint8Array(16).fill(0x77),
      accountKey: new Uint8Array(32).fill(0x77),
    };
    await w.later();
    expect(w.pull).not.toHaveBeenCalled();
  });
});
