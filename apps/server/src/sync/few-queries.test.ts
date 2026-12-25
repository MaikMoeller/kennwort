// Issue #339: how many queries a request makes must not grow with the vaults an account has or the
// members a vault has, and what the server reads of a log says the same as the whole log
import { describe, expect, it, spyOn } from "bun:test";
import {
  addMember,
  changeAccess,
  createVault,
  encodeBytes,
  LogEntryWire,
  recordToWire,
  removeMember,
  sealRecord,
  toWire,
} from "@kennwort/core";
import { bank } from "@kennwort/core/testing";
import { eq } from "drizzle-orm";
import { accounts, vaultLog } from "../db/schema.ts";
import { type Listed, NOW, post, stateOf, type Weber, weber } from "../testing/weber-vaults.ts";
import { membersOf, stepOf, storedEntries, storedMembers } from "./vault-chain.ts";

/** A vault of Jonas with Anna as an editor, by the real API */
const sharedVault = async (w: Weber) => {
  const vault = createVault(w.jonas.signer, w.jonas.certificate, NOW);
  const vaultId = encodeBytes(vault.ring.vaultId);
  await w.o.setup.request("/api/vaults", { token: w.o.token, body: { id: vaultId } });
  await post(w, vaultId, {
    entry: toWire(vault.genesis),
    wrappedKey: encodeBytes(vault.wrappedKey),
  });
  const state = stateOf(w, vault.ring.vaultId, [vault.genesis]);
  if (!state.ok) throw new Error(state.error);
  const access = { role: "edit" as const, validUntil: 0 };
  const added = addMember(w.jonas.signer, state.value, vault.ring, w.annaCert, access, NOW + 1);
  const body = { entry: toWire(added.entry), wrappedKey: encodeBytes(added.wrappedKey) };
  expect((await post(w, vaultId, body)).status).toBe(201);
  const after = stateOf(w, vault.ring.vaultId, [vault.genesis, added.entry]);
  if (!after.ok) throw new Error(after.error);
  return { vault, vaultId, state: after.value };
};

const selectsOf = async (w: Weber, request: () => Promise<unknown>) => {
  const select = spyOn(w.o.setup.db, "select");
  const distinct = spyOn(w.o.setup.db, "selectDistinct");
  await request();
  const count = select.mock.calls.length + distinct.mock.calls.length;
  select.mockRestore();
  distinct.mockRestore();
  return count;
};

const vaultsOf = async (w: Weber, token: string) =>
  ((await (await w.o.setup.request("/api/vaults", { token })).json()) as { vaults: Listed[] })
    .vaults;

describe("queries of a request", () => {
  it("lists five vaults with as many queries as one", async () => {
    const w = await weber();
    const ids = [(await sharedVault(w)).vaultId];
    const one = await selectsOf(w, () => vaultsOf(w, w.annaToken));
    for (const _ of [2, 3, 4, 5]) ids.push((await sharedVault(w)).vaultId);
    expect(await selectsOf(w, () => vaultsOf(w, w.annaToken))).toBe(one);
    expect((await vaultsOf(w, w.annaToken)).map((v) => v.id)).toEqual(ids);
  });

  it("stores a record with as many queries whoever else is in the vault", async () => {
    const w = await weber();
    const { vault, vaultId } = await sharedVault(w);
    const { accountId: id, edSecretKey } = w.jonas.signer;
    const put = async (byte: number) => {
      const entryId = new Uint8Array(16).fill(byte);
      const record = sealRecord(
        { id, edSecretKey },
        vault.ring,
        entryId,
        1,
        bank,
        new Uint8Array(),
      );
      const answer = await w.o.setup.request(`/api/vaults/${vaultId}/records`, {
        method: "PUT",
        token: w.o.token,
        body: recordToWire(record),
      });
      expect(answer.status).toBe(200);
    };
    await put(0xe0);
    const two = await selectsOf(w, () => put(0xe1));
    // Eight more members; the server only reads the stored log here
    const { db } = w.o.setup;
    const last = db.select().from(vaultLog).where(eq(vaultLog.vaultId, vaultId)).all().at(-1);
    const { companyId } = db.select().from(accounts).get() ?? { companyId: "" };
    for (const seq of [2, 3, 4, 5, 6, 7, 8, 9]) {
      const accountId = encodeBytes(new Uint8Array(16).fill(0x50 + seq));
      db.insert(accounts).values({ id: accountId, companyId, createdAt: 1 }).run();
      const entry = JSON.stringify({ ...JSON.parse(last?.entry ?? ""), seq, accountId });
      db.insert(vaultLog)
        .values({ vaultId, seq, entry, hash: Buffer.alloc(32), storedAt: 1 })
        .run();
    }
    expect(await selectsOf(w, () => put(0xe2))).toBe(two);
  });
});

describe("what the server reads of a stored log", () => {
  it("names the same members, roles and time limits as the whole entries", async () => {
    const w = await weber();
    const { vault, vaultId, state } = await sharedVault(w);
    const same = () => {
      const whole = membersOf(storedEntries(w.o.setup.db, vaultId).map(stepOf));
      expect(storedMembers(w.o.setup.db, vaultId)).toEqual(whole);
      return whole;
    };
    expect(same().size).toBe(2);
    const { signer } = w.jonas;
    const until = NOW + 5_000;
    const limited = changeAccess(
      signer,
      state,
      vault.ring.vaultId,
      w.annaId,
      { role: "read", validUntil: until },
      NOW + 2,
    );
    expect((await post(w, vaultId, { entry: toWire(limited) })).status).toBe(201);
    expect(same().get(encodeBytes(w.annaId))).toEqual({ role: "read", validUntil: until });
    const entries = storedEntries(w.o.setup.db, vaultId);
    const next = stateOf(w, vault.ring.vaultId, entries);
    if (!next.ok) throw new Error(next.error);
    const removed = removeMember(signer, next.value, vault.ring.vaultId, w.annaId, NOW + 3);
    expect((await post(w, vaultId, { entry: toWire(removed) })).status).toBe(201);
    expect([...same().keys()]).toEqual([encodeBytes(signer.accountId)]);
    // Anna's right to the vault ended with that entry, and with it every answer about it
    expect(await vaultsOf(w, w.annaToken)).toEqual([]);
    const answer = await w.o.setup.request(`/api/vaults/${vaultId}/log`, { token: w.o.token });
    const served = ((await answer.json()) as { entries: unknown[] }).entries;
    expect(served.map((entry) => LogEntryWire.parse(entry))).toEqual(
      storedEntries(w.o.setup.db, vaultId),
    );
  });
});

describe("the account's live channel", () => {
  it("does not tell the session that wrote a version, but every other one", async () => {
    const w = await weber();
    const { vault, vaultId } = await sharedVault(w);
    const stop = new AbortController();
    const listen = async (token: string) => {
      const answer = await w.o.setup.request("/api/notifications/events", { token });
      const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
      const heard = { text: "" };
      const decoder = new TextDecoder();
      void (async () => {
        for (;;) {
          const { done, value } = await reader.read();
          if (done || stop.signal.aborted) return;
          heard.text += decoder.decode(value);
        }
      })();
      return heard;
    };
    const [jonas, anna] = [await listen(w.o.token), await listen(w.annaToken)];
    const write = (author: { id: Uint8Array; edSecretKey: Uint8Array }, byte: number, by: string) =>
      w.o.setup.request(`/api/vaults/${vaultId}/records`, {
        method: "PUT",
        token: by,
        body: recordToWire(
          sealRecord(author, vault.ring, new Uint8Array(16).fill(byte), 1, bank, new Uint8Array()),
        ),
      });
    const { accountId: id, edSecretKey } = w.jonas.signer;
    expect((await write({ id, edSecretKey }, 0xe1, w.o.token)).status).toBe(200);
    await Bun.sleep(20);
    const named = `event: vault\ndata: ${vaultId}\n\n`;
    expect(anna.text).toContain(named);
    expect(jonas.text).not.toContain("event: vault");
    // What Anna writes meanwhile he hears of, so nothing of others is missed
    const annaAsAuthor = { id: w.annaId, edSecretKey: w.annaEd.secretKey };
    expect((await write(annaAsAuthor, 0xe2, w.annaToken)).status).toBe(200);
    await Bun.sleep(20);
    expect(jonas.text).toContain(named);
    stop.abort();
  });
});
