import { encodeBytes, idKey } from "@kennwort/core";
import { ed25519KeyPair, xwingKeyPair } from "@kennwort/crypto";
import { expect, it } from "vitest";
import type { Row } from "../members/members.test-kit.ts";
import { annaInBuero } from "./exit.test-kit.ts";
import { createExits } from "./exit.ts";
import { annaWroteLast, freshDevice } from "./exit-anew.test-kit.ts";

// #320, P-12: a rotation wraps no key to renewed keys nobody confirmed. The one that goes before the
// removal, to save what Anna wrote, fails on hers; that must not keep her in the vault
it("removes someone who wrote last and whose renewed keys nobody confirmed", async () => {
  const w = await annaInBuero();
  const annaId = w.anna.account.accountId;
  await annaWroteLast(w);
  const rows = (await w.members.api.members("t")) as Row[];
  const index = rows.findIndex((row) => encodeBytes(row.id) === encodeBytes(annaId));
  const old = rows[index] as Row;
  rows[index] = {
    ...old,
    xwingPublicKey: xwingKeyPair().publicKey,
    edPublicKey: ed25519KeyPair().publicKey,
    certificate: null,
    previous: old.certificate ? [old.certificate] : [],
  };
  const device = freshDevice(w);
  const loaded = await device.reload();
  const exits = createExits(device.deps, device.exits);
  expect(await exits.remove(w.vaultOf(loaded), loaded.trust, annaId, loaded.left)).toEqual({
    ok: true,
  });
  expect(w.vaultOf(await w.reload()).log.members.has(idKey(annaId))).toBe(false);
});
