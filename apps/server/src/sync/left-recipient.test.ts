// Whoever left the company takes nothing new: no vault membership and no share. A handover to them
// would leave the vault without anyone who can manage it
import { describe, expect, it } from "bun:test";
import {
  addMember,
  changeAccess,
  changeRole,
  encodeBytes,
  makeShare,
  recordToWire,
  removeMember,
  sealRecord,
  shareToWire,
  toWire,
} from "@kennwort/core";
import { eq } from "drizzle-orm";
import { accounts, entryShares, rootGrants, vaultKeys } from "../db/schema.ts";
import {
  createBuero,
  logOf,
  NOW,
  post,
  stateOf,
  type Weber,
  weber,
} from "../testing/weber-vaults.ts";

const leave = async (w: Weber) => {
  const path = `/api/members/${encodeBytes(w.annaId)}`;
  const answer = await w.o.setup.request(path, { method: "DELETE", token: w.o.token });
  expect(answer.status).toBe(200);
};

/** Jonas's vault „Büro“ and Anna's add to it, signed but not sent */
const annaToBuero = async (role: "manage" | "edit" = "manage") => {
  const w = await weber();
  const { vault, vaultId } = await createBuero(w);
  const state = stateOf(w, vault.ring.vaultId, [vault.genesis]);
  if (!state.ok) throw new Error(state.error);
  const access = { role, validUntil: 0 };
  const added = addMember(w.jonas.signer, state.value, vault.ring, w.annaCert, access, NOW + 1);
  const add = () =>
    post(w, vaultId, { entry: toWire(added.entry), wrappedKey: encodeBytes(added.wrappedKey) });
  return { w, vault, vaultId, added, add };
};

describe("someone who left the company", () => {
  it("is not added to a vault; its log stays as it was", async () => {
    const { w, vaultId, add } = await annaToBuero();
    await leave(w);
    const answer = await add();
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "left" });
    expect(await logOf(w, vaultId)).toHaveLength(1);
    const keys = w.o.setup.db
      .select()
      .from(vaultKeys)
      .where(eq(vaultKeys.accountId, encodeBytes(w.annaId)))
      .all();
    expect(keys).toEqual([]);
  });

  it("is still taken out of a vault they were in", async () => {
    const { w, vault, vaultId, added, add } = await annaToBuero();
    expect((await add()).status).toBe(201);
    await leave(w);
    const state = stateOf(w, vault.ring.vaultId, [vault.genesis, added.entry]);
    if (!state.ok) throw new Error(state.error);
    const entry = removeMember(w.jonas.signer, state.value, vault.ring.vaultId, w.annaId, NOW + 2);
    expect((await post(w, vaultId, { entry: toWire(entry) })).status).toBe(201);
  });

  /** Anna's new role in „Büro“, given after she left with the role she was added with */
  const newRoleAfterLeaving = async (from: "manage" | "edit", to: "manage" | "read") => {
    const { w, vault, vaultId, added, add } = await annaToBuero(from);
    expect((await add()).status).toBe(201);
    await leave(w);
    const id = vault.ring.vaultId;
    const state = stateOf(w, id, [vault.genesis, added.entry]);
    if (!state.ok) throw new Error(state.error);
    const access = { role: to, validUntil: 0 };
    const entry = changeAccess(w.jonas.signer, state.value, id, w.annaId, access, NOW + 2);
    const answer = await post(w, vaultId, { entry: toWire(entry) });
    return { answer, log: await logOf(w, vaultId) };
  };

  it("does not become a manager of a vault they were in", async () => {
    const { answer, log } = await newRoleAfterLeaving("edit", "manage");
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "left" });
    expect(log).toHaveLength(2);
  });

  it("can still be taken down to reading", async () => {
    const { answer, log } = await newRoleAfterLeaving("manage", "read");
    expect(answer.status).toBe(201);
    expect(log).toHaveLength(3);
  });

  it("gets no role in the company and no root key", async () => {
    const { w } = await annaToBuero();
    const root = w.o.owner.state.rootSecretKey;
    if (!root) throw new Error("no root key");
    await leave(w);
    const { certificate, rootGrant } = changeRole(root, w.annaCert, "admin");
    if (!rootGrant) throw new Error("no root grant");
    const annaId = encodeBytes(w.annaId);
    const answer = await w.o.setup.request(`/api/members/${annaId}/role`, {
      method: "PUT",
      token: w.o.token,
      body: { certificate: toWire(certificate), rootGrant: encodeBytes(rootGrant) },
    });
    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ error: "left" });
    const { db } = w.o.setup;
    expect(db.select().from(rootGrants).where(eq(rootGrants.accountId, annaId)).all()).toEqual([]);
    expect(db.select().from(accounts).where(eq(accounts.id, annaId)).get()?.role).toBe("member");
  });

  it("gets no share", async () => {
    const { w, vault, vaultId } = await annaToBuero();
    const entryId = new Uint8Array(16).fill(0xe1);
    const { accountId: id, edSecretKey } = w.jonas.signer;
    const content = {
      type: "note" as const,
      title: "Heizung",
      fields: [],
      tags: [],
      favorite: false,
      history: [],
    };
    const { ring } = vault;
    const record = sealRecord({ id, edSecretKey }, ring, entryId, 1, content, new Uint8Array());
    const stored = await w.o.setup.request(`/api/vaults/${vaultId}/records`, {
      method: "PUT",
      token: w.o.token,
      body: recordToWire(record),
    });
    expect(stored.status).toBe(200);
    const share = makeShare(
      { id, edSecretKey },
      new Uint8Array(32).fill(5),
      w.annaCert,
      { vaultId: ring.vaultId, entryId },
      { validUntil: 0, time: NOW },
    );
    const put = () =>
      w.o.setup.request(`/api/vaults/${vaultId}/entries/${encodeBytes(entryId)}/shares`, {
        method: "PUT",
        token: w.o.token,
        body: shareToWire(share),
      });
    await leave(w);
    const answer = await put();
    expect(answer.status).toBe(400);
    expect(await answer.json()).toEqual({ error: "left" });
    expect(w.o.setup.db.select().from(entryShares).all()).toEqual([]);
    w.o.setup.db.update(accounts).set({ leftAt: null }).run();
    expect((await put()).status).toBe(200);
  });
});
