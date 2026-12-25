import { idKey } from "@kennwort/core";
import { describe, expect, it } from "vitest";
import { annaInBuero, certificateOf } from "./exit.test-kit.ts";
import { catchUp, exitVault } from "./exit.ts";
import {
  annaChanges,
  annaWroteLast,
  cutAfter,
  expectNothingLost,
  freshDevice,
  openRepeatedly,
  type World,
} from "./exit-anew.test-kit.ts";
import { addToVault } from "./vault-members.ts";

// #320, P-11: a device without anything in memory refuses every version whose author is no longer
// in the log. So a manager's client signs those of whoever leaves anew before it signs the removal,
// and wherever the exit breaks off, the next start still finds every entry in its last version

const annaId = (w: World) => w.anna.account.accountId;
/** More writes than any exit below makes: the last cut lets the whole exit through */
const WRITES = Array.from({ length: 13 }, (_, writes) => writes);

const removeAnna = async (w: World, device: ReturnType<typeof freshDevice>) => {
  const loaded = await device.reload();
  return exitVault(device.deps, device.exits, w.vaultOf(loaded), loaded.trust, [annaId(w)]);
};

describe("an exit that breaks off loses no entry (#320)", () => {
  it.each(WRITES)("removing Anna, cut off after %i writes", async (writes) => {
    const w = await annaInBuero();
    await annaWroteLast(w);
    const done = await removeAnna(w, freshDevice(w, cutAfter(writes)));
    if (writes === WRITES.at(-1)) expect(done).toEqual({ ok: true });
    const next = freshDevice(w);
    await openRepeatedly(next);
    expectNothingLost(next.store);
  });

  it.each(WRITES)(
    "Anna left the company while Max's rotation is due, cut off after %i writes",
    async (writes) => {
      const w = await annaInBuero();
      const added = await addToVault(w.api, w.c.session, w.vaultOf(), certificateOf(w.max), "read");
      if (!added.ok) throw new Error(added.error);
      await annaWroteLast(w);
      // Max is taken out, and the device is gone before the rotation
      const first = freshDevice(w, cutAfter(1));
      const before = await first.reload();
      await exitVault(first.deps, first.exits, w.vaultOf(before), before.trust, [
        w.max.account.accountId,
      ]);
      expect(w.vaultOf(await w.reload()).log.rotationDue).toBe(true);
      await w.members.api.leave("t", annaId(w));
      const second = freshDevice(w, cutAfter(writes));
      await catchUp(second.deps, second.exits, await second.reload(), new Set());
      const next = freshDevice(w);
      const vault = w.vaultOf(await openRepeatedly(next));
      expect(vault.log.members.has(idKey(annaId(w)))).toBe(false);
      expect(vault.log.rotationDue).toBe(false);
      expectNothingLost(next.store);
    },
  );

  it("two devices that catch up at the same time", async () => {
    const w = await annaInBuero();
    await annaWroteLast(w);
    await w.members.api.leave("t", annaId(w));
    await Promise.all(
      [freshDevice(w), freshDevice(w)].map(async (device) =>
        catchUp(device.deps, device.exits, await device.reload(), new Set()),
      ),
    );
    const next = freshDevice(w);
    const vault = w.vaultOf(await openRepeatedly(next));
    expect(vault.log.members.has(idKey(annaId(w)))).toBe(false);
    expectNothingLost(next.store);
  });
});

describe("whoever is taken out writes nothing that counts (#320)", () => {
  it("attack: a version Anna slips in before the removal arrives is not signed for her", async () => {
    const w = await annaInBuero();
    await annaWroteLast(w);
    const device = freshDevice(w);
    const append = device.deps.api.appendLog;
    // Right before the removal, and after it with a server that still takes her old epoch
    const slipping: typeof append = async (token, entry, ...rest) => {
      if (entry.action === "remove") await annaChanges(w, "untergeschoben-1");
      const appended = await append(token, entry, ...rest);
      if (entry.action === "remove") await annaChanges(w, "untergeschoben-2");
      return appended;
    };
    const deps = { ...device.deps, api: { ...device.deps.api, appendLog: slipping } };
    await removeAnna(w, { ...device, deps });
    expectNothingLost(device.store);
    const next = freshDevice(w);
    await openRepeatedly(next);
    expectNothingLost(next.store);
  });

  it("attack: Anna cannot keep her place by filling an entry up to the server's limit", async () => {
    const w = await annaInBuero();
    await annaWroteLast(w);
    const device = freshDevice(w);
    // As the server answers at 1,000 versions; a rotation is beyond that limit (P-11)
    const resave = async () => ({ ok: false, error: "versions" }) as const;
    const done = await removeAnna(w, { ...device, exits: { ...device.exits, resave } });
    expect(done).toEqual({ ok: true });
    expect(w.vaultOf(await w.reload()).log.members.has(idKey(annaId(w)))).toBe(false);
    expectNothingLost(device.store);
  });

  it("signs nothing while the entries cannot be fetched: she stays, and so do they", async () => {
    const w = await annaInBuero();
    await annaWroteLast(w);
    const device = freshDevice(w);
    const resave = async () => ({ ok: false, error: "unreachable" }) as const;
    const done = await removeAnna(w, { ...device, exits: { ...device.exits, resave } });
    expect(done).toEqual({ ok: false, error: "unreachable" });
    expect(w.vaultOf(await w.reload()).log.members.has(idKey(annaId(w)))).toBe(true);
  });
});
