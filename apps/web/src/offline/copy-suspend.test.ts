import type { EntryRecord } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "./key-value.ts";
import { createLocalCopy } from "./local-copy.ts";

// K-605: while another company of the account is on screen, its answers stay out of the home's copy
const JONAS = "AAAAAAAAAAAAAAAAAAAAAA";
const weber = { vaults: [{ id: "CCCCCCCCCCCCCCCCCCCCCC", name: null, nameEpoch: null }] };
const mueller = { vaults: [{ id: "DDDDDDDDDDDDDDDDDDDDDD", name: null, nameEpoch: null }] };

describe("the offline copy while another company is on screen", () => {
  it("keeps and serves nothing until it is the home's again", async () => {
    const copy = createLocalCopy(memoryKeyValue(), () => 1);
    await copy.useAccount(JONAS);
    let answer: unknown = weber;
    let up = true;
    const send = copy.fetch(async () => {
      if (!up) throw new TypeError("Failed to fetch");
      return Response.json(answer);
    });
    await send("/api/vaults");
    copy.suspend(true);
    answer = mueller;
    await send("/api/vaults");
    up = false;
    // Offline with the other company on screen: nothing from the copy
    await expect(send("/api/vaults")).rejects.toThrow("Failed to fetch");
    copy.suspend(false);
    // The home's own answer, not the other company's
    expect(await (await send("/api/vaults")).json()).toEqual(weber);
  });
});

describe("a read still on its way when the home is back on screen", () => {
  it("does not go into the home's copy", async () => {
    const copy = createLocalCopy(memoryKeyValue(), () => 1);
    await copy.useAccount(JONAS);
    let up = true;
    let answer: unknown = weber;
    let release: () => void = () => {};
    const send = copy.fetch(async () => {
      if (!up) throw new TypeError("Failed to fetch");
      const body = answer;
      if (body === mueller) await new Promise<void>((r) => (release = r));
      return Response.json(body);
    });
    await send("/api/vaults");
    copy.suspend(true);
    answer = mueller;
    const late = send("/api/vaults");
    await new Promise((r) => setTimeout(r, 0));
    // Back home before the other company's answer came
    copy.suspend(false);
    release();
    await late;
    up = false;
    expect(await (await send("/api/vaults")).json()).toEqual(weber);
  });
});

// Every write belongs to the account it began for: whatever comes late goes into no other one's copy
describe("a write that ends after another account was opened", () => {
  const ANNA = "BBBBBBBBBBBBBBBBBBBBBB";
  const VAULT = "CCCCCCCCCCCCCCCCCCCCCC";
  const record = {
    ...{ vaultId: new Uint8Array(16), entryId: new Uint8Array(16), epoch: 0, version: 1 },
    ...{ entryKey: new Uint8Array(1), content: new Uint8Array(2), author: new Uint8Array(16) },
    ...{ lastSeen: new Uint8Array(), signature: new Uint8Array(65) },
  } satisfies EntryRecord;

  it("keeps no record and no deletion of the account before", async () => {
    const store = memoryKeyValue();
    const copy = createLocalCopy(store, () => 1);
    await copy.useAccount(JONAS);
    void copy.useAccount(ANNA);
    await copy.keepRecords(JONAS, VAULT, [record], () => true);
    await copy.forgetVault(JONAS, VAULT);
    expect([...store.data]).toEqual([["account", ANNA]]);
  });

  it("keeps no answer of the account before, and serves it none of the new one's", async () => {
    const store = memoryKeyValue();
    const copy = createLocalCopy(store, () => 1);
    await copy.useAccount(JONAS);
    const answers = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
    const waiting = [...answers];
    const late = copy.fetch(() => (waiting.shift() as (typeof answers)[0]).promise);
    const answered = late("/api/vaults");
    const failed = late("/api/vaults");
    await copy.useAccount(ANNA);
    answers[0]?.resolve(Response.json(weber));
    await answered;
    expect([...store.data]).toEqual([["account", ANNA]]);
    await copy.fetch(async () => Response.json(mueller))("/api/vaults");
    answers[1]?.reject(new TypeError("Failed to fetch"));
    await expect(failed).rejects.toThrow("Failed to fetch");
  });

  it("keeps nothing in the copy of an account another tab opened, even while it checks", async () => {
    const store = memoryKeyValue();
    const [here, there] = [createLocalCopy(store, () => 1), createLocalCopy(store, () => 1)];
    await here.useAccount(JONAS);
    await here.keepRecords(JONAS, VAULT, [record], () => true);
    const opened: Promise<void>[] = [];
    await here.keepRecords(JONAS, VAULT, [{ ...record, version: 2 }], () => {
      opened.push(there.useAccount(ANNA));
      return true;
    });
    await Promise.all(opened);
    await here.fetch(async () => Response.json(weber))("/api/vaults");
    expect([...store.data]).toEqual([["account", ANNA]]);
    // Opened here again, the copy is this account's anew
    await here.useAccount(JONAS);
    expect([...store.data]).toEqual([["account", JONAS]]);
  });

  it.each([1, 2, 3, 4, 5, 6, 7])(
    "leaves nothing of it when another tab opens one at step %i",
    async (at) => {
      const store = memoryKeyValue();
      const there = createLocalCopy(store, () => 1);
      const steps = { counting: false, done: 0 };
      const step = async () => {
        if (!steps.counting) return;
        steps.done += 1;
        if (steps.done === at) await there.useAccount(ANNA);
      };
      const here = createLocalCopy(
        {
          get: async (key) => {
            const value = await store.get(key);
            await step();
            return value;
          },
          set: async (...write) => {
            await step();
            return store.set(...write);
          },
          clear: store.clear,
        },
        () => 1,
      );
      await here.useAccount(JONAS);
      steps.counting = true;
      await here.keepRecords(JONAS, VAULT, [record], () => true);
      await here.fetch(async () => Response.json(weber))("/api/vaults");
      await here.forgetVault(JONAS, VAULT);
      expect(steps.done).toBeGreaterThanOrEqual(at);
      expect([...store.data]).toEqual([["account", ANNA]]);
    },
  );

  it("ends when the device keeps nothing more", async () => {
    const store = memoryKeyValue();
    const copy = createLocalCopy({ ...store, set: async () => false }, () => 1);
    await copy.useAccount(JONAS);
    await copy.keepRecords(JONAS, VAULT, [record], () => true);
    expect([...store.data]).toEqual([["account", JONAS]]);
  });
});
