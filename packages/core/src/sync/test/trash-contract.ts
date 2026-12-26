// The contract for deleting entries (P-09, P-21): a tombstone is a next version only an editor
// writes; the server then drops the entry's earlier versions and its shares, and takes nothing
// above the tombstone but another one. Run against apps/server and the stand-in by contract.ts.
import { expect } from "vitest";
import { idKey } from "../../membership/verify-log.ts";
import { encodeBytes } from "../bytes.ts";
import { edit, emptyDevice, pull, sync } from "../device.ts";
import { httpServer } from "../http.ts";
import { recordToWire, sealRecord, sealTombstone } from "../record.ts";
import { makeShare, shareToWire } from "../share.ts";
import { purge, restore, trash } from "../trash.ts";
import { openBuero } from "./buero.ts";
import type { Target } from "./contract.ts";
import {
  anna,
  bank,
  certificate,
  contextFor,
  id,
  jonas,
  max,
  sandra,
  vaultId,
} from "./fixtures.ts";

const vault = encodeBytes(vaultId);
const e1 = id(0xe1);
const records = `/api/vaults/${vault}/records`;
const versions = `/api/vaults/${vault}/entries/${encodeBytes(e1)}/versions`;
const shares = `/api/vaults/${vault}/entries/${encodeBytes(e1)}/shares`;

const call = async (t: Target, token: string, method: string, path: string, body?: unknown) => {
  const c = t.connect(token);
  const response = await c.fetch(`${c.baseUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return [response.status, await response.json()];
};

/**
 * The versions as signed: the server says beside each when it stored it (#194), which is no part of
 * the record and which the browser stand-in leaves out; where it is there, it is a time
 */
const signed = ([status, body]: Awaited<ReturnType<typeof call>>) => [
  status,
  Array.isArray(body)
    ? body.map(({ storedAt, ...record }) => {
        // Where the server gives a time it is a whole number of milliseconds, never a fraction or below zero
        expect(storedAt === undefined || (Number.isSafeInteger(storedAt) && storedAt >= 0)).toBe(
          true,
        );
        return record;
      })
    : body,
];

const tombstoneBy = (p: typeof jonas, version: number) => {
  const ctx = contextFor(p);
  return recordToWire(sealTombstone(ctx.author, ctx.ring, e1, version, ctx.lastSeen));
};

/** Büro with the bank entry, which Jonas wrote and moved to the trash (version 2) */
const bueroWithTrash = async (t: Target) => {
  await openBuero(t);
  const server = httpServer(t.connect("t-jonas"), vaultId);
  const saved = (await sync(edit(emptyDevice(), e1, bank), server, contextFor(jonas))).device;
  const entryKey = saved.known.get(idKey(e1))?.key?.entryKey as Uint8Array;
  const device = (await sync(trash(saved, e1, 1_800_000_150), server, contextFor(jonas))).device;
  return { server, device, entryKey };
};

export const onlyEditorsDelete = async (t: Target) => {
  await bueroWithTrash(t);
  // Max only reads: no tombstone of his, and none another signed
  expect(await call(t, "t-max", "PUT", records, tombstoneBy(max, 3))).toEqual([
    403,
    { error: "forbidden" },
  ]);
  expect(await call(t, "t-max", "PUT", records, tombstoneBy(jonas, 3))).toEqual([
    403,
    { error: "forbidden" },
  ]);
  expect(await call(t, "t-anna", "PUT", records, tombstoneBy(jonas, 3))).toEqual([
    403,
    { error: "forbidden" },
  ]);
  // nor does he take an entry out of the trash or put one in: both are versions like any other
  const maxServer = httpServer(t.connect("t-max"), vaultId);
  const reader = (await pull(emptyDevice(), maxServer, contextFor(max))).device;
  await expect(sync(restore(reader, e1), maxServer, contextFor(max))).rejects.toThrow("push: 403");
  expect(((await call(t, "t-jonas", "GET", versions))[1] as unknown[]).length).toBe(2);
  // a tombstone is a next version too
  const [status, conflict] = await call(t, "t-anna", "PUT", records, tombstoneBy(anna, 2));
  expect([status, Object.keys(conflict as object)]).toEqual([409, ["current"]]);
  expect(await call(t, "t-anna", "PUT", records, tombstoneBy(anna, 3))).toEqual([
    200,
    { stored: true },
  ]);
};

/**
 * A tombstone makes the server delete, so the server takes one only with its author's signature:
 * a session alone, a stolen token without the account's keys, deletes nothing (P-09, P-21)
 */
export const sessionAloneDeletesNothing = async (t: Target) => {
  const { entryKey } = await bueroWithTrash(t);
  const share = makeShare(
    contextFor(jonas).author,
    entryKey,
    certificate(sandra),
    { vaultId, entryId: e1 },
    { validUntil: 0, time: 1_800_000_050 },
  );
  await call(t, "t-jonas", "PUT", shares, shareToWire(share));
  // Anna may edit, and the tombstone names her: but whoever holds her session signed it with a
  // key that is not hers, or took a tombstone she signed for another version
  const forged = sealTombstone(
    { id: anna.id, edSecretKey: max.ed.secretKey },
    contextFor(anna).ring,
    e1,
    3,
    contextFor(anna).lastSeen,
  );
  const moved = { ...tombstoneBy(anna, 4), version: 3 };
  for (const made of [recordToWire(forged), moved])
    expect(await call(t, "t-anna", "PUT", records, made)).toEqual([403, { error: "forbidden" }]);
  expect(((await call(t, "t-jonas", "GET", versions))[1] as unknown[]).length).toBe(2);
  expect(await call(t, "t-jonas", "GET", shares)).toEqual([200, { shares: [shareToWire(share)] }]);
  // An entry deletes nothing: its signature stays the clients' to check, who refuse this one
  const entry = sealRecord(
    { id: anna.id, edSecretKey: max.ed.secretKey },
    contextFor(anna).ring,
    e1,
    3,
    bank,
    contextFor(anna).lastSeen,
  );
  const stored = [200, { stored: true }];
  expect(await call(t, "t-anna", "PUT", records, recordToWire(entry))).toEqual(stored);
  // and the tombstone she signed is taken (the control)
  expect(await call(t, "t-anna", "PUT", records, tombstoneBy(anna, 4))).toEqual(stored);
  expect(signed(await call(t, "t-jonas", "GET", versions))).toEqual([200, [tombstoneBy(anna, 4)]]);
};

export const tombstoneEndsAnEntry = async (t: Target) => {
  const { server, device } = await bueroWithTrash(t);
  const gone = await sync(purge(device, e1), server, contextFor(jonas));
  expect(gone.device.queue).toEqual([]);
  const tombstone = tombstoneBy(jonas, 3);
  // the earlier versions are dropped with their ciphertexts; the tombstone stays for every device
  expect(signed(await call(t, "t-anna", "GET", versions))).toEqual([200, [tombstone]]);
  expect(await call(t, "t-anna", "GET", records)).toEqual([200, [tombstone]]);
  const laptop = await pull(
    emptyDevice(),
    httpServer(t.connect("t-anna"), vaultId),
    contextFor(anna),
  );
  expect(laptop.refused).toEqual([]);
  expect(laptop.device.known.get(idKey(e1))?.gone).toBe(true);
  // nothing brings the entry back
  const ctx = contextFor(anna);
  const back = recordToWire(sealRecord(ctx.author, ctx.ring, e1, 4, bank, ctx.lastSeen));
  expect(await call(t, "t-anna", "PUT", records, back)).toEqual([
    409,
    { error: "deleted", current: tombstone },
  ]);
  // but an editor signs the tombstone anew (a rotation, a re-save)
  expect(await call(t, "t-anna", "PUT", records, tombstoneBy(anna, 4))).toEqual([
    200,
    { stored: true },
  ]);
  expect(signed(await call(t, "t-jonas", "GET", versions))).toEqual([200, [tombstoneBy(anna, 4)]]);
};

/** The second clock before the trash is emptied (P-09): members ask how old the newest versions are */
export const membersAskAges = async (t: Target) => {
  const { server } = await bueroWithTrash(t);
  const [age, ...more] = (await server.ages?.()) ?? [];
  expect(more).toEqual([]);
  expect([age?.version, age && encodeBytes(age.entryId)]).toEqual([2, encodeBytes(e1)]);
  expect(age?.seconds).toBeGreaterThanOrEqual(0);
  expect(age?.seconds).toBeLessThan(60);
  const path = `/api/vaults/${vault}/ages`;
  expect((await call(t, "t-max", "GET", path))[0]).toBe(200);
  expect(await call(t, "t-sandra", "GET", path)).toEqual([404, { error: "not-found" }]);
};

export const tombstoneEndsShares = async (t: Target) => {
  const { server, device, entryKey } = await bueroWithTrash(t);
  // A second entry with a share of its own: it keeps it
  const e2 = id(0xe2);
  const both = (await sync(edit(device, e2, bank), server, contextFor(jonas))).device;
  const otherKey = both.known.get(idKey(e2))?.key?.entryKey as Uint8Array;
  const shareOf = (entryId: Uint8Array, key: Uint8Array) =>
    makeShare(
      contextFor(jonas).author,
      key,
      certificate(sandra),
      { vaultId, entryId },
      { validUntil: 0, time: 1_800_000_050 },
    );
  const share = shareOf(e1, entryKey);
  const other = shareOf(e2, otherKey);
  const otherShares = `/api/vaults/${vault}/entries/${encodeBytes(e2)}/shares`;
  for (const [path, made] of [
    [shares, share],
    [otherShares, other],
  ] as const)
    expect(await call(t, "t-jonas", "PUT", path, shareToWire(made))).toEqual([
      200,
      { stored: true },
    ]);
  expect(await call(t, "t-sandra", "GET", "/api/shared")).toEqual([
    200,
    { shares: [shareToWire(share), shareToWire(other)] },
  ]);
  await sync(purge(both, e1), server, contextFor(jonas));
  const left = [200, { shares: [shareToWire(other)] }];
  expect(await call(t, "t-sandra", "GET", "/api/shared")).toEqual(left);
  expect(await call(t, "t-jonas", "GET", otherShares)).toEqual(left);
  expect(await call(t, "t-sandra", "GET", `/api/shared/${vault}/${encodeBytes(e1)}`)).toEqual([
    404,
    { error: "not-found" },
  ]);
  expect(await call(t, "t-jonas", "GET", shares)).toEqual([200, { shares: [] }]);
  // and what is gone is not shared again
  expect(await call(t, "t-jonas", "PUT", shares, shareToWire(share))).toEqual([
    404,
    { error: "not-found" },
  ]);
};
