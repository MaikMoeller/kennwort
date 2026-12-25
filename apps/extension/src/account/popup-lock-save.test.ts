vi.mock("@kennwort/client/session/closing.ts", { spy: true });

import * as closingModule from "@kennwort/client/session/closing.ts";
import type { Opened } from "@kennwort/client/session/open-account.ts";
import { flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { KEYS_ITEM } from "../session-keys.ts";
import { PASSPHRASE, popupSetup as setup } from "./popup.test-kit.ts";

// P-03 in the extension: the prompt saves entries, and the popup beside it may lock meanwhile

const isZero = (key: Uint8Array) => key.every((byte) => byte === 0);

/** An unlocked account with a save under way that ends when the test says so */
const saving = async () => {
  const timers: { run: () => void; ms: number }[] = [];
  const s = setup({ schedule: (run, ms) => timers.push({ run, ms }), cancel: () => {} });
  await s.account.connect(s.input);
  flush();
  const opened = s.account.opened() as Opened;
  const { promise, resolve } = Promise.withResolvers<void>();
  const saved = closingModule.writing(opened, async ({ ended }) => {
    await promise;
    return ended();
  });
  return { ...s, opened, signingKey: opened.keyBlock.ed.secretKey, timers, saved, resolve };
};

describe("locking the extension", () => {
  it("overwrites the signing key too, at once when nothing is being saved", async () => {
    const { account, input } = setup();
    await account.connect(input);
    const opened = account.opened() as Opened;
    await account.lock();
    expect(isZero(opened.keyBlock.ed.secretKey)).toBe(true);
  });

  it("leaves a save under way two seconds, then ends it", async () => {
    const s = await saving();
    await s.account.lock();
    expect(isZero(s.opened.accountKey)).toBe(true);
    expect(isZero(s.signingKey)).toBe(false);
    const last = s.timers.at(-1);
    expect(last?.ms).toBe(2000);
    last?.run();
    expect(isZero(s.signingKey)).toBe(true);
    s.resolve();
    expect(await s.saved).toBe(true);
  });

  it("lets go of the keys when another window locked, and leaves the session area alone", async () => {
    const s = await saving();
    s.account.close();
    flush();
    expect(s.account.opened()).toBeUndefined();
    expect(isZero(s.opened.accountKey)).toBe(true);
    // The other window's: it may have unlocked another account there
    expect(s.area.items.has(KEYS_ITEM)).toBe(true);
    s.resolve();
    expect(await s.saved).toBe(false);
    expect(isZero(s.signingKey)).toBe(true);
  });

  it("opens nothing more once closed, though the server answers only then", async () => {
    const s = setup();
    await s.account.connect(s.input);
    const [gate, asked] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
    const { keys } = s.server.api;
    s.server.api.keys = async (token) => {
      asked.resolve();
      const stored = await keys(token);
      await gate.promise;
      return stored;
    };
    const closing = vi.mocked(closingModule.closeAccount);
    const prompt = s.reopen();
    const restoring = prompt.restore();
    await asked.promise;
    await s.account.lock();
    prompt.close();
    closing.mockClear();
    gate.resolve();
    await restoring;
    flush();
    expect(prompt.opened()).toBeUndefined();
    const dropped = closing.mock.calls[0]?.[0] as Opened;
    expect(isZero(dropped.accountKey)).toBe(true);
    expect(isZero(dropped.keyBlock.ed.secretKey)).toBe(true);
  });

  it("drops an unlock that ends after it was closed", async () => {
    const s = setup();
    await s.account.connect(s.input);
    const prompt = s.reopen();
    await prompt.restore();
    const unlocking = prompt.unlock(PASSPHRASE);
    prompt.close();
    await unlocking;
    flush();
    expect(prompt.opened()).toBeUndefined();
  });
});
