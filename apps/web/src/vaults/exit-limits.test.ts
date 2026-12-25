import { idKey, type PushRefusal, type SyncServer } from "@kennwort/core";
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

// #320, P-11, #181: at a limit the server takes no further version, except the first of an entry in
// a newer epoch. The exit still loses no entry, and nobody keeps their place in the vault with it

const annaId = (w: World) => w.anna.account.accountId;
const isOut = (w: World, loaded: World["loaded"]) =>
  !w.vaultOf(loaded).log.members.has(idKey(annaId(w)));

/** A world whose server refuses versions at this limit; `ceiling` also those of a newer epoch */
const atLimit = (w: World, refused: PushRefusal, ceiling = false): World => ({
  ...w,
  syncOf: (vaultId) => {
    const server = w.syncOf(vaultId);
    const push: SyncServer["push"] = async (record, attachments) => {
      const newest = (await server.pull()).find((r) => idKey(r.entryId) === idKey(record.entryId));
      const newer = newest === undefined || record.epoch > newest.epoch;
      return newer && !ceiling ? server.push(record, attachments) : { ok: false, refused };
    };
    return { ...server, push };
  },
});

const removeAnna = async (w: World, device: ReturnType<typeof freshDevice>) => {
  const loaded = await device.reload();
  return exitVault(device.deps, device.exits, w.vaultOf(loaded), loaded.trust, [annaId(w)]);
};
/** Tries to write count too; the last cut lets the whole exit through */
const WRITES = Array.from({ length: 16 }, (_, writes) => writes);

describe("an exit at a limit of the server (#320)", () => {
  it.each(
    (["versions", "storage"] as const).flatMap((limit) => WRITES.map((n) => [limit, n] as const)),
  )("%s reached, cut off after %i writes: no entry is lost", async (limit, writes) => {
    const world = await annaInBuero();
    await annaWroteLast(world);
    const w = atLimit(world, limit);
    const done = await removeAnna(w, freshDevice(w, cutAfter(writes)));
    if (writes === WRITES.at(-1)) expect(done).toEqual({ ok: true });
    const next = freshDevice(w);
    await openRepeatedly(next);
    expectNothingLost(next.store);
  });

  it("removes Anna and changes the key even if nothing more can be written at all", async () => {
    const world = await annaInBuero();
    await annaWroteLast(world);
    const w = atLimit(world, "storage", true);
    const device = freshDevice(w);
    expect(await removeAnna(w, device)).toEqual({ ok: false, error: "storage" });
    const after = await device.reload();
    expect(isOut(w, after)).toBe(true);
    expect(w.vaultOf(after).log.rotationDue).toBe(false);
    // The device that holds them in memory still has them
    expectNothingLost(device.store);
  });

  it("attack: Anna does not put off her removal by writing without a pause", async () => {
    const w = await annaInBuero();
    await annaWroteLast(w);
    const racing: World = {
      ...w,
      syncOf: (vaultId) => {
        const server = w.syncOf(vaultId);
        const push: SyncServer["push"] = async (record, attachments) => {
          if (record.epoch === 0) await annaChanges(w, "schneller");
          return server.push(record, attachments);
        };
        return { ...server, push };
      },
    };
    expect(await removeAnna(racing, freshDevice(racing))).toEqual({ ok: true });
    expect(isOut(w, await w.reload())).toBe(true);
  });

  it("attack: a server that swallows the rotation does not make the client rotate for ever", async () => {
    const w = await annaInBuero();
    const added = await addToVault(w.api, w.c.session, w.vaultOf(), certificateOf(w.max), "read");
    if (!added.ok) throw new Error(added.error);
    await annaWroteLast(w);
    // Max is out, his rotation still due; then Anna leaves the company
    const first = freshDevice(w, cutAfter(1));
    const { trust, ...before } = await first.reload();
    const max = w.max.account.accountId;
    await exitVault(first.deps, first.exits, w.vaultOf({ trust, ...before }), trust, [max]);
    await w.members.api.leave("t", annaId(w));
    const device = freshDevice(w);
    const sent: string[] = [];
    const appendLog: typeof device.deps.api.appendLog = async (_token, entry) => {
      sent.push(entry.action);
      if (sent.length > 20) throw new Error("rotates for ever");
      return "ok";
    };
    const deps = { ...device.deps, api: { ...device.deps.api, appendLog } };
    await catchUp(deps, device.exits, await device.reload(), new Set());
    expect(sent.filter((action) => action === "rotate")).toHaveLength(2);
  });
});
