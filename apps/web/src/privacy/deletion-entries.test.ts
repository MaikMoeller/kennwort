import { ANSWER_VERSION, encodeBytes, idKey } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { memoryKeyValue } from "../offline/key-value.ts";
import { createLocalCopy } from "../offline/local-copy.ts";
import { derive } from "../session/session.test-kit.ts";
import { annaInBuero } from "../vaults/exit.test-kit.ts";
import { createExits } from "../vaults/exit.ts";
import {
  annaChanges,
  annaWroteLast,
  expectNothingLost,
  freshDevice,
  openRepeatedly,
  type World,
} from "../vaults/exit-anew.test-kit.ts";
import { type DeletionDeps, deleteAccount } from "./deletion.ts";

// #320, P-28: Anna manages Büro with Jonas, wrote its entries last and deletes her account. Only a
// remaining manager can sign her entries anew, so everything has to be there for Jonas, also when
// he opens Kennwort only afterwards

const allowed = { vaults: { drop: [], leave: [], await: [], "sole-manager": [] }, refused: null };

const annaDeletesHerAccount = async (w: World) => {
  const { account } = w.anna;
  const api: DeletionDeps["api"] = {
    keys: async () => ({
      accountId: account.accountId,
      accountSalt: account.upload.accountSalt,
      keyBlock: account.upload.keyBlock,
      state: account.upload.state,
      stateCounter: 0,
      unlock: account.upload.unlock,
    }),
    deletionPlan: async () => allowed,
    signIn: async () => ({ ok: false, error: "denied" }),
    server: "https://kennwort.weber-haustechnik.test",
    deletionChallenge: async () => ({
      version: ANSWER_VERSION,
      challengeId: "c",
      challenge: new Uint8Array(32),
      accountSalt: account.upload.accountSalt,
    }),
    deleteAccount: async () => {
      await w.members.api.leave("t", account.accountId);
      return { ok: true, company: false };
    },
  };
  const home = {
    accountId: account.accountId,
    token: "t-anna",
    secretKey: account.secretKey,
    linked: {},
  };
  expect(await deleteAccount({ api, derive }, home, "Anna Heizung Bad Fliese")).toEqual({
    ok: true,
  });
};

const annaManages = async () => {
  const w = await annaInBuero();
  const id = w.anna.account.accountId;
  await createExits(w.deps, w.exits).changeRole(w.vaultOf(), id, "manage");
  await annaWroteLast(w);
  return w;
};
const annaIsOut = (w: World, loaded: World["loaded"]) =>
  !w.vaultOf(loaded).log.members.has(idKey(w.anna.account.accountId));

describe("a manager deletes her account (#320)", () => {
  it("leaves the vault's log as it is: a removal of her own would take her entries along", async () => {
    const w = await annaManages();
    const before = w.vaultOf(await w.reload()).entries.length;
    await annaDeletesHerAccount(w);
    expect(w.vaultServer.vaults.get(w.vault.idText)?.entries.length).toBe(before);
  });

  it("keeps her entries when Jonas opens Kennwort only afterwards", async () => {
    const w = await annaManages();
    await annaDeletesHerAccount(w);
    const jonas = freshDevice(w);
    expect(annaIsOut(w, await openRepeatedly(jonas))).toBe(true);
    expectNothingLost(jonas.store);
  });

  it("keeps them with an offline copy from before", async () => {
    const w = await annaManages();
    const copy = createLocalCopy(memoryKeyValue());
    await copy.useAccount(encodeBytes(w.c.opened.accountId));
    await freshDevice(w, undefined, copy).reload();
    await expect.poll(async () => (await copy.records(w.vault.idText)).length).toBe(2);
    await annaDeletesHerAccount(w);
    const jonas = freshDevice(w, undefined, copy);
    await openRepeatedly(jonas);
    expectNothingLost(jonas.store);
  });

  it("keeps them when Jonas has Kennwort open", async () => {
    const w = await annaManages();
    await w.reload();
    await annaDeletesHerAccount(w);
    await openRepeatedly({ ...freshDevice(w), store: w.store, reload: w.reload, exits: w.exits });
    expectNothingLost(w.store);
  });

  it("attack: once Jonas took her out, nothing her old keys sign counts", async () => {
    const w = await annaManages();
    await annaDeletesHerAccount(w);
    await openRepeatedly(freshDevice(w));
    // A server that means harm takes her record in the old epoch, above the newest version
    await annaChanges(w, "nach-dem-Loeschen");
    const later = freshDevice(w);
    await openRepeatedly(later);
    expectNothingLost(later.store);
  });
});
